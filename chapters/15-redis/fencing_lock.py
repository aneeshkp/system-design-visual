#!/usr/bin/env python3
"""Why a Redis lock with a TTL is not enough on its own, and how fencing tokens fix it.

A lock is acquired with SET lock:report <owner> NX PX 10000 and released only by
its owner (compare-and-delete in a Lua script). But a client can pause (GC, VM
stall, slow network) for longer than the TTL. The lock expires, a second client
takes it, and the first one wakes up still believing it holds the lock.

The fix: every successful acquire also returns a number that only goes up
(for example INCR lock:report:token). The storage remembers the highest token
it has seen and rejects writes carrying an older one.

Run: python3 fencing_lock.py
"""


class LockService:
    """Stands in for Redis: SET NX PX plus an INCR counter for tokens."""

    def __init__(self):
        self.owner = None
        self.expires_at = 0.0
        self.token = 0

    def acquire(self, who, now, ttl):
        if self.owner is None or now >= self.expires_at:
            self.owner, self.expires_at = who, now + ttl
            self.token += 1
            return self.token
        return None


class Storage:
    def __init__(self, fencing):
        self.fencing = fencing
        self.highest = 0
        self.value = None
        self.log = []

    def write(self, who, token, value):
        if self.fencing and token < self.highest:
            self.log.append(f"rejected {who} (token {token} < {self.highest})")
            return False
        self.highest = max(self.highest, token)
        self.value = value
        self.log.append(f"accepted {who} (token {token}) -> {value}")
        return True


def run(fencing):
    locks, store = LockService(), Storage(fencing)
    t1 = locks.acquire("client-1", now=0, ttl=10)
    # client-1 pauses for 15 s (a long GC); its lock expires at t=10.
    t2 = locks.acquire("client-2", now=12, ttl=10)
    store.write("client-2", t2, "report v2")
    # client-1 wakes at t=15 and writes, still thinking it holds the lock.
    store.write("client-1", t1, "report v1 (stale)")
    return store


def main():
    for fencing in (False, True):
        store = run(fencing)
        print(f"{'With' if fencing else 'Without'} fencing tokens:")
        for line in store.log:
            print("  " + line)
        print(f"  final value: {store.value}\n")
    print("Without tokens the paused client overwrote newer data. With tokens the storage")
    print("refused it. Redlock (taking the lock on a majority of independent Redis nodes)")
    print("guards against one Redis node failing, but not against a paused client, so")
    print("anything that must be correct needs fencing. etcd and ZooKeeper hand out a")
    print("number that only goes up (a revision, a zxid) you can use as the token, and a")
    print("database row lock (SELECT ... FOR UPDATE) avoids the problem inside one database.")


if __name__ == "__main__":
    main()
