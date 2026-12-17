#!/usr/bin/env python3
"""Cache-aside with TTL, LRU eviction, delete-on-write and stampede protection.

The "database" sleeps to simulate slow queries; the cache is an in-process
LRU standing in for Redis/ElastiCache.

Run: python3 cache_aside.py
"""
import random
import threading
import time
from collections import OrderedDict


class SlowDB:
    def __init__(self, latency=0.05):
        self.rows = {f"user:{i}": {"id": i, "name": f"user-{i}", "v": 1} for i in range(100)}
        self.latency = latency
        self.reads = 0
        self.lock = threading.Lock()

    def get(self, key):
        with self.lock:
            self.reads += 1
        time.sleep(self.latency)
        row = self.rows.get(key)
        return dict(row) if row else None

    def update(self, key, **changes):
        time.sleep(self.latency / 5)
        self.rows[key].update(changes)
        self.rows[key]["v"] += 1


class LRUCache:
    """TTL + LRU eviction, like Redis with maxmemory-policy allkeys-lru."""

    def __init__(self, capacity):
        self.capacity = capacity
        self.data = OrderedDict()  # key -> (value, expires_at)
        self.hits = self.misses = self.evictions = 0
        self.lock = threading.Lock()

    def get(self, key):
        with self.lock:
            item = self.data.get(key)
            if item is None or item[1] < time.monotonic():
                if item:
                    del self.data[key]
                self.misses += 1
                return None
            self.data.move_to_end(key)  # mark as recently used
            self.hits += 1
            return item[0]

    def set(self, key, value, ttl):
        with self.lock:
            # Jitter spreads expiries so keys set together don't expire together.
            expires = time.monotonic() + ttl * random.uniform(0.9, 1.1)
            self.data[key] = (value, expires)
            self.data.move_to_end(key)
            while len(self.data) > self.capacity:
                self.data.popitem(last=False)  # evict least recently used
                self.evictions += 1

    def delete(self, key):
        with self.lock:
            self.data.pop(key, None)


class Repo:
    """Cache-aside: the application talks to both cache and database."""

    def __init__(self, db, cache, ttl=30, protect=True):
        self.db, self.cache, self.ttl, self.protect = db, cache, ttl, protect
        self.key_locks = {}
        self.locks_guard = threading.Lock()

    def _lock_for(self, key):
        with self.locks_guard:
            return self.key_locks.setdefault(key, threading.Lock())

    def get_user(self, key):
        value = self.cache.get(key)
        if value is not None:
            return value
        if not self.protect:
            value = self.db.get(key)
            self.cache.set(key, value, self.ttl)
            return value
        # Stampede protection: one caller rebuilds, the others wait for it.
        # (In Redis: SET lock:key NX PX 5000, or request coalescing in-process.)
        with self._lock_for(key):
            value = self.cache.get(key)  # someone may have filled it while we waited
            if value is None:
                value = self.db.get(key)
                self.cache.set(key, value, self.ttl)
            return value

    def rename_user(self, key, name):
        self.db.update(key, name=name)  # 1. write the source of truth
        self.cache.delete(key)          # 2. delete (not overwrite) the cached copy


def timed(fn):
    t = time.perf_counter()
    result = fn()
    return result, (time.perf_counter() - t) * 1000


def main():
    db = SlowDB()
    cache = LRUCache(capacity=20)
    repo = Repo(db, cache)

    print("1) Miss, then hit")
    _, ms = timed(lambda: repo.get_user("user:42"))
    print(f"   first read : {ms:6.1f} ms (miss -> database -> SET with TTL)")
    _, ms = timed(lambda: repo.get_user("user:42"))
    print(f"   second read: {ms:6.3f} ms (hit, database untouched)")

    print("\n2) Update: write the DB, then DELETE the key")
    repo.rename_user("user:42", "Nina")
    print(f"   key still cached? {'yes' if 'user:42' in cache.data else 'no'}")
    print(f"   next read returns: {repo.get_user('user:42')} (fresh from DB)")

    print("\n3) TTL expiry")
    short = Repo(db, LRUCache(10), ttl=0.1)
    short.get_user("user:1")
    time.sleep(0.15)
    before = db.reads
    short.get_user("user:1")
    print(f"   after the TTL passed, the read went to the DB again: {db.reads - before} DB read")

    print("\n4) LRU eviction with capacity 20 and a skewed workload")
    db.reads = 0
    cache.hits = cache.misses = 0
    hot = [f"user:{i}" for i in range(10)]
    cold = [f"user:{i}" for i in range(10, 100)]
    random.seed(1)
    db.latency = 0
    for _ in range(2000):
        key = random.choice(hot) if random.random() < 0.8 else random.choice(cold)
        repo.get_user(key)
    total = cache.hits + cache.misses
    print(f"   hit ratio {cache.hits / total:.0%}, evictions {cache.evictions}, DB reads {db.reads}")
    print("   Hot keys stay cached because they keep getting touched; cold keys churn.")

    print("\n5) Stampede: 50 concurrent requests for a key that just expired")
    db.latency = 0.05
    for protect in (False, True):
        db.reads = 0
        c = LRUCache(100)
        r = Repo(db, c, protect=protect)
        threads = [threading.Thread(target=r.get_user, args=("user:7",)) for _ in range(50)]
        _, ms = timed(lambda: ([t.start() for t in threads], [t.join() for t in threads]))
        label = "with per-key lock" if protect else "no protection    "
        print(f"   {label}: {db.reads:2d} DB reads, {ms:5.0f} ms")
    print("\nTakeaways: delete on write, add TTL jitter, protect hot keys from stampedes,")
    print("and always ask how stale the product can tolerate.")


if __name__ == "__main__":
    main()
