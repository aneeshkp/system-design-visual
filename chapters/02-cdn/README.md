# CDN

## In one minute

A content delivery network (CDN) keeps copies of your files on servers ("edges" or "points of presence") close to your users. The first request in a region is a cache miss and is fetched from your origin (S3, an ALB, your app). Everyone after that, until the copy expires, is served from the nearby edge in a few milliseconds. That cuts latency, takes load off the origin and absorbs spikes and many DDoS attacks.

## How it works

1. User A asks the nearest edge for `/app.js`. The edge has no copy: a **miss**.
2. The edge fetches it once from the origin. The origin's response says `Cache-Control: max-age=86400`.
3. The edge serves User A and keeps the copy for 24 hours.
4. User B, near the same edge, asks for the same file: a **hit**. The origin never hears about it.
5. You deploy `app.v2.js`. A new file name is a new cache key, so there is nothing to purge and old pages still get v1.

`cdn_sim.py` runs these steps with two edges, a personal API response that must never be cached, and a max-age expiry.

## Key terms

- **Edge / PoP**: a CDN location near users. **Origin**: where the real content lives.
- **Cache key**: what makes two requests "the same" (host + path by default; optionally query strings, headers, cookies).
- **Cache-Control**: `max-age` (browsers and CDNs), `s-maxage` (shared caches only), `public`, `private`, `no-store`, `no-cache` (store but revalidate), `stale-while-revalidate`.
- **ETag / Last-Modified**: validators for conditional requests (`If-None-Match` -> `304 Not Modified`).
- **Hit ratio**: share of requests served from cache. The key metric.
- **Invalidation / purge**: forcing edges to drop a copy. Slow and often billed; avoid with hashed names.
- **Origin shield**: an extra cache tier in front of the origin so many edges share one fetch.
- **Signed URLs / cookies**: time-limited access to private content (CloudFront supports both).
- **OAC (Origin Access Control)**: lets only CloudFront read a private S3 bucket.

## Trade-offs and pitfalls

- **Freshness vs hit ratio**: long TTLs give great hit ratios but stale content. Fix it with immutable, content-hashed asset names plus a short TTL on the HTML that references them.
- **Cache key bloat**: adding cookies, `Authorization`, or many headers to the key splits the cache into tiny pieces and the hit ratio collapses.
- **Caching personal data**: a missing `private` or `no-store` on a per-user response can serve one user's data to another. This is a real, recurring incident class.
- **Purges are not instant** and are rate limited or billed. Don't design a deploy that depends on them.
- **Dynamic content** can still benefit: CDNs terminate TLS close to the user and keep warm connections to the origin, which shortens round trips even on misses.
- Costs: data transfer out is the main bill; origin shield can reduce origin egress.

## Interview questions

1. **How would you serve a single-page app globally with low latency on AWS?**
   Build to S3 with content-hashed JS/CSS names, put CloudFront in front with Origin Access Control so the bucket stays private. Cache assets for a year (`immutable`), give `index.html` a short TTL or `no-cache`, and route `/api/*` through a second behavior to an ALB or API Gateway with caching disabled or tightly keyed. Add WAF on the distribution and watch the cache hit ratio in CloudFront metrics.

2. **Users report seeing someone else's account page. What could the CDN have to do with it?**
   A personalised response was cached because it lacked `Cache-Control: private` or `no-store`, or because the cache key ignored the session cookie or Authorization header. Fix by marking personal responses uncacheable at the origin, using a cache policy that does not cache those paths, then purge the affected paths. Add a test that asserts cache headers on authenticated endpoints.

3. **How do you roll out a new frontend version without purging the CDN?**
   Put a content hash in every asset file name so each build produces new URLs; old and new versions coexist in the cache. Only the small HTML entry point changes, and it has a short TTL. Purging becomes a rare emergency tool instead of part of every deploy.

4. **What metrics would you watch for a CDN and what do they tell you?**
   Cache hit ratio (are we actually offloading the origin), origin latency and error rate (misses are only as good as the origin), 4xx/5xx at the edge, and bytes transferred (cost). A dropping hit ratio after a change usually means the cache key grew or a header like `Set-Cookie` or `Vary` made responses uncacheable.

5. **How do you protect private files (paid downloads, user uploads) behind a CDN?**
   Keep the origin private (OAC for S3) so it cannot be fetched directly, and issue CloudFront signed URLs or signed cookies with a short expiry from your backend after checking the user's entitlement. The edge validates the signature without calling you, so it still scales.

## Try it

```bash
cd chapters/02-cdn
python3 cdn_sim.py

# Inspect real cache headers (needs network)
curl -sI https://www.example.com/ | grep -iE 'cache-control|age|etag|x-cache|via'
# Conditional request: replace the ETag value with the one returned above
curl -sI -H 'If-None-Match: "CHANGE_ME"' https://www.example.com/
```

## Further reading

- RFC 9111, HTTP Caching: https://www.rfc-editor.org/rfc/rfc9111
- MDN, Cache-Control: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control
- Amazon CloudFront Developer Guide: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html
