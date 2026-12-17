-- Atomic token bucket for Redis (illustrative).
-- Redis runs a script as one atomic step, so two gateway instances can never
-- both spend the last token.
--
-- KEYS[1]  bucket key, e.g. "rl:{tenant42}:user:7"
-- ARGV[1]  capacity (max burst), e.g. 10
-- ARGV[2]  refill rate in tokens per second, e.g. 5
-- ARGV[3]  tokens requested (usually 1)
--
-- Returns {allowed (1/0), tokens_left_floor, retry_after_ms}
--
-- Example:
--   redis-cli --eval redis_token_bucket.lua rl:user:42 , 3 1 1
--
-- The time comes from Redis itself (TIME) so all callers share one clock.

local key       = KEYS[1]
local capacity  = tonumber(ARGV[1])
local rate      = tonumber(ARGV[2])
local requested = tonumber(ARGV[3]) or 1

local t = redis.call('TIME')                      -- {seconds, microseconds}
local now_ms = t[1] * 1000 + math.floor(t[2] / 1000)

local state  = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(state[1])
local ts     = tonumber(state[2])
if tokens == nil then
  tokens = capacity                               -- new client starts full
  ts = now_ms
end

-- Lazy refill based on elapsed time.
local elapsed = math.max(0, now_ms - ts)
tokens = math.min(capacity, tokens + elapsed * rate / 1000)

local allowed = 0
local retry_after_ms = 0
if tokens >= requested then
  tokens = tokens - requested
  allowed = 1
else
  retry_after_ms = math.ceil((requested - tokens) * 1000 / rate)
end

redis.call('HSET', key, 'tokens', tokens, 'ts', now_ms)
-- Expire idle buckets: after this long the bucket would be full anyway.
redis.call('PEXPIRE', key, math.ceil(capacity * 1000 / rate) + 1000)

return {allowed, math.floor(tokens), retry_after_ms}
