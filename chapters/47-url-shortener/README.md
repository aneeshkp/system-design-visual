# Design a URL shortener

## In one minute

A URL shortener stores a mapping from a short code to a long URL and redirects anyone who opens the code. Writes are rare and reads are common (100 reads per write is a fair guess), so the design has two halves. The write path needs unique, short codes made cheaply: a counter that hands out ranges of ids, turned into 7 base62 characters, is the simplest answer. The read path needs to be fast and cheap: a Redis cache and the CDN edge answer hot links, and the database only sees misses. Clicks go to a stream for analytics, and the create path carries rate limits and URL safety checks.

## Requirements

**Functional**

- Create a short link for a long URL. Optional: a custom alias, an expiry date.
- Opening the short link redirects to the long URL.
- Count clicks per link (total, by day, by country, by referrer).
- Owners can disable a link (for example, when it turns out to be phishing).

**Non-functional**

- Redirects add only a few milliseconds and stay up when parts of the system fail. Reads matter more than writes.
- A code always points to the same URL once created (unless disabled), and is never handed out twice.
- Codes should not be easy to enumerate one after another.
- Out of scope unless asked: user accounts, link editing, QR codes.

## Numbers

Assumptions: 100 million new links a day, 100 redirects per link created, 500 bytes per stored link (URL, code, owner, timestamps, index overhead), kept for 5 years.

| What | Math | Result |
|---|---|---|
| Write QPS | 100,000,000 ÷ 86,400 | ≈ 1,160 a second |
| Read QPS | 1,160 × 100 | ≈ 116,000 a second (peak maybe 3×, ≈ 350,000) |
| Links after 5 years | 100M × 365 × 5 | 182.5 billion |
| Storage | 182.5 billion × 500 B | ≈ 91 TB |
| Codes with 6 chars | 62^6 | ≈ 56.8 billion, not enough |
| Codes with 7 chars | 62^7 | ≈ 3.52 trillion, 5% used after 5 years |
| Cache for hot links | 20 million links × 500 B | ≈ 10 GB, fits in one Redis node with a replica |

The storage is big enough that one database node will not hold it comfortably, so plan to shard by code. Writes at about 1,200 a second are not a problem for any database.

## API

```
POST /api/links            {"url": "https://...", "alias": "optional", "expires_at": "optional"}
  201 {"code": "1L9zO9O", "short_url": "https://sho.rt/1L9zO9O"}
  409 if the alias is taken, 422 if the URL is not allowed, 429 if rate limited

GET /{code}
  302 Location: https://...   (or 301, see trade-offs)
  404 if unknown, 410 if expired or disabled

GET /api/links/{code}/stats?from=...&to=...
  200 {"clicks": 1234, "by_day": [...]}
```

Use an idempotency key on POST so a client retry does not create two codes for the same request.

## Data model

```sql
CREATE TABLE links (
  code        varchar(16) PRIMARY KEY,  -- 7 chars normally, longer for custom aliases
  long_url    text        NOT NULL,
  owner_id    bigint,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz,
  disabled    boolean     NOT NULL DEFAULT false
);
-- Shard key: code. Every redirect is a lookup by primary key on one shard.
```

A key-value store (DynamoDB, Cassandra) fits just as well, because the only hot query is "get by code". Click counts live elsewhere (see deep dives), not as a counter column updated on every redirect.

## High-level design

These steps match the animation on the site.

1. **Create.** The client posts a long URL to a stateless shortener service. About 1,160 writes a second.
2. **Make a code.** The server takes a block of ids from a shared counter, base62-encodes the next id into 7 characters and inserts the row. The shared counter is touched once per block.
3. **Redirect.** A GET for the code looks it up and answers 302 with a Location header. At 116,000 reads a second, doing this against the database alone is the bottleneck.
4. **Cache.** Redis in front of the database (cache-aside). Popular links are a small share of all links, so the hit ratio is high.
5. **Edge.** The CDN edge answers the hottest links, keeping the 302 for a few seconds and shipping its logs for counting.
6. **Protect and measure.** Rate limits and URL checks guard link creation, and every click goes to a stream (Kafka) for analytics jobs.

## Deep dives

**ID generation, three choices.**

- *Counter with ranges.* A strongly consistent counter (a database sequence, a row updated in a transaction, etcd or ZooKeeper) hands each app server a block, say 1,000 ids. Servers use ids from memory and come back when the block runs out. No collisions, codes are as short as possible. If a server dies, the rest of its block is lost, which is fine with trillions of codes. Downside: codes are sequential and guessable unless you scramble them.
- *Snowflake-style ids.* 41 bits of milliseconds, 10 bits of machine id and 12 bits of sequence. No coordination while running, but a 64-bit id is up to 11 base62 characters, and machine ids must be unique. Watch for clocks stepping backwards.
- *Hash plus collision check.* Take the first 7 characters of a hash of the URL. Two different URLs can land on the same code, so check before inserting and retry with a salt. A conditional insert (`INSERT ... ON CONFLICT DO NOTHING`, or a DynamoDB condition expression) makes the check safe under concurrency. Upside: the same URL can map to the same code. Downside: an extra read or a failed write on every collision, and collisions grow as the space fills.

**Scrambling sequential codes.** A permutation such as `x → (x × A + B) mod 62^7` (A odd and not a multiple of 31) keeps every id unique but hides the order, so someone cannot walk through every link by adding one. It is not encryption. If codes must be secret, use random codes with a collision check, or longer codes.

**Caching.** Cache-aside with a TTL of hours, since links rarely change. When a link is disabled, delete the key and purge the CDN. Cache "not found" answers for a short time too, or a bot asking for random codes goes straight to the database.

**Sharding.** Shard the links table by code (hash of the code). Every redirect touches one shard. Consistent hashing keeps reshards small.

**Analytics.** Writing a counter in the database on every redirect turns a read-heavy system into a write-heavy one. Instead, publish a click event (code, time, country, referrer) to Kafka and let a stream job aggregate per minute into an analytics store. Counts are then a few seconds late, which is fine.

**Abuse.** Rate limit creates per user and per IP (token bucket in Redis). Check new URLs against a safe-browsing list, block redirects to your own domain (loops), and allow owners and admins to disable a link. Consider an interstitial page for links flagged as risky.

## Trade-offs and pitfalls

- **301 vs 302.** 301 is permanent: browsers and proxies cache it, which saves load but means you stop seeing clicks and cannot change or disable the link for those users. 302 (or 307) keeps every click coming back. Most shorteners that sell analytics use 302.
- **Custom aliases** share the code space. Reserve them in the same table with the same uniqueness check, and block words like `api` or `admin`.
- **Counter as a single point of failure.** Ranges make it rarely used, so a short outage only matters when a server runs out of ids. Keep it replicated, or give each region its own id prefix.
- **Hot keys.** One viral link can overload one Redis shard. The CDN edge and a small in-process cache on each app server absorb it.
- **Expiry.** Do not delete expired rows on the read path. Check `expires_at` on read and clean up in a background job.

## Interview questions

**1. Why 7 characters?**
With 100 million links a day for 5 years you need 182.5 billion codes. 62^6 is about 56.8 billion, too few. 62^7 is about 3.5 trillion, so you use about 5% and have decades of room.

**2. How do two servers avoid handing out the same code?**
They each take a different block from one consistent counter. Blocks never overlap, so codes never collide and no per-link check is needed.

**3. The database melts under redirects. What do you do?**
Put Redis in front with cache-aside, cache misses for a short time too, and let the CDN edge answer the hottest links. Shard by code if one database still cannot keep up with the misses.

**4. How do you count clicks without slowing redirects?**
Send a click event to a stream (Kafka, Kinesis) asynchronously and aggregate it in a separate job. The redirect path never waits on analytics.

**5. Someone scripts your create API to make phishing links. Response?**
Rate limit by user and IP, require an account or API key for high volumes, check URLs against a safe-browsing list, and give admins a way to disable a code (delete it from the cache and purge the CDN).

## Try it

```bash
python3 url_estimate.py                                   # the worked numbers
python3 url_estimate.py --creates 10 --ratio 10 --length 6
python3 shortener.py                                      # self-test and demo
```

`shortener.py` contains base62 encode and decode, a range allocator shared by two app servers (5,000 links, no duplicates), the scrambling permutation, a Snowflake-style id generator, and a hash-based shortener that resolves collisions in a deliberately tiny code space.

## Further reading

- HTTP redirect status codes (MDN): https://developer.mozilla.org/en-US/docs/Web/HTTP/Redirections
- Redis documentation: https://redis.io/docs/latest/
