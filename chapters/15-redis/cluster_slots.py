#!/usr/bin/env python3
"""How Redis Cluster maps keys to 16,384 hash slots, and why hash tags matter.

slot = CRC16(key) mod 16384, using the CRC16 variant from the Redis Cluster
specification (XMODEM: polynomial 0x1021, initial value 0). If the key has a
{hash tag}, only the part between the first '{' and the next '}' is hashed,
as long as that part is not empty.

Run: python3 cluster_slots.py
"""
import random
from collections import Counter

SLOTS = 16384


def crc16(data: bytes) -> int:
    crc = 0
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else (crc << 1)
            crc &= 0xFFFF
    return crc


def hash_part(key: str) -> str:
    start = key.find("{")
    if start != -1:
        end = key.find("}", start + 1)
        if end != -1 and end != start + 1:
            return key[start + 1:end]
    return key


def slot(key: str) -> int:
    return crc16(hash_part(key).encode()) % SLOTS


# Three primaries splitting the slots evenly, like a fresh redis-cli --cluster create.
NODES = [("A", 0, 5460), ("B", 5461, 10922), ("C", 10923, 16383)]


def owner(s):
    for name, lo, hi in NODES:
        if lo <= s <= hi:
            return name
    raise ValueError(s)


def main():
    # Check value from the Redis Cluster specification.
    assert crc16(b"123456789") == 0x31C3, "CRC16 does not match the spec"
    print("CRC16('123456789') = 0x31C3, matching the Redis Cluster spec\n")

    print("Keys without hash tags scatter across nodes:")
    for k in ("user:42:cart", "user:42:profile", "user:42:orders"):
        s = slot(k)
        print(f"  {k:20s} slot {s:5d} -> node {owner(s)}")
    print("  MGET or MULTI over these fails with CROSSSLOT when they land in different slots.\n")

    print("With a hash tag, only {user:42} is hashed, so they share one slot:")
    for k in ("{user:42}:cart", "{user:42}:profile", "{user:42}:orders"):
        s = slot(k)
        print(f"  {k:20s} slot {s:5d} -> node {owner(s)}")

    print("\nA client with an old slot map gets redirected:")
    k = "session:abc"
    s = slot(k)
    print(f"  client asks node A for {k}; node A replies: MOVED {s} <address of node {owner(s)}>"
          if owner(s) != "A" else f"  {k} is on node A already (slot {s})")
    print("  Smart clients cache the slot map and refresh it on MOVED.\n")

    print("Spread of 100,000 random keys over the three nodes:")
    rng = random.Random(5)
    counts = Counter(owner(slot(f"key:{rng.getrandbits(48)}")) for _ in range(100000))
    for name, _, _ in NODES:
        print(f"  node {name}: {counts[name]:6,d}")
    print("\nEven key counts do not mean even load: one hot key (a celebrity's profile)")
    print("still lives in one slot on one node. Fix it with a local cache in front,")
    print("reading from replicas, or splitting the key into likes:post9:0 .. likes:post9:9")
    print("(no shared hash tag, so the parts spread over slots) and summing them.")


if __name__ == "__main__":
    main()
