#!/usr/bin/env python3
"""Fan-out across gateway servers, and reconnect storms with and without jitter.

Part 1: users connect to random gateways (no sticky sessions). Each gateway
subscribes to the rooms its users are in, the way gateways subscribe to
Redis pub/sub channels. A message published once reaches every member.

Part 2: a gateway is drained for a deploy and its users reconnect. Retrying
on a fixed delay makes everyone arrive at once; exponential backoff with
full jitter spreads them out.

Part 3: sizing with the chapter's formulas.

Run: python3 fanout_sim.py
"""
import math
import random
from collections import defaultdict


class PubSub:
    """Stands in for Redis pub/sub: channel -> set of subscribed gateways."""

    def __init__(self):
        self.subs = defaultdict(set)
        self.deliveries = 0

    def subscribe(self, channel, gateway):
        self.subs[channel].add(gateway)

    def unsubscribe(self, channel, gateway):
        self.subs[channel].discard(gateway)

    def publish(self, channel, msg):
        for gw in self.subs[channel]:
            self.deliveries += 1
            gw.deliver(channel, msg)


class Gateway:
    def __init__(self, name, bus):
        self.name, self.bus = name, bus
        self.members = defaultdict(set)  # room -> users connected here
        self.pushed = 0

    def connect(self, user, room):
        if not self.members[room]:
            self.bus.subscribe(room, self)
        self.members[room].add(user)

    def disconnect(self, user, room):
        self.members[room].discard(user)
        if not self.members[room]:
            self.bus.unsubscribe(room, self)

    def deliver(self, room, msg):
        self.pushed += len(self.members[room])

    def connections(self):
        return sum(len(v) for v in self.members.values())


def part1(rng):
    print("Part 1: one publish reaches every member, whichever gateway they landed on")
    bus = PubSub()
    gws = [Gateway(f"gw-{i}", bus) for i in range(1, 11)]
    sizes = [3, 50] + [rng.choice([2, 3, 5, 8, 50]) for _ in range(198)]
    rooms = {f"room:{r}": [f"u{r}-{k}" for k in range(n)] for r, n in enumerate(sizes)}
    where = {}
    for room, users in rooms.items():
        for u in users:
            gw = rng.choice(gws)  # the load balancer picks any gateway
            gw.connect(u, room)
            where[u] = (gw, room)
    for gw in gws[:3]:
        print(f"  {gw.name}: {gw.connections():4d} connections, subscribed to {sum(1 for r in gw.members if gw.members[r])} of {len(rooms)} rooms")
    print(f"  ... {len(gws)} gateways in all")
    for room in ["room:0", "room:1"]:
        bus.deliveries = 0
        for g in gws:
            g.pushed = 0
        bus.publish(room, "hello")
        total = sum(g.pushed for g in gws)
        print(f"  publish to {room} ({len(rooms[room])} members) -> {bus.deliveries} of {len(gws)} gateways -> {total} pushes to users")
        assert total == len(rooms[room])
    print("  A gateway with nobody in a room is not subscribed and never hears about it,")
    print("  so a small room costs a few deliveries, not one per gateway.\n")
    return gws, where


def reconnect_storm(users, strategy, rng, accept_per_tick=200, tick=0.1, max_time=60.0):
    """Simulate reconnects after a drain. A gateway accepts accept_per_tick new
    handshakes per tick; the rest fail and retry. Returns (peak attempts per
    tick, seconds until everyone is back, total attempts)."""
    pending = {u: (0, 0.0) for u in users}  # user -> (attempt, next_try_at)
    for u in users:
        if strategy == "fixed":
            pending[u] = (0, 1.0)
        else:
            pending[u] = (0, rng.uniform(0, 1.0))
    t, peak, attempts = 0.0, 0, 0
    while pending and t < max_time:
        t = round(t + tick, 6)
        due = [u for u, (_, at) in pending.items() if at <= t]
        rng.shuffle(due)
        peak = max(peak, len(due))
        attempts += len(due)
        for i, u in enumerate(due):
            n, _ = pending[u]
            if i < accept_per_tick:
                del pending[u]
                continue
            if strategy == "fixed":
                pending[u] = (n + 1, t + 1.0)
            else:
                # Exponential backoff with full jitter, capped at 30 s.
                cap = min(30.0, 1.0 * 2 ** (n + 1))
                pending[u] = (n + 1, t + rng.uniform(0, cap))
    return peak, t, attempts


def part2(rng):
    print("Part 2: draining a gateway with 5,000 users; new gateways accept 200 handshakes per 100 ms")
    users = [f"user{i}" for i in range(5000)]
    for strategy, label in [("fixed", "retry every 1 s, no jitter"), ("jitter", "exponential backoff + full jitter")]:
        peak, secs, attempts = reconnect_storm(users, strategy, random.Random(rng.random()))
        print(f"  {label:34s} peak {peak:5d} attempts in one 100 ms tick, "
              f"{attempts:6d} attempts total, all back after {secs:4.1f} s")
    print("  Without jitter every client hits the servers in the same instant, most fail,")
    print("  and they all come back together again. Jitter turns the wave into a trickle.\n")


def part3():
    print("Part 3: sizing")
    online, per_server, kb, ping = 1_000_000, 50_000, 20, 30
    servers = math.ceil(online / per_server)
    print(f"  {online:,} connections / {per_server:,} per server = {servers} servers (add spares for deploys and failures)")
    print(f"  memory per full server ~ {per_server:,} x {kb} KB = {per_server * kb / 1e6:.1f} GB before buffers")
    print(f"  heartbeats ~ {online:,} / {ping} s = {online / ping:,.0f} pings a second")
    print(f"  fan-out: 1,000 messages a second into rooms of 50 = {1000 * 50:,} pushes a second")
    print("  The per-server and per-connection numbers here are examples; measure your own with a load test.\n")


if __name__ == "__main__":
    rng = random.Random(42)
    part1(rng)
    part2(rng)
    part3()
    print("Done.")
