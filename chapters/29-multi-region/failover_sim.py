#!/usr/bin/env python3
"""Region failover, step by step.

Part 1: async replication lag turns into lost writes when a region dies.
Part 2: DNS failover with health checks; how long clients keep going to the
        dead region.
Part 3: active-active conflicts: last-writer-wins vs a home region per user
        vs a CRDT counter.

All timings are example inputs, not measurements of any provider.

Run: python3 failover_sim.py
"""
import random


# ---------------------------------------------------------------- part 1
def part1(rng, rate=500, run_for=60.0, mean_lag=2.0):
    print("Part 1: async replication, then Region A fails")
    # Each write commits in Region A, then reaches Region B after a lag that wobbles.
    writes = []
    t, n = 0.0, 0
    while t < run_for:
        t += rng.expovariate(rate)
        n += 1
        lag = max(0.05, rng.gauss(mean_lag, mean_lag * 0.3))
        writes.append((n, t, t + lag))
    fail_at = run_for
    replicated = [w for w in writes if w[2] <= fail_at]
    lost = [w for w in writes if w[2] > fail_at]
    print(f"  {len(writes):,} writes acknowledged in Region A over {run_for:.0f} s at about {rate} a second")
    print(f"  Region A dies at t={fail_at:.0f} s with replication lag around {mean_lag} s")
    print(f"  Region B has {len(replicated):,}; {len(lost):,} acknowledged writes never arrived")
    print(f"  formula: write rate x lag = {rate} x {mean_lag} = {rate * mean_lag:,.0f}  (simulated: {len(lost):,})")
    first_lost = min(w[1] for w in lost)
    print(f"  the oldest lost write was acknowledged {fail_at - first_lost:.1f} s before the failure")
    rtt_ms = 70
    print(f"  Synchronous replication would lose none, but every write waits one cross-region")
    print(f"  round trip (for example {rtt_ms} ms), which is why it is rare across regions.\n")
    return len(lost)


# ---------------------------------------------------------------- part 2
def part2(rng, interval=10, threshold=3, ttl=60, clients=10_000):
    print("Part 2: DNS failover with health checks")
    detect = interval * threshold
    print(f"  health check every {interval} s, {threshold} failures in a row to mark unhealthy -> about {detect} s to detect")
    # Each client last resolved the name at a random moment, so its cached answer
    # runs out at a random point within one TTL after detection.
    expiry = sorted(detect + rng.uniform(0, ttl) for _ in range(clients))
    for t in [0, detect, detect + ttl // 4, detect + ttl // 2, detect + ttl]:
        still = sum(1 for e in expiry if e > t) if t >= detect else clients
        print(f"  t={t:4d} s after failure: {still / clients:6.1%} of clients still sent to the dead region")
    print(f"  worst case for well-behaved clients ~ detect + TTL = {detect + ttl} s,")
    print("  plus whatever extra some clients and resolvers cache. A global load balancer")
    print("  with anycast IPs avoids the DNS cache delay.\n")


# ---------------------------------------------------------------- part 3
def lww_merge(a, b):
    """Last-writer-wins: keep the value with the later timestamp."""
    return a if a[1] >= b[1] else b


class GCounter:
    """A grow-only counter CRDT: one slot per region, merge takes the max per slot."""

    def __init__(self):
        self.slots = {}

    def incr(self, region, n=1):
        self.slots[region] = self.slots.get(region, 0) + n

    def merge(self, other):
        out = GCounter()
        for k in set(self.slots) | set(other.slots):
            out.slots[k] = max(self.slots.get(k, 0), other.slots.get(k, 0))
        return out

    def value(self):
        return sum(self.slots.values())


def part3():
    print("Part 3: both regions accept writes while the link between them is down")
    # Profile edits: same record changed in both regions.
    us = ("address: 1 Elm St", 1000.000)            # edited in us-east at t=1000.000
    eu = ("phone: +44 20 7946 0000", 1000.250)       # edited in eu-west 250 ms later
    kept = lww_merge(us, eu)
    print(f"  last-writer-wins on the whole profile record keeps {kept[0]!r}; the other edit is silently lost")
    skew = 0.5  # eu-west's clock runs 500 ms behind
    eu_skewed = (eu[0], eu[1] - skew)
    kept2 = lww_merge(us, eu_skewed)
    print(f"  with a 500 ms clock skew it keeps {kept2[0]!r} instead: the result depends on clocks")

    # Like counter: incremented in both regions.
    a_val, b_val = 120 + 30, 120 + 45  # both started from 120
    print(f"  like counter as a plain number: us-east says {a_val}, eu-west says {b_val};"
          f" LWW keeps one, true total is {120 + 30 + 45}")
    a, b = GCounter(), GCounter()
    a.incr("base", 120)
    b.incr("base", 120)
    a.incr("us-east", 30)
    b.incr("eu-west", 45)
    merged = a.merge(b)
    print(f"  as a G-counter CRDT the merge gives {merged.value()} in either order: "
          f"{a.merge(b).value() == b.merge(a).value()}")
    assert merged.value() == 195

    # Home region: each user has one region that owns their writes.
    home = {"alice": "us-east", "bjorn": "eu-west"}
    print(f"  home region per user: alice's writes always go to {home['alice']}, bjorn's to {home['bjorn']},")
    print("  so each record has exactly one writer. The cost: a traveller's writes cross an ocean,")
    print("  and if their home region is down their writes wait or fail over with the usual lag risk.\n")


if __name__ == "__main__":
    rng = random.Random(11)
    part1(rng)
    part2(rng)
    part3()
    print("Done. Run a real failover drill before you trust any of these numbers.")
