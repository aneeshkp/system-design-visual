#!/usr/bin/env python3
"""A tiny working URL shortener, standard library only.

Shows three ways to make short codes:
  1. A central counter that hands out ranges of ids to each app server,
     turned into base62 (optionally scrambled so codes are not guessable).
  2. A Snowflake-style 64-bit id (time + machine + sequence).
  3. A hash of the long URL, with a collision check.

    python3 shortener.py           # runs the self-test and a short demo
"""
import hashlib
import threading
import time

ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
INDEX = {c: i for i, c in enumerate(ALPHABET)}
LENGTH = 7
SPACE = 62 ** LENGTH  # 3,521,614,606,208 codes


def b62encode(n, width=0):
    if n < 0:
        raise ValueError("negative")
    s = ""
    while n:
        n, r = divmod(n, 62)
        s = ALPHABET[r] + s
    s = s or "0"
    return s.rjust(width, "0")


def b62decode(s):
    n = 0
    for c in s:
        n = n * 62 + INDEX[c]
    return n


# --- 1. Counter with ranges -------------------------------------------------

class RangeAllocator:
    """Stands in for a strongly consistent counter (a database row, etcd, ZooKeeper).

    Each app server takes a block of ids at once, so the shared counter is
    touched once per block instead of once per link.
    """

    def __init__(self, start=0, block=1000):
        self.next_start = start
        self.block = block
        self.lock = threading.Lock()

    def take(self):
        with self.lock:
            lo = self.next_start
            self.next_start += self.block
            return lo, lo + self.block


class Scrambler:
    """A bijection on [0, SPACE): x -> (x * A + B) mod SPACE.

    A must share no factor with SPACE = 2^7 * 31^7, so it must be odd and not
    a multiple of 31. Every id still maps to exactly one code, but neighbouring
    ids no longer give neighbouring codes. This hides the order; it is not
    encryption, so do not rely on it for secrecy.
    """

    def __init__(self, a=1_580_030_173, b=914_617_003):
        assert a % 2 == 1 and a % 31 != 0
        self.a, self.b = a, b
        self.a_inv = pow(a, -1, SPACE)

    def fwd(self, x):
        return (x * self.a + self.b) % SPACE

    def back(self, y):
        return ((y - self.b) * self.a_inv) % SPACE


class AppServer:
    def __init__(self, name, allocator, store, scrambler=None):
        self.name, self.alloc, self.store, self.scr = name, allocator, store, scrambler
        self.lo = self.hi = 0

    def next_id(self):
        if self.lo >= self.hi:
            self.lo, self.hi = self.alloc.take()
        i = self.lo
        self.lo += 1
        return i

    def shorten(self, long_url):
        i = self.next_id()
        if self.scr:
            i = self.scr.fwd(i)
        code = b62encode(i, LENGTH)
        # A real store would use INSERT ... with code as primary key.
        assert code not in self.store, "counter ids never collide"
        self.store[code] = long_url
        return code

    def resolve(self, code):
        return self.store.get(code)


# --- 2. Snowflake-style ids --------------------------------------------------

class Snowflake:
    """41 bits of milliseconds since an epoch, 10 bits machine id, 12 bits sequence.

    No coordination at runtime, roughly time ordered, but 64-bit ids are
    11 base62 characters, longer than a counter needs.
    """

    EPOCH_MS = 1_700_000_000_000

    def __init__(self, machine):
        assert 0 <= machine < 1024
        self.machine, self.last, self.seq = machine, -1, 0

    def next(self, now_ms=None):
        now = now_ms if now_ms is not None else int(time.time() * 1000)
        now = max(now, self.last)      # never go back if the clock steps back
        if now == self.last:
            self.seq = (self.seq + 1) & 0xFFF
            if self.seq == 0:          # 4,096 ids used this millisecond, wait
                while now <= self.last:
                    now += 1
        else:
            self.seq = 0
        self.last = now
        return ((now - self.EPOCH_MS) << 22) | (self.machine << 12) | self.seq


# --- 3. Hash plus collision check -------------------------------------------

def hash_shorten(long_url, store, length=LENGTH, bits_kept=None):
    """Take the first characters of a hash. On a clash with a different URL,
    add a counter to the input and hash again. `bits_kept` shrinks the space
    so the self-test can force collisions."""
    salt = 0
    while True:
        h = int.from_bytes(hashlib.sha256(f"{long_url}#{salt}".encode()).digest()[:8], "big")
        h = h % (2 ** bits_kept) if bits_kept else h % SPACE
        code = b62encode(h, length)
        have = store.get(code)
        if have is None:
            store[code] = long_url
            return code, salt
        if have == long_url:          # same URL shortened before: reuse it
            return code, salt
        salt += 1                     # real collision: try again


# --- Self-test ----------------------------------------------------------------

def self_test():
    for n in (0, 1, 61, 62, 3843, 100_000_000_000, SPACE - 1):
        assert b62decode(b62encode(n)) == n
    assert b62encode(100_000_000_000) == "1L9zO9O"
    assert b62encode(SPACE - 1) == "ZZZZZZZ"

    # Two servers sharing one counter never hand out the same code.
    store = {}
    alloc = RangeAllocator(start=100_000_000_000, block=1000)
    s1, s2 = AppServer("app-1", alloc, store), AppServer("app-2", alloc, store)
    codes = [s.shorten(f"https://example.com/page/{k}") for k in range(2500) for s in (s1, s2)]
    assert len(set(codes)) == len(codes) == 5000
    assert s1.resolve(codes[0]) == "https://example.com/page/0"
    assert all(len(c) == LENGTH for c in codes)

    # Scrambled codes are still unique and reversible, but not sequential.
    scr = Scrambler()
    for x in (0, 1, 2, 123_456_789, SPACE - 1):
        assert scr.back(scr.fwd(x)) == x
    sample = [scr.fwd(x) for x in range(20_000)]
    assert len(set(sample)) == len(sample)
    store2 = {}
    s3 = AppServer("app-3", RangeAllocator(block=100), store2, scr)
    a, b = s3.shorten("https://a.example"), s3.shorten("https://b.example")
    assert abs(b62decode(a) - b62decode(b)) > 1000

    # Snowflake ids are unique and increase within one machine.
    sf = Snowflake(machine=7)
    ids = [sf.next(now_ms=1_800_000_000_000) for _ in range(5000)]
    assert len(set(ids)) == 5000 and ids == sorted(ids)
    assert len(b62encode(ids[-1])) <= 11

    # Hashing with a tiny space forces collisions, which the check resolves.
    hstore = {}
    salts = [hash_shorten(f"https://x.example/{k}", hstore, bits_kept=12)[1] for k in range(2000)]
    assert len(hstore) == 2000            # every URL got its own code
    assert max(salts) > 0                 # and some needed a retry
    again, _ = hash_shorten("https://x.example/5", hstore, bits_kept=12)
    assert hstore[again] == "https://x.example/5"
    return codes, s3, a, b, ids, salts


def main():
    codes, s3, a, b, ids, salts = self_test()
    print("Self-test passed.")
    print(f"Counter ranges: first codes {codes[0]}, {codes[1]}, {codes[2]}, {codes[3]} (sequential, guessable)")
    print(f"Scrambled:      {a}, {b} (still unique, order hidden)")
    print(f"Snowflake id:   {ids[0]} -> {b62encode(ids[0])} ({len(b62encode(ids[0]))} chars)")
    print(f"Hash + check:   2,000 URLs in a 4,096-code space needed {sum(1 for s in salts if s)} retries")


if __name__ == "__main__":
    main()
