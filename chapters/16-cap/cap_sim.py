#!/usr/bin/env python3
"""CAP in practice: two replicas, a network partition, CP vs AP.

- CP mode: a write needs both replicas (a majority of 2). During the
  partition, writes are refused: consistent but unavailable.
- AP mode: each replica accepts writes on its own. During the partition both
  sides keep answering, and they diverge. When the network heals they
  reconcile with last-writer-wins (LWW), which silently drops a write.
- Vector clocks: detect that the two writes were concurrent instead of
  guessing, so the application can merge them.

Run: python3 cap_sim.py
"""


class Replica:
    def __init__(self, name):
        self.name = name
        self.data = {}  # key -> (value, timestamp, vector clock)


class Cluster:
    def __init__(self, mode):
        self.mode = mode
        self.a, self.b = Replica("A"), Replica("B")
        self.partitioned = False
        self.clock = 0

    def other(self, r):
        return self.b if r is self.a else self.a

    def write(self, via, key, value):
        self.clock += 1
        old_vc = via.data.get(key, (None, 0, {}))[2]
        vc = dict(old_vc)
        vc[via.name] = vc.get(via.name, 0) + 1
        record = (value, self.clock, vc)
        if self.mode == "CP":
            if self.partitioned:
                return "ERROR 503: can't reach a majority, write refused"
            via.data[key] = record
            self.other(via).data[key] = record
            return "OK (both replicas)"
        via.data[key] = record
        if not self.partitioned:
            self.other(via).data[key] = record
            return "OK (both replicas)"
        return f"OK (only replica {via.name}; the other can't be reached)"

    def read(self, via, key):
        if self.mode == "CP" and self.partitioned:
            return "ERROR 503: may be stale, refusing to answer"
        v = via.data.get(key)
        return v[0] if v else "<missing>"

    def heal(self, key):
        self.partitioned = False
        va, vb = self.a.data.get(key), self.b.data.get(key)
        if va == vb:
            return
        relation = compare(va[2], vb[2])
        print(f"    vector clocks: A={va[2]}  B={vb[2]}  -> {relation}")
        winner = va if va[1] >= vb[1] else vb
        loser = vb if winner is va else va
        print(f"    last-writer-wins keeps {winner[0]!r} (t={winner[1]}) and DROPS {loser[0]!r} (t={loser[1]})")
        if relation == "concurrent":
            merged = sorted(set(va[0].split(",")) | set(vb[0].split(",")))
            print(f"    an application merge (e.g. union for a cart) would keep: {','.join(merged)!r}")
        self.a.data[key] = self.b.data[key] = winner


def compare(x, y):
    keys = set(x) | set(y)
    x_le_y = all(x.get(k, 0) <= y.get(k, 0) for k in keys)
    y_le_x = all(y.get(k, 0) <= x.get(k, 0) for k in keys)
    if x_le_y and y_le_x:
        return "equal"
    if x_le_y:
        return "A happened before B (B wins safely)"
    if y_le_x:
        return "B happened before A (A wins safely)"
    return "concurrent"


def run(mode):
    print(f"=== {mode} mode ===")
    c = Cluster(mode)
    print("  write cart=book via A:", c.write(c.a, "cart", "book"))
    print("  read via B:", c.read(c.b, "cart"))
    print("  --- network partition between A and B ---")
    c.partitioned = True
    print("  write cart=book,pen via A:", c.write(c.a, "cart", "book,pen"))
    print("  write cart=book,mug via B:", c.write(c.b, "cart", "book,mug"))
    print("  read via A:", c.read(c.a, "cart"))
    print("  read via B:", c.read(c.b, "cart"))
    print("  --- partition heals ---")
    c.heal("cart")
    print("  read via A:", c.read(c.a, "cart"), "| read via B:", c.read(c.b, "cart"))
    print()


def main():
    print("Two replicas of a shopping cart. During a partition each side can")
    print("either refuse (C) or answer with what it has (A). It can't do both.\n")
    run("CP")
    run("AP")
    print("Takeaways:")
    print("- CP (etcd, ZooKeeper, Spanner, a single-primary SQL database) stays correct")
    print("  but the minority side stops serving during a partition. With only 2")
    print("  replicas neither side is a majority, so everything stops; with 3, the")
    print("  side holding 2 keeps working. That's why consensus clusters use 3 or 5.")
    print("- AP (Cassandra at low consistency levels, DynamoDB eventually consistent reads,")
    print("  DNS) keeps serving but replicas diverge and must be reconciled.")
    print("- LWW is simple but loses data. Vector clocks (or CRDTs) detect concurrent")
    print("  writes so they can be merged. Dynamo's original design returned both")
    print("  versions to the client to merge: added items were never lost (though")
    print("  deleted ones could reappear).")
    print("- PACELC: Else (no partition) you still trade Latency against Consistency.")


if __name__ == "__main__":
    main()
