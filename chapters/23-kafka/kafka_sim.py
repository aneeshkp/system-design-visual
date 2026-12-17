#!/usr/bin/env python3
"""Kafka's core ideas in plain Python: partitions, keys, offsets, consumer
groups, rebalancing, at-least-once delivery, lag, replay, acks=all with
min.insync.replicas, and the idempotent producer.

Nothing here talks to a real Kafka. The partitioner uses crc32 as a stand-in;
Kafka's default partitioner hashes the key with murmur2. The idea is the same:
same key, same partition.

Run: python3 kafka_sim.py
"""
import zlib


class NotEnoughReplicas(Exception):
    pass


class Partition:
    def __init__(self, pid, replicas=3):
        self.pid = pid
        self.log = []                         # list of (offset, key, value)
        self.isr = set(range(replicas))       # in-sync replica ids; 0 is the leader
        self.seen_seq = {}                    # producer id -> last sequence number

    def append(self, key, value, acks="all", min_isr=2, producer=None, seq=None):
        if acks == "all" and len(self.isr) < min_isr:
            raise NotEnoughReplicas(f"partition {self.pid}: ISR {len(self.isr)} < min.insync.replicas {min_isr}")
        if producer is not None:
            last = self.seen_seq.get(producer, -1)
            if seq <= last:
                return None                   # duplicate retry: drop it, ack again
            self.seen_seq[producer] = seq
        off = len(self.log)
        self.log.append((off, key, value))
        return off


class Topic:
    def __init__(self, name, partitions, replicas=3):
        self.name = name
        self.parts = [Partition(i, replicas) for i in range(partitions)]

    def partition_for(self, key):
        return zlib.crc32(key.encode()) % len(self.parts)

    def end_offsets(self):
        return [len(p.log) for p in self.parts]


class Group:
    """A consumer group: committed offsets per partition and an assignment."""

    def __init__(self, name, topic, start="latest"):
        self.name, self.topic = name, topic
        self.committed = {p.pid: (0 if start == "earliest" else len(p.log)) for p in topic.parts}
        self.members = []
        self.assignment = {}

    def rebalance(self, members):
        self.members = list(members)
        self.assignment = {m: [] for m in self.members}
        for p in self.topic.parts:            # round-robin, like the RoundRobin assignor
            if self.members:
                self.assignment[self.members[p.pid % len(self.members)]].append(p.pid)
        return self.assignment

    def lag(self):
        return sum(e - self.committed[i] for i, e in enumerate(self.topic.end_offsets()))


def section(t):
    print(f"\n{t}\n" + "-" * len(t))


def demo_keys_and_order():
    section("1) Keys pick partitions; order holds only within a partition")
    t = Topic("orders", 3)
    events = [("user7", "created"), ("user1", "created"), ("user7", "paid"),
              ("user3", "created"), ("user7", "shipped"), ("user1", "paid")]
    for k, v in events:
        p = t.partition_for(k)
        off = t.parts[p].append(k, v)
        print(f"  {k}:{v:8s} -> partition {p}, offset {off}")
    p7 = t.partition_for("user7")
    print(f"  Partition {p7} holds user7's events in order: "
          f"{[v for _, k, v in t.parts[p7].log if k == 'user7']}")
    print("  With no key, events spread over partitions and user7's three events could be")
    print("  read in any order by different consumers.")


def demo_groups_and_rebalance():
    section("2) Consumer group, crash before commit, rebalance, duplicate")
    t = Topic("payments", 4)
    for i in range(12):
        t.parts[i % 4].append(f"k{i}", f"pay-{i}")
    g = Group("billing", t, start="earliest")
    print(f"  Assignment with 2 consumers: {g.rebalance(['c1', 'c2'])}")
    processed = []
    # c1 handles partition 0: processes offsets 0 and 1, commits after offset 0 only.
    for off, k, v in t.parts[0].log[:2]:
        processed.append(v)
        if off == 0:
            g.committed[0] = 1               # commit = next offset to read
    print("  c1 processed pay-0 and pay-4 but committed only offset 1 (pay-0 done), then crashed")
    print(f"  Assignment after rebalance: {g.rebalance(['c2'])}")
    start = g.committed[0]
    redelivered = [v for off, _, v in t.parts[0].log[start:]]
    print(f"  c2 resumes partition 0 at offset {start}: {redelivered}")
    processed += redelivered
    dupes = sorted({v for v in processed if processed.count(v) > 1})
    print(f"  Processed twice: {dupes}. That is at-least-once delivery.")
    done, charged = set(), 0
    for v in processed:                       # idempotent consumer: remember event ids
        if v in done:
            continue
        done.add(v)
        charged += 1
    print(f"  An idempotent consumer that records event ids charges {charged} times for {len(t.parts[0].log)} events.")
    print(f"  Assignment with 6 consumers: {g.rebalance(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'])}")
    print("  Four partitions, six consumers: two sit idle.")


def demo_lag():
    section("3) Consumer lag as the scaling signal")
    print("  8 partitions, 1,500 events/s spread evenly, one consumer handles 300 events/s")
    t = Topic("clicks", 8)
    per_consumer, produce = 300, 1500
    for consumers in (2, 4, 6, 8, 12):
        for p in t.parts:
            p.log = []
        g = Group("analytics", t, start="earliest")
        assign = g.rebalance([f"c{i}" for i in range(consumers)])
        busy = sum(1 for parts in assign.values() if parts)
        for _ in range(60):                   # one minute, one tick per second
            for i in range(produce):
                t.parts[i % 8].append(None, i)
            for parts in assign.values():     # each consumer splits its time over its partitions
                for pid in parts:
                    backlog = len(t.parts[pid].log) - g.committed[pid]
                    g.committed[pid] += min(per_consumer // len(parts), backlog)
        worst = max(len(parts) for parts in assign.values())
        print(f"  {consumers:2d} consumers ({busy} busy, at most {worst} partition{'s' if worst > 1 else ''} each): "
              f"lag after 60 s = {g.lag():6,d}")
    print("  Six consumers have enough total capacity (1,800/s), but two of them own two")
    print("  partitions, 375 events/s for 300/s of capacity, and fall behind.")
    print("  Lag is per partition, so watch the worst partition, not only the total.")
    print("  Past 8 consumers nothing changes: 8 partitions cap a group at 8 busy consumers.")


def demo_replay():
    section("4) Retention and replay")
    t = Topic("orders", 2)
    for i in range(6):
        t.parts[i % 2].append(f"o{i}", f"order-{i}")
    billing = Group("billing", t, start="earliest")
    billing.committed = {0: 3, 1: 3}         # billing has read everything
    print(f"  billing lag: {billing.lag()} (it has read all 6 events)")
    audit = Group("audit", t, start="earliest")
    print(f"  A new 'audit' group starts at the earliest offset, lag {audit.lag()}: it replays all 6.")
    print("  Reading does not delete events. They stay until retention removes them")
    print("  (log.retention.hours = 168, seven days, by default), or forever with compaction")
    print("  keeping the latest value per key.")


def demo_durability():
    section("5) acks=all, min.insync.replicas and the idempotent producer")
    p = Partition(0, replicas=3)
    print(f"  Replication factor 3, ISR = {sorted(p.isr)}, min.insync.replicas = 2")
    print(f"  write -> offset {p.append('k', 'a')}")
    p.isr.discard(2)
    print(f"  Broker 2 falls behind, ISR = {sorted(p.isr)}: write -> offset {p.append('k', 'b')}")
    p.isr.discard(1)
    try:
        p.append("k", "c")
    except NotEnoughReplicas as e:
        print(f"  Broker 1 down too, ISR = {sorted(p.isr)}: write refused ({e})")
    print("  Kafka refuses rather than accept a write that one more failure could lose.")
    p.isr = {0, 1, 2}
    print("\n  Idempotent producer: the ack for sequence 7 is lost and the client retries.")
    first = p.append("k", "pay-7", producer="prod-1", seq=7)
    retry = p.append("k", "pay-7", producer="prod-1", seq=7)
    print(f"  first send -> offset {first}; retry -> {'dropped as a duplicate' if retry is None else retry}")
    print("  The broker tracks the producer id and sequence number per partition.")
    print("  That stops duplicates from producer retries only. A consumer that crashes")
    print("  before committing will still see events again, so consumers stay idempotent.")


def demo_sizing():
    section("6) Sizing partitions and storage")
    target, per_part, per_cons = 200, 20, 10  # MB/s
    parts = max(-(-target // per_part), -(-target // per_cons))
    print(f"  partitions >= max({target}/{per_part}, {target}/{per_cons}) = {parts}")
    rate, days, rf = 50, 7, 3
    tb = rate * 86400 * days * rf / 1e6
    print(f"  storage = {rate} MB/s x {days} days x RF {rf} = {tb:,.1f} TB across the brokers")


if __name__ == "__main__":
    demo_keys_and_order()
    demo_groups_and_rebalance()
    demo_lag()
    demo_replay()
    demo_durability()
    demo_sizing()
