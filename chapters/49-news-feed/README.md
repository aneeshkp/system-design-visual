# Design a news feed

## In one minute

A news feed shows each user recent posts from the accounts they follow, ranked and paged. The central decision is when to do the work. Fan-out on write copies each new post id into every follower's feed cache, so reading is one cheap lookup but a post costs one write per follower. Fan-out on read stores each post once and gathers posts from everyone the user follows at read time, so writing is cheap but every feed load touches hundreds of timelines. Celebrities break pure fan-out on write, so real systems use a hybrid: push for normal accounts, pull for the few huge ones, and merge the two when the feed is read. Feeds live in Redis sorted sets, pages use cursors, and media comes from object storage through a CDN.

## Requirements

**Functional**

- Create a post (text, images, video).
- Follow and unfollow accounts.
- See a feed of posts from followed accounts, ranked, with infinite scroll.

**Non-functional**

- The first page of the feed loads in a few hundred milliseconds.
- A new post appears in followers' feeds within seconds (eventual consistency is fine).
- Reads far outnumber writes. Highly available: a stale feed beats an error page.
- Out of scope unless asked: comments, likes as a feature, search, ads.

## Numbers

Assumptions: 200 million daily active users, 50 million posts a day, 200 followers on average (so also about 200 accounts followed on average), 10 feed loads per user a day, one celebrity with 50 million followers, fan-out workers that do 1 million cache writes a second in total, 500 entries kept per feed.

| What | Math | Result |
|---|---|---|
| Posts a second | 50M ÷ 86,400 | ≈ 580 |
| Fan-out writes a day (push) | 50M × 200 | 10 billion |
| Fan-out writes a second | 10B ÷ 86,400 | ≈ 116,000 average |
| Feed loads a second | 200M × 10 ÷ 86,400 | ≈ 23,000 |
| Timeline reads a second (pull) | 23,000 × 200 followed | ≈ 4.6 million |
| One celebrity post (push) | 50M ÷ 1M a second | 50 seconds of fan-out |
| Feed cache, raw | 200M × 500 entries × 16 B | 1.6 TB, several times that in Redis |

Push costs about 116,000 cheap writes a second, spread evenly. Pull costs about 4.6 million reads a second, all on the latency-sensitive path. That is why push is the default and pull is kept for the exceptions. Redis sorted sets use far more than 16 bytes per entry (skip list and hash overhead), so measure with `MEMORY USAGE` and plan for several times the raw figure, or cache only feeds of users active in the last few weeks.

## API

```
POST /v1/posts                 {"text":"...", "media_ids":["m1"]}     → 201 {"post_id":"p901"}
POST /v1/media/uploads         → 200 {"media_id":"m1", "upload_url":"<pre-signed URL>"}
GET  /v1/feed?limit=20         → 200 {"items":[...], "next_cursor":"..."}
GET  /v1/feed?limit=20&cursor=...
POST /v1/follows/{user_id}     DELETE /v1/follows/{user_id}
```

The cursor encodes the last item's score and id, for example `1734400000:p640`, base64 encoded. Clients upload media straight to object storage with a pre-signed URL, so large files never pass through the API servers.

## Data model

```sql
CREATE TABLE posts (
  post_id     bigint PRIMARY KEY,     -- Snowflake-style, roughly time ordered
  author_id   bigint NOT NULL,
  body        text,
  media_keys  text[],                 -- object storage keys, served through the CDN
  created_at  timestamptz NOT NULL
);
CREATE INDEX ON posts (author_id, created_at DESC);   -- author timeline, used by pull

CREATE TABLE follows (
  follower_id bigint,
  followee_id bigint,
  created_at  timestamptz,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX ON follows (followee_id);                -- "who follows X", used by push
```

Feed cache in Redis, one sorted set per user:

```
ZADD feed:{user_id} {score} {post_id}        # score = created_at, or a rank score
ZREMRANGEBYRANK feed:{user_id} 0 -501        # keep the newest 500
ZREVRANGEBYSCORE feed:{user_id} ({cursor_score} -inf LIMIT 0 20   # next page
```

At scale, shard posts by `post_id` or `author_id` and the follows table by `follower_id` (with a second copy by `followee_id` for fan-out).

## High-level design

These steps match the animation on the site.

1. **Post.** The client uploads the photo to object storage (behind a CDN) and sends the post. The feed API writes the post row.
2. **Fan out on write.** A queue hands the post to fan-out workers, which look up the author's followers and `ZADD` the post id into each follower's feed in Redis.
3. **Read.** The reader's feed is one `ZREVRANGE` for the top 20 ids, then one batch fetch of those posts (from a post cache, falling back to the database), plus a cursor.
4. **Celebrity.** An account with 50 million followers would need 50 million writes per post. Workers fall behind and everyone's feed is late.
5. **Hybrid.** Authors above a follower threshold are not pushed. At read time the API fetches recent posts from the few celebrities the reader follows and merges them with the pushed feed.
6. **Rank, page and serve media.** Candidates are scored by recency and engagement, the next page uses the cursor, and images load from the CDN.

## Deep dives

**Choosing push, pull or hybrid.** Push is best when reads are much more frequent than posts and follower counts are modest. Pull is best for accounts with huge follower counts and for users who rarely log in (no point filling a feed nobody reads). Hybrid gets both: pick a threshold (say 100,000 followers), push below it and pull above it. Most users follow only a handful of celebrities, so the read-time merge adds only a few lookups.

**Inactive users.** Skip fan-out for users who have not opened the app in, say, 30 days. If they come back, rebuild their feed by pulling once, then switch them back to push.

**Ranking.** Start with time order. A ranked feed takes a few hundred candidates (the cached feed plus pulled celebrity posts), scores them with features such as recency, author affinity and engagement, and returns the top 20. Ranking can happen at read time, with the candidate list from the cache, so the cache only needs ids.

**Pagination.** Offsets break when new posts arrive at the top: page 2 then repeats items from page 1. A cursor holding the last item's score and id asks for "older than this", so inserts above it do not move later pages. Redis scores are 64-bit floats, exact only up to 2^53, so a full 64-bit Snowflake id does not fit as a score; when two posts can share a score, fetch a few extra items at the cursor's score and skip ids up to the cursor's id. With a ranked feed, snapshot the ranked list for the session (or store the ranked ids briefly) so scores changing between pages do not reshuffle items.

**Deletes and unfollows.** Fan-out copies ids, not post bodies, so a deleted post is filtered out when posts are fetched. On unfollow, either remove the author's ids from the feed in the background or filter at read time.

**Media.** Store originals in object storage, create resized versions and video renditions in a background job, and serve them through a CDN. Feeds hold only keys and URLs.

## Trade-offs and pitfalls

- **Write amplification vs read latency.** Push multiplies writes by follower count; pull multiplies reads by following count. Do the numbers for your traffic before choosing.
- **The threshold is a tuning knob.** Too low and reads get slow (many pulled accounts). Too high and big accounts still flood the workers.
- **Fan-out lag** is a queue depth problem. Monitor it, and process posts from accounts with many followers in parallel batches.
- **Hot keys.** One celebrity's posts are read by millions at once. Cache them in the API servers and the post cache, not only in Redis.
- **Memory.** Cap each feed (a few hundred ids) and drop feeds of inactive users. Rebuild on demand.

## Interview questions

**1. Push or pull?**
Push by default, because reads dominate and a feed read becomes one lookup. Pull for accounts with huge follower counts and for inactive users. Combine them in a hybrid.

**2. 50 million posts a day, 200 followers each. What does push cost?**
10 billion feed writes a day, about 116,000 a second on average. That is fine for a Redis cluster and a worker fleet. The problem is the skew: one 50-million-follower post is 50 million writes on its own.

**3. Why Redis sorted sets for the feed?**
They keep members ordered by score, give range reads by rank or score in O(log n + k), and can be trimmed to a fixed size. That matches "newest N post ids for a user".

**4. Why does offset pagination break, and what replaces it?**
New posts push existing items down, so offset 20 shows some of page 1 again. A cursor with the last item's score and id asks for items older than that, which inserts at the top do not affect.

**5. How do you keep the feed fast when the reader follows 30 celebrities?**
Pull their latest posts from a per-author cache (each celebrity's recent posts are hot and shared by millions of readers), merge them with the pushed feed, and keep a small in-process cache on the API servers for the biggest accounts.

## Try it

```bash
python3 feed_sim.py                         # self-test, cost table and the README numbers
python3 feed_sim.py --users 20000 --follows 40 --threshold 1000
```

The simulation builds a follow graph with one celebrity, runs push, pull and hybrid side by side with counted reads and writes, checks that all three return the same feed, and checks that cursor pagination does not skip or repeat items when a new post arrives between pages.

## Further reading

- Redis sorted sets: https://redis.io/docs/latest/develop/data-types/sorted-sets/
