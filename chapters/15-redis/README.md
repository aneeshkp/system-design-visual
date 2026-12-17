# Redis in practice

## In one minute

Redis is an in-memory data structure server. Reads and writes usually take well under a millisecond, and it offers more than plain keys and values: **strings** (cached blobs, counters), **hashes** (an object such as a session), **sorted sets** (leaderboards, sliding-window rate limits, delay queues), **streams** (an append-only log with consumer groups) and **pub/sub** (fire-and-forget fan-out). Commands run one at a time on a single main thread, so every command is atomic, and one slow command blocks everyone. You choose how much durability you want (RDB snapshots, an AOF log or both), replication is asynchronous, Sentinel handles failover for a single primary, and Redis Cluster splits data across **16,384 hash slots**.

## How it works

1. Two app servers send `INCR` on the same rate-limit key at the same moment. Redis runs commands one at a time, so the count is exactly 2. No lock is needed.
2. A sorted set keeps members ordered by score. `ZINCRBY` adds points, and reading the top 3 is a fast range query (`ZRANGE key 0 2 REV`).
3. Memory reaches `maxmemory`. With `allkeys-lru`, Redis evicts keys that were used least recently (it samples a few keys and evicts the oldest of the sample). With the default `noeviction`, the write fails with an OOM error instead.
4. Writes are appended to the AOF and flushed to disk once a second by default (`appendfsync everysec`). RDB snapshots save the whole dataset now and then, so a restart can reload.
5. A replica copies every write asynchronously. Three Sentinels watch the primary and need a quorum (here 2) to agree that it is down.
6. The primary dies. Sentinels promote the replica and clients ask them for the new address. Writes that had not reached the replica yet are lost.

The scripts in this folder:

- `redis_sim.py`: lost updates with GET then SET versus atomic `INCR`, TTL expiry, `noeviction` versus `allkeys-random` versus sampled `allkeys-lru` when the popular keys change, a fixed-window versus a sliding-window rate limiter, and the memory formula.
- `leaderboard.py`: a sorted-set leaderboard with top N, my rank and the players around me, over 5,000 players.
- `cluster_slots.py`: CRC16 hash slots (checked against the value in the Redis Cluster spec), hash tags, a `MOVED` redirect and how evenly random keys spread.
- `fencing_lock.py`: a lock with a TTL, a client that pauses past the TTL, and how a fencing token stops the stale write.

## Key terms

- **Strings**: `GET`, `SET key value EX 60`, `INCR`, `SET key value NX PX 5000` (set only if absent, with a TTL in ms).
- **Hash**: field-value pairs under one key (`HSET session:42 user 42 cart 3`). Good for objects you update field by field.
- **Sorted set (ZSET)**: members ordered by a score. `ZADD`, `ZINCRBY`, `ZRANGE ... REV`, `ZREVRANK`, `ZREMRANGEBYSCORE`. Most operations are O(log N).
- **Stream**: an append-only log. `XADD` to append, `XREADGROUP` to read as part of a consumer group, `XACK` to confirm. Unacknowledged entries stay in a pending list so another consumer can claim them (`XAUTOCLAIM`).
- **Pub/sub**: messages go to whoever is subscribed right now. Nothing is stored, so offline subscribers miss them.
- **TTL**: `EXPIRE`, `TTL`. Expired keys are removed when touched and by a background sweep.
- **maxmemory-policy**: what happens when memory is full. `noeviction` (default), `allkeys-lru`, `allkeys-lfu`, `allkeys-random`, `volatile-lru`, `volatile-lfu`, `volatile-random`, `volatile-ttl`. The `volatile-*` policies only consider keys that have a TTL.
- **RDB**: point-in-time snapshot written by a forked child process. Compact, fast to load, loses writes since the last snapshot.
- **AOF**: append-only file of write commands. `appendfsync everysec` (default) can lose about a second of writes; `always` is safest and slowest.
- **Replication**: asynchronous copy from primary to replicas. `WAIT` can block until N replicas confirm a write, but it does not make Redis strongly consistent.
- **Sentinel**: a group of processes that watch a primary, agree it has failed by quorum, promote a replica and tell clients the new address.
- **Redis Cluster**: keys map to 16,384 hash slots (`CRC16(key) mod 16384`), slots are spread over primaries, each with replicas. Clients follow `MOVED` and `ASK` redirects.
- **Hash tag**: `{user:42}:cart` hashes only `user:42`, so related keys share a slot and multi-key commands work.
- **Hot key / big key**: one key with huge traffic, or one key holding a huge value or collection. Both concentrate load on one shard.
- **Fencing token**: a number that goes up with every lock grant, checked by the storage to reject writes from an old lock holder.

## Trade-offs and pitfalls

- **One slow command stalls everything.** `KEYS *`, `SMEMBERS` on a set with millions of members, `DEL` of a huge key or a long Lua script blocks all clients. Use `SCAN`, `SSCAN`, `HSCAN`, `UNLINK` (frees memory in the background) and keep scripts short. Check `SLOWLOG GET`.
- **Big keys** make memory uneven across cluster nodes, slow down replication and migrations, and block on delete. Split them (by time bucket or by hash of a sub-id). `redis-cli --bigkeys` and `--memkeys` find them.
- **Hot keys** overload one node no matter how many you add. Cache them in the app process for a second or two, read from replicas, or split the key into several parts and combine on read.
- **noeviction surprises people.** A cache with no `maxmemory-policy` set starts failing writes when full. A store that must not lose data (sessions, queues) should not share an instance with an evicting cache.
- **Forking for RDB or AOF rewrite** uses copy-on-write. Under heavy writes memory can grow a lot during the snapshot, so leave headroom below the machine's RAM.
- **Async replication can lose acknowledged writes** on failover. Treat Redis as fast and usually durable, not as the system of record for money.
- **Locks need fencing.** `SET lock NX PX` is fine for efficiency (avoid doing the same work twice). For correctness, a paused client can outlive its lock. Redlock does not fix that; a fencing token checked by the storage does.
- **Pub/sub loses messages** for anyone not connected. If consumers must catch up, use streams (or Kafka).
- **Cluster limits multi-key operations** to one slot. Design keys with hash tags, but not so many that one slot becomes hot.
- **Security**: bind to private addresses, require auth (ACL users), turn on TLS where offered, and rename or block dangerous commands (`FLUSHALL`, `CONFIG`, `KEYS`) for app users. An open Redis on the internet is a common breach.

## Interview questions

1. **Design a leaderboard for 10 million players that shows the top 100 and each player's rank.**
   A sorted set per board and period (`lb:2026-12`). `ZINCRBY` on each score event, `ZRANGE lb 0 99 REV WITHSCORES` for the top 100 and `ZREVRANK lb player` for a player's rank; both are O(log N). At roughly 100 bytes per entry, 10 million players is around a gigabyte, so one primary with a replica is enough. Write scores to a database too so the board can be rebuilt, and expire old periods.

2. **How would you build a rate limiter with Redis?**
   Fixed window: `INCR rl:{ip}:{minute}` and `EXPIRE` it on the first hit; simple and cheap, but a burst across the window edge can let through twice the limit. Sliding window log: a sorted set of request timestamps, `ZREMRANGEBYSCORE` old ones, `ZCARD`, then `ZADD`, run as one Lua script so it is atomic. Token bucket: store tokens and last refill time in a hash, updated in a Lua script. Return 429 with `Retry-After`.

3. **Redis is at 100% CPU on one node of a cluster while the others are idle. What do you check?**
   A hot key (use `redis-cli --hotkeys` with an LFU policy, or client-side metrics), a big key with slow commands (`SLOWLOG`, `--bigkeys`), or a slot imbalance from heavy hash tag use. Fixes: local caching of the hot key, reading from replicas, splitting the key, or moving slots.

4. **RDB or AOF?**
   RDB gives compact snapshots that load quickly but can lose minutes of writes. AOF with `everysec` loses at most about a second but is bigger and slower to replay. Many setups run both: AOF for durability and RDB for backups. A pure cache can run with neither.

5. **Is a Redis lock safe for preventing double charges?**
   Not by itself. Replication is asynchronous, so a failover can lose the lock, and a client paused by GC can keep working after its TTL expires. Use the lock to avoid wasted work, and enforce correctness in the system of record: an idempotency key with a unique constraint, a row lock, or a fencing token the storage checks.

6. **When would you choose Redis streams over Kafka?**
   Streams suit modest volumes where Redis is already in the stack: a job queue with consumer groups, acknowledgments and retries. Kafka suits high throughput, long retention, many independent consumer groups and replaying history from disk. Redis keeps the stream in memory, so long retention gets expensive.

## Try it

```bash
cd chapters/15-redis
python3 redis_sim.py
python3 leaderboard.py
python3 cluster_slots.py
python3 fencing_lock.py

# With a throwaway local Redis, if installed:
redis-server --port 6399 --bind 127.0.0.1 --save '' --appendonly no --daemonize yes
redis-cli -p 6399 INCR rl:ip9
redis-cli -p 6399 EXPIRE rl:ip9 60
redis-cli -p 6399 ZINCRBY lb 50 nina
redis-cli -p 6399 ZINCRBY lb 30 sam
redis-cli -p 6399 ZRANGE lb 0 2 REV WITHSCORES
redis-cli -p 6399 CONFIG GET maxmemory-policy
redis-cli -p 6399 shutdown nosave
```

## Further reading

- Redis data types: https://redis.io/docs/latest/develop/data-types/
- Key eviction: https://redis.io/docs/latest/develop/reference/eviction/
- Persistence: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/
- Replication: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/
- Sentinel: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/
- Redis Cluster specification: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/
- Distributed locks with Redis: https://redis.io/docs/latest/develop/use/patterns/distributed-locks/
