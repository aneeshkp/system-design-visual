# Caching

## In one minute

A cache keeps frequently read data in fast memory (Redis, Memcached, a local map) so most reads skip the slower database. A Redis hit takes well under a millisecond; a database query might take 5 to 50. The default pattern is **cache-aside**: read the cache, and on a miss read the database and fill the cache with a TTL. Storing data is easy; the hard part is invalidation: knowing when a cached copy is stale and how much staleness the product can tolerate.

## How it works

1. Cache-aside: the app asks the cache first. The first time, it's a miss.
2. So it reads the database, which is much slower.
3. Then it saves the result in the cache with a TTL.
4. The next read is a hit in well under a millisecond. The database never sees it.
5. On an update, write the database, then **delete** the key so the next read loads fresh data.

`cache_aside.py` runs all five steps, then shows TTL expiry, LRU eviction under a skewed (80/20) workload, and a cache stampede with 50 concurrent requests: 50 database reads without protection, 1 with a per-key lock.

## Key terms

- **Cache-aside (lazy loading)**: app reads cache, falls back to DB, fills cache. Most common.
- **Read-through**: the cache library loads from the DB itself on a miss.
- **Write-through**: write cache and DB together (fresh cache, slower writes).
- **Write-behind (write-back)**: write cache now, DB later (fast, risk of loss).
- **TTL**: time to live; a safety net that bounds staleness.
- **Eviction**: LRU (least recently used), LFU (least frequently used), random; Redis `maxmemory-policy`.
- **Hit ratio**: hits / (hits + misses). The key metric.
- **Cache stampede / thundering herd / dogpile**: many misses on one hot key at once overwhelm the DB.
- **Request coalescing / single-flight**: one in-flight load per key; others wait for its result.
- **Negative caching**: cache "not found" briefly so repeated lookups of missing keys don't hit the DB.
- **Layers**: browser, CDN, API gateway, in-process, distributed (Redis), database buffer pool.

## Trade-offs and pitfalls

- **Delete, don't update, on write.** Two writers setting the cache can interleave and leave the older value cached forever (until TTL). A delete forces a fresh read. There's still a small race (a reader fills with a stale value just after the delete); short TTLs or delayed double-delete narrow it.
- **Stampedes**: protect hot keys with a lock (`SET lock:k NX PX`), single-flight, or early probabilistic refresh, and add jitter to TTLs so keys don't expire together.
- **Cold start**: after a deploy or cache flush, the DB takes the full load. Warm caches or ramp traffic.
- **Cache penetration**: requests for keys that don't exist always miss. Negative caching or a Bloom filter helps.
- **Big or hot keys** concentrate load on one Redis shard. Split values or replicate hot keys (local L1 cache in front).
- **Consistency**: caches make reads eventually consistent. Don't cache data that must be strongly consistent (balances) without a plan.
- The cache becomes a dependency: if Redis goes down, can the DB survive the full read load? Size the DB or degrade gracefully.

## Interview questions

1. **Walk me through how you'd add a cache to a read-heavy user-profile service on AWS.**
   Measure the read/write ratio and acceptable staleness first. Use ElastiCache for Redis (cluster mode, replicas across AZs) with cache-aside: GET profile:id, on miss read RDS/DynamoDB, SET with a TTL like 5 minutes plus jitter, and DEL on update. Watch hit ratio, latency and evictions in CloudWatch, protect hot keys from stampedes, and make sure the database can survive a cache outage.

2. **Why delete the cache entry on update instead of writing the new value?**
   With concurrent writers, "write DB then SET cache" can interleave as A writes DB, B writes DB, B sets cache, A sets cache, leaving A's older value cached. Deleting means the next reader loads whatever the DB holds now. It's also simpler when the cached value is derived from several tables.

3. **What is a cache stampede and how do you prevent it?**
   A popular key expires and hundreds of requests miss at once, all querying the database, which can tip it over. Prevent it with a per-key lock or single-flight so only one request rebuilds, serve-stale-while-revalidate, refreshing hot keys early before expiry, and TTL jitter so many keys don't expire at the same moment.

4. **Redis vs Memcached vs DynamoDB DAX: when would you choose each?**
   Redis (ElastiCache/MemoryDB) for rich data structures (sorted sets, hashes, streams), replication, persistence options, Lua scripts and pub/sub, which covers most cases. Memcached for simple, multi-threaded, purely ephemeral key-value caching. DAX is a write-through cache that speaks the DynamoDB API, giving microsecond reads with almost no code change, but only for DynamoDB.

5. **How do you decide what TTL to use?**
   Ask the product how stale the data may be, then pick the longest TTL that meets it, since longer TTLs raise the hit ratio. Use event-driven invalidation (delete on write) for correctness and TTL as the safety net. For data that rarely changes (config, catalog) use long TTLs; for fast-changing data use short ones or don't cache.

6. **The cache hit ratio dropped from 95% to 60% after a deploy. What do you check?**
   Whether the cache key format changed (new prefix, added parameter, versioned key), whether TTLs shrank, whether memory pressure is causing evictions (`evicted_keys` metric), and whether the access pattern changed (a new feature reading cold data). Also check that writes aren't deleting more keys than intended.

## Try it

```bash
cd chapters/14-caching
python3 cache_aside.py

# With a throwaway local Redis, if installed:
redis-server --port 6399 --bind 127.0.0.1 --save '' --appendonly no --daemonize yes
redis-cli -p 6399 SET user:42 '{"name":"Nina"}' EX 60     # cache with TTL
redis-cli -p 6399 TTL user:42
redis-cli -p 6399 SET lock:user:42 1 NX PX 5000           # stampede lock: first caller wins
redis-cli -p 6399 SET lock:user:42 1 NX PX 5000           # (nil) for everyone else
redis-cli -p 6399 INFO stats | grep -E 'keyspace_(hits|misses)|evicted_keys'
redis-cli -p 6399 shutdown nosave
```

## Further reading

- AWS, Caching overview and best practices: https://aws.amazon.com/caching/
- Redis documentation: https://redis.io/docs/latest/
- Scaling Memcache at Facebook (NSDI 2013): https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala
