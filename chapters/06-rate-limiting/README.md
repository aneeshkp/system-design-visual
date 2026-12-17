# Rate limiting

## In one minute

Rate limiting caps how many requests a client may make in a period, so one noisy or abusive client can't starve everyone else or run up your bill. The most common algorithm is the **token bucket**: each client has a bucket that refills at a steady rate, every request spends a token, and short bursts are allowed up to the bucket's size. When the bucket is empty the server answers `429 Too Many Requests` with a `Retry-After` header. With many gateway instances, the counters live in a shared store such as Redis.

## How it works

1. Each client gets a bucket of 3 tokens that refills at 1 token per second. A request spends one token.
2. A burst of requests drains the bucket quickly.
3. With the bucket empty, the next request is refused with `429` and `Retry-After: 1`.
4. A second later a token is back and a request gets through again.
5. With many gateway instances, the bucket lives in Redis so every instance sees the same count (`redis_token_bucket.lua`).

`token_bucket.py` runs this burst, then shows why a fixed window lets double the rate through at a window boundary while a sliding window doesn't.

## Key terms

- **Token bucket**: capacity = max burst, refill rate = sustained rate. Lazy refill on each request, no timers.
- **Leaky bucket**: requests queue and drain at a fixed rate; smooths output, adds latency.
- **Fixed window counter**: `INCR key:minute`; simple, but allows up to 2x at window edges.
- **Sliding window log**: exact, stores a timestamp per request (memory heavy).
- **Sliding window counter**: weighted blend of current and previous window; close to exact with O(1) memory.
- **Limit key**: what you count per: API key, user, tenant, IP, route, or a combination.
- **429 + Retry-After**, and often `RateLimit-*` / `X-RateLimit-Remaining` headers so clients can back off politely.
- **Global vs local limits**: shared counter (accurate, needs a network hop) vs per-instance (fast, approximate: limit / N instances).
- **Quota**: a long-period cap (per day or month), often tied to billing; AWS API Gateway usage plans combine both.

## Trade-offs and pitfalls

- **Where to enforce**: at the edge (CDN/WAF, cheap rejection), at the gateway (per API key/route) and in the service (per expensive operation). Layers complement each other.
- **Shared store availability**: if Redis is down, do you **fail open** (allow, protect availability) or **fail closed** (deny, protect the backend)? Decide per endpoint; login and payment endpoints often fail closed.
- **Race conditions**: read-then-write from two instances can both spend the last token. Use an atomic Lua script or `INCR` + `EXPIRE`.
- **Hot keys**: one huge tenant's counter in one Redis shard. Use local pre-aggregation or split the key.
- **Clock skew** across instances: use the store's clock (Redis `TIME`) rather than each host's.
- **Keying by IP** punishes users behind a shared NAT or corporate proxy and is easy to dodge with many IPs. Prefer authenticated identities where possible.
- Retries from well-meaning clients can amplify overload. Send `Retry-After` and make clients use exponential backoff with jitter.
- For LLM APIs, count **tokens** (input + output), not just requests, and consider concurrent-request limits.

## Interview questions

1. **Design a rate limiter for a public API with 20 gateway instances.**
   Clarify the key (API key or tenant) and limits (for example 100 req/s with bursts of 200). Use a token bucket per key in Redis, updated atomically by a Lua script, with the key including a hash tag so it stays on one shard in Redis Cluster. Return 429 with Retry-After and rate-limit headers, decide fail-open vs fail-closed for Redis outages, and keep a coarse per-IP limit at the WAF/CDN for abuse.

2. **Token bucket vs leaky bucket vs sliding window: when would you use each?**
   Token bucket when bursts are acceptable but the average must hold (most APIs). Leaky bucket when the downstream needs a smooth, constant rate (calling a fragile partner API, sending emails). Sliding window when you need fair, precise limits without the fixed-window edge burst. Fixed window only when simplicity matters more than precision.

3. **How does AWS API Gateway rate limiting work, and what does a client see?**
   It uses token buckets: account-level and stage/method throttles (rate and burst), plus per-API-key limits and quotas through usage plans. Over the limit, clients get 429. Throttling there is best-effort and not a billing guarantee, so enforce hard business quotas in your own service if they matter.

4. **Redis, which holds your counters, goes down. What happens?**
   Decide per endpoint in advance. Failing open keeps the product available but removes protection, so pair it with a local in-memory fallback limiter (limit divided by instance count). Failing closed protects fragile backends but turns a cache outage into an API outage. Also add timeouts on the Redis call so a slow Redis doesn't slow every request.

5. **A large customer complains they get 429s even though they're under their limit. What could be wrong?**
   Limits might be keyed by IP and their traffic comes from a few NAT IPs; they may be hitting a per-instance local limit because traffic isn't evenly spread; there could be a lower limit on one route; or their client retries immediately without backoff, burning tokens. Check the limiter's per-key metrics and the headers you return.

## Try it

```bash
cd chapters/06-rate-limiting
python3 token_bucket.py

# Try the Lua script against a throwaway local Redis (if redis-server is installed)
redis-server --port 6399 --bind 127.0.0.1 --save '' --appendonly no --daemonize yes
for i in 1 2 3 4 5; do
  redis-cli -p 6399 --eval redis_token_bucket.lua rl:user:42 , 3 1 1 | tr '\n' ' '; echo
done
# -> "1 2 0", "1 1 0", "1 0 0", then "0 0 <retry ms>" twice: burst of 3, then refused
redis-cli -p 6399 shutdown nosave
```

## Further reading

- RFC 6585, Additional HTTP Status Codes (defines 429): https://www.rfc-editor.org/rfc/rfc6585
- Amazon API Gateway, throttle requests: https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html
- Envoy, global rate limiting: https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting
- Redis, scripting with Lua: https://redis.io/docs/latest/develop/interact/programmability/eval-intro/
