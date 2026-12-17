#!/usr/bin/env python3
"""A tiny in-process stand-in for Redis: single-threaded commands, TTLs,
maxmemory eviction policies and two rate limiters.

Nothing here talks to a real Redis. It shows the ideas with plain Python so
you can change the numbers and rerun.

Run: python3 redis_sim.py
"""
import random
from collections import OrderedDict

OVERHEAD = 60  # rough bytes of bookkeeping per key (dict entry, object header, expiry)


class MiniRedis:
    """Commands run one at a time, like Redis's single main thread.

    maxmemory is in bytes; memory is estimated as key + value + OVERHEAD.
    Policies: noeviction, allkeys-lru, allkeys-random, volatile-ttl.
    LRU is approximated the way Redis does it: sample a few keys and evict
    the least recently used of the sample (maxmemory-samples, default 5).
    """

    def __init__(self, maxmemory=None, policy="noeviction", samples=5, seed=1):
        self.data = OrderedDict()   # key -> value
        self.expires = {}           # key -> expiry time
        self.last_used = {}         # key -> logical clock of last access
        self.maxmemory, self.policy, self.samples = maxmemory, policy, samples
        self.clock = 0.0            # logical time in seconds
        self.ops = 0
        self.evicted = 0
        self.rng = random.Random(seed)

    # --- helpers -----------------------------------------------------------
    def _size(self, k, v):
        return len(k) + len(str(v)) + OVERHEAD

    def used_memory(self):
        return sum(self._size(k, v) for k, v in self.data.items())

    def _expired(self, k):
        exp = self.expires.get(k)
        return exp is not None and exp <= self.clock

    def _touch(self, k):
        self.ops += 1
        self.last_used[k] = self.ops

    def _delete(self, k):
        self.data.pop(k, None)
        self.expires.pop(k, None)
        self.last_used.pop(k, None)

    def _evict_one(self):
        if self.policy == "volatile-ttl":
            pool = [k for k in self.data if k in self.expires]
        else:
            pool = list(self.data)
        if not pool:
            return False
        sample = self.rng.sample(pool, min(self.samples, len(pool)))
        if self.policy == "allkeys-lru":
            victim = min(sample, key=lambda k: self.last_used.get(k, 0))
        elif self.policy == "volatile-ttl":
            victim = min(sample, key=lambda k: self.expires[k])
        else:  # allkeys-random
            victim = sample[0]
        self._delete(victim)
        self.evicted += 1
        return True

    # --- commands ----------------------------------------------------------
    def get(self, k):
        if k in self.data and self._expired(k):
            self._delete(k)  # lazy expiry on access
        if k not in self.data:
            return None
        self._touch(k)
        return self.data[k]

    def set(self, k, v, ex=None):
        if self.maxmemory is not None:
            need = self._size(k, v) - (self._size(k, self.data[k]) if k in self.data else 0)
            while self.used_memory() + need > self.maxmemory:
                if self.policy == "noeviction" or not self._evict_one():
                    raise MemoryError("OOM command not allowed when used memory > 'maxmemory'")
        self.data[k] = v
        if ex is not None:
            self.expires[k] = self.clock + ex
        else:
            self.expires.pop(k, None)
        self._touch(k)
        return "OK"

    def incr(self, k):
        # One command, executed whole before the next one starts: atomic.
        v = int(self.get(k) or 0) + 1
        ttl = self.expires.get(k)
        self.set(k, v)
        if ttl is not None:
            self.expires[k] = ttl
        return v

    def expire(self, k, seconds):
        if k in self.data:
            self.expires[k] = self.clock + seconds
            return 1
        return 0

    def ttl(self, k):
        if k not in self.data or self._expired(k):
            return -2
        if k not in self.expires:
            return -1
        return round(self.expires[k] - self.clock)


def demo_single_thread():
    print("1) Why INCR needs no lock")
    r = MiniRedis()
    # Two clients doing read-modify-write themselves. Their commands interleave.
    r.set("likes", 0)
    a = int(r.get("likes"))   # client A reads 0
    b = int(r.get("likes"))   # client B reads 0
    r.set("likes", a + 1)     # A writes 1
    r.set("likes", b + 1)     # B writes 1, overwriting A's work
    print(f"   GET then SET from two clients: likes = {r.get('likes')} (one update lost)")
    r.set("likes", 0)
    r.incr("likes")
    r.incr("likes")
    print(f"   INCR from two clients:         likes = {r.get('likes')} (each command is atomic)")


def demo_ttl():
    print("\n2) TTLs")
    r = MiniRedis()
    r.set("session:42", "user=42;cart=3", ex=1800)
    print(f"   SET session:42 EX 1800 -> TTL {r.ttl('session:42')} s")
    r.clock += 1799
    print(f"   after 1799 s: GET -> {r.get('session:42')!r}")
    r.clock += 2
    print(f"   after 1801 s: GET -> {r.get('session:42')!r} (expired)")


def demo_eviction():
    print("\n3) maxmemory and eviction policies")
    print("   1,000 products, room for about 300. 80% of reads hit 100 popular ones,")
    print("   and halfway through, a different 100 become popular.")
    keys = [f"product:{i}" for i in range(1000)]
    value = "x" * 100
    per_key = len(keys[0]) + len(value) + OVERHEAD
    maxmem = per_key * 300
    for policy in ("noeviction", "allkeys-random", "allkeys-lru"):
        r = MiniRedis(maxmemory=maxmem, policy=policy)
        rng = random.Random(7)
        hits = misses = errors = 0
        for i in range(20000):
            hot = keys[:100] if i < 10000 else keys[500:600]
            k = rng.choice(hot) if rng.random() < 0.8 else rng.choice(keys)
            found = r.get(k) is not None
            if i >= 10000:
                hits, misses = hits + found, misses + (not found)
            if found:
                continue
            try:
                r.set(k, value)  # cache-aside fill
            except MemoryError:
                errors += 1
        print(f"   {policy:15s} hit ratio after the shift {hits / (hits + misses):5.1%}  "
              f"evicted {r.evicted:5d}  failed writes {errors}")
    print("   noeviction refuses writes once full and stays stuck with old keys.")
    print("   LRU (sampled, like Redis) follows the new popular keys and beats random.")


TIMES = (50, 52, 54, 56, 58, 61, 62, 63, 64, 65)


def demo_rate_limits():
    print("\n4) Rate limits: 5 requests per 60 s for one IP, burst around t=60")
    r = MiniRedis()
    # Fixed window: INCR a key per minute, EXPIRE it on first use.
    out = []
    for t in TIMES:
        r.clock = t
        key = f"rl:ip9:{int(t // 60)}"
        n = r.incr(key)
        if n == 1:
            r.expire(key, 60)
        out.append(f"t={t}:{'ok' if n <= 5 else '429'}")
    print("   fixed window  ", " ".join(out))
    # Sliding window log: a sorted set of request timestamps per IP.
    log = []  # stands in for ZADD/ZREMRANGEBYSCORE/ZCARD on one sorted set
    out = []
    for t in TIMES:
        log = [x for x in log if x > t - 60]   # ZREMRANGEBYSCORE key -inf (t-60)
        allowed = len(log) < 5                 # ZCARD key
        if allowed:
            log.append(t)                      # ZADD key t t
        out.append(f"t={t}:{'ok' if allowed else '429'}")
    print("   sliding window", " ".join(out))
    print("   The fixed window resets at t=60, so 10 requests get through in 15 seconds.")
    print("   The sliding window counts the last 60 seconds, so it holds the line at 5.")


def demo_memory():
    print("\n5) Memory estimate: keys x (key + value + ~50 to 70 bytes)")
    for keys, kb, vb in ((10e6, 20, 100), (100e6, 20, 100), (100e6, 30, 1000)):
        gb = keys * (kb + vb + OVERHEAD) / 1e9
        print(f"   {keys / 1e6:5.0f}M keys x ({kb} + {vb} + {OVERHEAD}) B = {gb:6.1f} GB, "
              f"x1.3 headroom = {gb * 1.3:6.1f} GB")


if __name__ == "__main__":
    demo_single_thread()
    demo_ttl()
    demo_eviction()
    demo_rate_limits()
    demo_memory()
