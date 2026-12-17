#!/usr/bin/env python3
"""Sharding: hash mod N vs consistent hashing with virtual nodes.

Counts how many of 100,000 keys move to a different shard when a shard is
added or removed, and how evenly keys spread with and without virtual nodes.
Also shows a hot key problem.

Run: python3 consistent_hash.py
"""
import bisect
import hashlib
from collections import Counter

KEYS = [f"user:{i}" for i in range(100_000)]


def h(s):
    # md5 is fine for placement (not security); stable across runs and machines.
    return int.from_bytes(hashlib.md5(s.encode()).digest()[:8], "big")


class ModN:
    def __init__(self, shards):
        self.shards = list(shards)

    def shard_for(self, key):
        return self.shards[h(key) % len(self.shards)]


class Ring:
    def __init__(self, shards, vnodes=1):
        self.vnodes = vnodes
        self.points, self.owners = [], []
        for s in shards:
            self.add(s)

    def add(self, shard):
        for v in range(self.vnodes):
            p = h(f"{shard}#vnode{v}")
            i = bisect.bisect(self.points, p)
            self.points.insert(i, p)
            self.owners.insert(i, shard)

    def remove(self, shard):
        keep = [(p, o) for p, o in zip(self.points, self.owners) if o != shard]
        self.points = [p for p, _ in keep]
        self.owners = [o for _, o in keep]

    def shard_for(self, key):
        # First ring point clockwise from the key's hash (wrap around).
        i = bisect.bisect(self.points, h(key)) % len(self.points)
        return self.owners[i]


def placement(router):
    return {k: router.shard_for(k) for k in KEYS}


def moved(before, after):
    return sum(1 for k in KEYS if before[k] != after[k])


def spread(place):
    counts = Counter(place.values())
    lo, hi = min(counts.values()), max(counts.values())
    ideal = len(KEYS) / len(counts)
    return f"min {lo:,} / max {hi:,} keys per shard (ideal {ideal:,.0f}, max is {hi / ideal:.2f}x ideal)"


def main():
    four = ["shard-a", "shard-b", "shard-c", "shard-d"]
    five = four + ["shard-e"]
    n = len(KEYS)
    print(f"{n:,} keys, growing from 4 to 5 shards. Ideal move: 1/5 = {n // 5:,} keys\n")

    a, b = placement(ModN(four)), placement(ModN(five))
    print("hash(key) % N")
    print(f"  spread with 4 shards: {spread(a)}")
    print(f"  keys moved when adding shard-e: {moved(a, b):,} ({moved(a, b) / n:.0%})")
    print("  Almost everything moves: every cache goes cold / every row must migrate.\n")

    for vn in (1, 200):
        ring = Ring(four, vnodes=vn)
        before = placement(ring)
        ring.add("shard-e")
        after = placement(ring)
        print(f"Consistent hashing, {vn} virtual node(s) per shard")
        print(f"  spread with 4 shards: {spread(before)}")
        print(f"  keys moved when adding shard-e: {moved(before, after):,} ({moved(before, after) / n:.0%})")
        new_owner = Counter(after[k] for k in KEYS if before[k] != after[k])
        print(f"  every moved key went to: {dict(new_owner)}")
        ring.remove("shard-b")
        after_remove = placement(ring)
        from_b = sum(1 for k in KEYS if after[k] == "shard-b")
        print(f"  removing shard-b moves {moved(after, after_remove):,} keys "
              f"(exactly the {from_b:,} it owned)\n")

    print("Virtual nodes give each shard many small arcs of the ring, so load is even")
    print("and a new shard takes a little from every existing shard.\n")

    print("Hot keys: even a perfect hash can't split one key.")
    traffic = Counter()
    ring = Ring(five, vnodes=200)
    for i in range(10_000):
        key = "user:celebrity" if i % 4 == 0 else f"user:{i}"
        traffic[ring.shard_for(key)] += 1
    for shard, reqs in sorted(traffic.items()):
        bar = "#" * (reqs // 200)
        print(f"  {shard}: {reqs:5,} requests {bar}")
    print("  25% of traffic is one key, so its shard runs hot. Fixes: cache it, add a")
    print("  random suffix (write sharding) and fan in on read, or give it its own shard.")


if __name__ == "__main__":
    main()
