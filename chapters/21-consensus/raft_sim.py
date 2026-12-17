#!/usr/bin/env python3
"""A small Raft-style simulation: elections, log replication, majority commit,
a network partition, and a fencing token check.

This is a teaching model, not a production Raft. It skips snapshots,
membership changes and persistence, but keeps the rules that matter for
safety: one vote per term, the up-to-date log check, and commit on majority.

Time moves in 1 ms ticks. Messages take 5 ms. Election timeouts are random
between 150 and 300 ms, and the leader sends heartbeats every 50 ms.

Run: python3 raft_sim.py
"""
import random

HEARTBEAT_MS = 50
TIMEOUT_MS = (150, 300)
NET_DELAY_MS = 5


def majority(n):
    return n // 2 + 1


class Node:
    def __init__(self, nid, peers, sim):
        self.id, self.peers, self.sim = nid, peers, sim
        self.term = 0
        self.voted_for = None
        self.log = [(0, None)]  # (term, command); index 0 is a placeholder
        self.commit = 0
        self.state = "follower"
        self.up = True
        self.votes = set()
        self.next_index, self.match_index = {}, {}
        self.next_hb = 0
        self.reset_timer()

    # ---- helpers ----
    def reset_timer(self):
        self.deadline = self.sim.now + self.sim.rng.randint(*TIMEOUT_MS)

    def last(self):
        return len(self.log) - 1, self.log[-1][0]

    def need(self):
        return majority(len(self.peers) + 1)

    def send(self, dst, kind, **body):
        self.sim.send(self.id, dst, kind, dict(body, term=self.term, src=self.id))

    def step_down(self, term):
        if term > self.term:
            self.term, self.voted_for = term, None
        if self.state != "follower":
            self.sim.say(f"{self.id} sees term {term} and steps down to follower")
        self.state = "follower"
        self.reset_timer()

    # ---- timers ----
    def tick(self):
        if not self.up:
            return
        if self.state != "leader" and self.sim.now >= self.deadline:
            self.start_election()
        elif self.state == "leader" and self.sim.now >= self.next_hb:
            for p in self.peers:
                self.send_append(p)
            self.next_hb = self.sim.now + HEARTBEAT_MS

    def start_election(self):
        self.term += 1
        self.state, self.voted_for, self.votes = "candidate", self.id, {self.id}
        self.reset_timer()
        self.sim.say(f"{self.id} timed out, becomes candidate for term {self.term}")
        li, lt = self.last()
        for p in self.peers:
            self.send(p, "vote_req", last_index=li, last_term=lt)
        if len(self.votes) >= self.need():
            self.become_leader()

    def become_leader(self):
        self.state = "leader"
        self.next_index = {p: len(self.log) for p in self.peers}
        self.match_index = {p: 0 for p in self.peers}
        self.sim.leader_elected(self)
        for p in self.peers:
            self.send_append(p)
        self.next_hb = self.sim.now + HEARTBEAT_MS

    def send_append(self, p):
        prev = self.next_index[p] - 1
        self.send(p, "append", prev=prev, prev_term=self.log[prev][0],
                  entries=self.log[prev + 1:], leader_commit=self.commit)

    # ---- message handlers ----
    def receive(self, kind, m):
        if not self.up:
            return
        if m["term"] > self.term:
            self.step_down(m["term"])
        getattr(self, "on_" + kind)(m)

    def on_vote_req(self, m):
        li, lt = self.last()
        up_to_date = (m["last_term"], m["last_index"]) >= (lt, li)
        grant = (m["term"] == self.term and self.voted_for in (None, m["src"]) and up_to_date)
        if grant:
            self.voted_for = m["src"]
            self.reset_timer()
        self.send(m["src"], "vote_rep", granted=grant)

    def on_vote_rep(self, m):
        if self.state == "candidate" and m["term"] == self.term and m["granted"]:
            self.votes.add(m["src"])
            if len(self.votes) >= self.need():
                self.become_leader()

    def on_append(self, m):
        if m["term"] < self.term:
            self.send(m["src"], "append_rep", ok=False, match=0)
            return
        if self.state != "follower":
            self.step_down(m["term"])
        self.reset_timer()
        prev = m["prev"]
        if prev >= len(self.log) or self.log[prev][0] != m["prev_term"]:
            self.send(m["src"], "append_rep", ok=False, match=0)
            return
        for i, entry in enumerate(m["entries"]):
            idx = prev + 1 + i
            if idx < len(self.log) and self.log[idx][0] != entry[0]:
                dropped = self.log[idx:]
                del self.log[idx:]
                self.sim.say(f"{self.id} drops uncommitted {[c for _, c in dropped]} that conflict with the leader")
            if idx >= len(self.log):
                self.log.append(entry)
        last_new = prev + len(m["entries"])
        if m["leader_commit"] > self.commit:
            self.commit = min(m["leader_commit"], last_new)
        self.send(m["src"], "append_rep", ok=True, match=last_new)

    def on_append_rep(self, m):
        if self.state != "leader" or m["term"] != self.term:
            return
        p = m["src"]
        if m["ok"]:
            self.match_index[p] = max(self.match_index[p], m["match"])
            self.next_index[p] = self.match_index[p] + 1
            self.advance_commit()
        else:
            self.next_index[p] = max(1, self.next_index[p] - 1)
            self.send_append(p)

    def advance_commit(self):
        for n in range(len(self.log) - 1, self.commit, -1):
            # Raft only counts replicas for entries from the leader's own term.
            if self.log[n][0] != self.term:
                continue
            have = 1 + sum(1 for p in self.peers if self.match_index[p] >= n)
            if have >= self.need():
                newly = [self.log[i][1] for i in range(self.commit + 1, n + 1)]
                self.commit = n
                self.sim.say(f"{self.id} commits {newly}: stored on {have} of {len(self.peers) + 1} nodes")
                return

    def client_write(self, cmd):
        self.log.append((self.term, cmd))
        self.sim.say(f"client writes {cmd!r} to {self.id} (term {self.term}), appended at index {len(self.log) - 1}")


class Sim:
    def __init__(self, n, seed):
        self.rng = random.Random(seed)
        self.now = 0
        names = [chr(ord("A") + i) for i in range(n)]
        self.nodes = {}
        for nid in names:
            self.nodes[nid] = Node(nid, [p for p in names if p != nid], self)
        self.inflight = []
        self.groups = None  # list of sets when partitioned
        self.leaders_by_term = {}

    def say(self, text):
        print(f"  t={self.now:5d} ms  {text}")

    def connected(self, a, b):
        if self.groups is None:
            return True
        return any(a in g and b in g for g in self.groups)

    def send(self, src, dst, kind, body):
        self.inflight.append((self.now + NET_DELAY_MS, src, dst, kind, body))

    def leader_elected(self, node):
        other = self.leaders_by_term.get(node.term)
        assert other in (None, node.id), "two leaders in one term: Raft safety broken"
        self.leaders_by_term[node.term] = node.id
        self.say(f"{node.id} wins {len(node.votes)} of {len(node.peers) + 1} votes: LEADER for term {node.term}")

    def run(self, ms):
        end = self.now + ms
        while self.now < end:
            self.now += 1
            due = [m for m in self.inflight if m[0] <= self.now]
            self.inflight = [m for m in self.inflight if m[0] > self.now]
            for _, src, dst, kind, body in due:
                if self.nodes[src].up and self.nodes[dst].up and self.connected(src, dst):
                    self.nodes[dst].receive(kind, body)
            for node in self.nodes.values():
                node.tick()

    def leader(self, among=None):
        best = None
        for n in self.nodes.values():
            if n.up and n.state == "leader" and (among is None or n.id in among):
                if best is None or n.term > best.term:
                    best = n
        return best

    def show_logs(self):
        for n in self.nodes.values():
            cmds = [c for _, c in n.log[1:]]
            status = "down" if not n.up else f"{n.state}, term {n.term}"
            print(f"    {n.id}: log={cmds} committed={n.commit}  ({status})")

    def check_committed_agree(self):
        """Every pair of nodes must agree on every entry both have committed."""
        nodes = list(self.nodes.values())
        for a in nodes:
            for b in nodes:
                upto = min(a.commit, b.commit)
                assert a.log[1:upto + 1] == b.log[1:upto + 1], "committed logs differ"


def quorum_table():
    print("Quorum math: a cluster of N needs a majority, floor(N/2) + 1")
    print("   N  majority  failures survived")
    for n in range(1, 8):
        print(f"  {n:2d}  {majority(n):8d}  {n - majority(n):17d}")
    print("  Even sizes add a machine but no extra failure tolerance.\n")


def scenario_three_nodes():
    print("1) Three nodes: first election, then writes commit on a majority")
    sim = Sim(3, seed=7)
    sim.run(400)
    leader = sim.leader()
    for cmd in ["x=1", "x=2"]:
        leader.client_write(cmd)
        sim.run(60)
    print("\n2) The leader crashes. A follower times out first and takes over")
    leader.up = False
    sim.say(f"{leader.id} crashes")
    sim.run(500)
    new = sim.leader()
    new.client_write("x=3")
    sim.run(60)
    sim.say("x=3 still commits: 2 of 3 is a majority")
    sim.show_logs()
    sim.check_committed_agree()
    print()


def scenario_partition():
    print("3) Five nodes split 2 | 3. Only the majority side can make progress")
    sim = Sim(5, seed=3)
    sim.run(400)
    old = sim.leader()
    others = [n for n in sim.nodes if n != old.id]
    minority = {old.id, others[0]}
    majority_side = set(others[1:])
    sim.groups = [minority, majority_side]
    sim.say(f"network splits: {sorted(minority)} | {sorted(majority_side)}")
    old.client_write("y=old")
    sim.run(600)
    sim.say(f"{old.id} still thinks it leads, but 'y=old' has only 2 of 5 copies, so it never commits")
    new = sim.leader(among=majority_side)
    new.client_write("y=new")
    sim.run(100)
    sim.show_logs()
    print("\n   The network heals. The old leader sees a higher term and steps down,")
    print("   and its uncommitted entry is replaced by the majority's log.")
    sim.groups = None
    sim.run(300)
    sim.show_logs()
    sim.check_committed_agree()
    assert all("y=old" not in [c for _, c in n.log] for n in sim.nodes.values())
    print()


class LeaseStore:
    """Like a Kubernetes Lease or an etcd lease: one holder, an expiry, and a
    counter that goes up on every change of holder (the fencing token)."""

    def __init__(self, duration):
        self.duration, self.holder, self.expires, self.token = duration, None, 0, 0

    def try_acquire(self, who, now):
        if self.holder in (None, who) or now >= self.expires:
            if self.holder != who:
                self.token += 1
            self.holder, self.expires = who, now + self.duration
            return self.token
        return None


class Storage:
    def __init__(self):
        self.max_token, self.value = 0, None

    def write(self, value, token):
        if token < self.max_token:
            return f"REFUSED (token {token} < {self.max_token})"
        self.max_token, self.value = token, value
        return f"ok (token {token})"


def scenario_fencing():
    print("4) A lease plus a fencing token stops a paused leader from doing damage")
    lease, store = LeaseStore(duration=15), Storage()
    t1 = lease.try_acquire("controller-a", now=0)
    print(f"  t=0 s   controller-a takes the lease, token {t1}")
    print(f"  t=1 s   controller-a writes: {store.write('a1', t1)}")
    print("  t=2 s   controller-a freezes in a 30 s garbage collection pause")
    print(f"  t=10 s  controller-b tries: {'got it' if lease.try_acquire('controller-b', 10) else 'lease still held'}")
    t2 = lease.try_acquire("controller-b", now=17)
    print(f"  t=17 s  lease expired, controller-b takes it, token {t2}")
    print(f"  t=18 s  controller-b writes: {store.write('b1', t2)}")
    print(f"  t=32 s  controller-a wakes, still believes it leads, writes: {store.write('a2', t1)}")
    assert store.value == "b1"
    print("  Without the token check, a2 would have overwritten b1.\n")


if __name__ == "__main__":
    quorum_table()
    scenario_three_nodes()
    scenario_partition()
    scenario_fencing()
    print("All safety checks passed: one leader per term, committed logs agree.")
