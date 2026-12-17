#!/usr/bin/env python3
"""Leader-follower replication with asynchronous replicas.

A primary takes writes and appends them to a log. Two replicas apply the log
after a delay (replica lag). Shows:
- a stale read from a lagging replica
- read-your-writes by routing a user's reads to the primary for a while
- failover to a replica that loses the last unreplicated writes
- the same failover with semi-sync replication (no loss, slower writes)

Time is simulated in milliseconds; nothing sleeps.

Run: python3 replication_sim.py
"""


class Node:
    def __init__(self, name, lag_ms=0):
        self.name = name
        self.lag_ms = lag_ms
        self.data = {}
        self.applied = 0  # log position applied

    def apply_until(self, log, now):
        while self.applied < len(log) and log[self.applied]["t"] + self.lag_ms <= now:
            entry = log[self.applied]
            self.data[entry["key"]] = entry["value"]
            self.applied += 1


class Cluster:
    def __init__(self, sync_replica=None):
        self.primary = Node("primary")
        self.replicas = [Node("replica-1", lag_ms=40), Node("replica-2", lag_ms=250)]
        self.log = []
        self.now = 0
        self.sync_replica = sync_replica  # name of a replica that must ack writes
        self.recent_writers = {}           # user -> time of last write

    def tick(self, ms):
        self.now += ms
        for r in self.replicas:
            r.apply_until(self.log, self.now)

    def write(self, user, key, value):
        entry = {"t": self.now, "key": key, "value": value}
        self.log.append(entry)
        self.primary.data[key] = value
        self.primary.applied = len(self.log)
        latency = 2
        if self.sync_replica:
            # Semi-sync: wait until one replica has the entry (costs a round trip).
            r = next(r for r in self.replicas if r.name == self.sync_replica)
            r.data[key] = value
            r.applied = len(self.log)
            latency += 3
        self.recent_writers[user] = self.now
        return latency

    def read(self, node, key):
        return node.data.get(key, "<missing>")

    def read_for(self, user, key, ryw_window_ms=1000):
        """Read-your-writes: recent writers read from the primary."""
        last = self.recent_writers.get(user)
        if last is not None and self.now - last < ryw_window_ms:
            return "primary", self.read(self.primary, key)
        r = self.replicas[1]  # pretend the LB picked the slow replica
        return r.name, self.read(r, key)

    def status(self):
        parts = [f"{n.name}@{n.applied}" for n in [self.primary] + self.replicas]
        return "log positions: " + ", ".join(parts)


def scenario_async():
    print("=== Asynchronous replication ===")
    c = Cluster()
    c.write("alice", "profile:alice", "name=Alice")
    c.tick(500)
    print(f"t={c.now}ms  initial write replicated everywhere. {c.status()}")

    c.write("alice", "profile:alice", "name=Alice Liddell")
    print(f"\nt={c.now}ms  alice updates her name on the primary")
    c.tick(50)
    print(f"t={c.now}ms  {c.status()}")
    for node in [c.primary] + c.replicas:
        print(f"    read from {node.name:9}: {c.read(node, 'profile:alice')}")
    print("    -> replica-2 is 250ms behind: a STALE read.")

    print("\n  Read-your-writes: route alice to the primary for 1s after she writes")
    src, val = c.read_for("alice", "profile:alice")
    print(f"    alice reads from {src}: {val}")
    src, val = c.read_for("bob", "profile:alice")
    print(f"    bob reads from {src}: {val} (others may briefly see old data)")

    c.tick(300)
    print(f"\nt={c.now}ms  lag caught up. {c.status()}")

    print("\n  Now three orders are written, then the primary crashes 30ms later.")
    for i in range(1, 4):
        c.write("bob", f"order:{i}", "paid")
        c.tick(10)
    c.tick(20)
    print(f"t={c.now}ms  {c.status()}")
    print("    PRIMARY CRASHES. Promote the most up-to-date replica.")
    best = max(c.replicas, key=lambda r: r.applied)
    lost = [e["key"] for e in c.log[best.applied:]]
    print(f"    promoted {best.name} at position {best.applied}; log has {len(c.log)} entries")
    print(f"    LOST acknowledged writes: {lost or 'none'}")
    print("    Those clients were told 'paid', but the new primary never saw the write.\n")


def scenario_semisync():
    print("=== Semi-synchronous (replica-1 must ack every write) ===")
    c = Cluster(sync_replica="replica-1")
    total = 0
    for i in range(1, 4):
        total += c.write("bob", f"order:{i}", "paid")
        c.tick(10)
    c.tick(20)
    print(f"t={c.now}ms  {c.status()}")
    print("    PRIMARY CRASHES. Promote replica-1 (it acked every write).")
    r1 = c.replicas[0]
    lost = [e["key"] for e in c.log[r1.applied:]]
    print(f"    LOST writes: {lost or 'none'}")
    print(f"    cost: average write latency {total / 3:.0f}ms instead of 2ms (one extra round trip)\n")


def main():
    scenario_async()
    scenario_semisync()
    print("AWS mapping: RDS Multi-AZ instance = synchronous standby for failover (not readable);")
    print("read replicas = asynchronous, for scaling reads; Aurora replicas share")
    print("storage and usually lag by milliseconds, and failover promotes one of them.")


if __name__ == "__main__":
    main()
