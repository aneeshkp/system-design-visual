#!/usr/bin/env python3
"""A small in-process chat system, standard library only.

Shows the moving parts of the design:
  - two WebSocket gateways, each holding some users' connections
  - a presence registry fed by heartbeats (user -> gateway, with a timeout)
  - a message service that gives each conversation its own sequence numbers
  - fan-out to recipients on other gateways through in-process pub/sub
  - an offline path: store, send a push notification, sync on reconnect
  - at-least-once delivery with client-side dedupe by message id
  - read receipts

    python3 chat_sim.py               # self-test, a walkthrough and the numbers
    python3 chat_sim.py --dau 50 --online 20 --msgs 40
"""
import argparse
import itertools
from collections import defaultdict


class PubSub:
    """Stands in for Redis pub/sub or a message bus between gateways."""

    def __init__(self):
        self.subs = defaultdict(list)

    def subscribe(self, channel, fn):
        self.subs[channel].append(fn)

    def publish(self, channel, msg):
        for fn in list(self.subs[channel]):
            fn(msg)


class Presence:
    """user -> (gateway, last heartbeat). Offline when the heartbeat is too old."""

    def __init__(self, timeout=30):
        self.timeout = timeout
        self.seen = {}

    def heartbeat(self, user, gateway, now):
        self.seen[user] = (gateway, now)

    def where(self, user, now):
        g = self.seen.get(user)
        if g and now - g[1] <= self.timeout:
            return g[0]
        return None

    def drop(self, user):
        self.seen.pop(user, None)


class Client:
    def __init__(self, user):
        self.user = user
        self.seen_ids = set()           # for dedupe
        self.last_seq = defaultdict(int)  # conv -> highest seq shown
        self.shown = []
        self.duplicates = 0

    def receive(self, msg):
        if msg["id"] in self.seen_ids:
            self.duplicates += 1        # at-least-once: drop the repeat
            return
        self.seen_ids.add(msg["id"])
        self.last_seq[msg["conv"]] = max(self.last_seq[msg["conv"]], msg["seq"])
        self.shown.append((msg["conv"], msg["seq"], msg["from"], msg["text"]))


class Gateway:
    """Holds WebSocket connections. Subscribes to a channel per connected user."""

    def __init__(self, name, bus, presence):
        self.name, self.bus, self.presence = name, bus, presence
        self.sockets = {}
        self.subscribed = set()
        self.delivered = 0

    def connect(self, client, now):
        self.sockets[client.user] = client
        self.presence.heartbeat(client.user, self.name, now)
        if client.user not in self.subscribed:
            self.subscribed.add(client.user)
            self.bus.subscribe(f"user:{client.user}", self._make_handler(client.user))

    def _make_handler(self, user):
        def handler(msg):
            c = self.sockets.get(user)
            if c:
                self.delivered += 1
                c.receive(msg)
        return handler

    def disconnect(self, user):
        self.sockets.pop(user, None)


class MessageService:
    def __init__(self, bus, presence):
        self.bus, self.presence = bus, presence
        self.members = {}                       # conv -> list of users
        self.next_seq = defaultdict(int)        # conv -> last seq given out
        self.log = defaultdict(list)            # conv -> stored messages (the "database")
        self.by_client_id = {}                  # (conv, client msg id) -> stored message
        self.pushes = []                        # push notifications sent
        self.read_upto = defaultdict(dict)      # conv -> user -> seq
        self.ids = itertools.count(1)

    def create_conv(self, conv, users):
        self.members[conv] = list(users)

    def send(self, conv, sender, text, client_msg_id, now):
        # A client retry carries the same client_msg_id: store it once.
        key = (conv, client_msg_id)
        if key in self.by_client_id:
            msg = self.by_client_id[key]
        else:
            self.next_seq[conv] += 1
            msg = {"id": f"m{next(self.ids)}", "conv": conv, "seq": self.next_seq[conv],
                   "from": sender, "text": text}
            self.log[conv].append(msg)          # write before acking the sender
            self.by_client_id[key] = msg
        self.fan_out(msg, now)
        return msg["seq"]

    def fan_out(self, msg, now):
        for u in self.members[msg["conv"]]:
            if u == msg["from"]:
                continue
            if self.presence.where(u, now):
                self.bus.publish(f"user:{u}", msg)
            else:
                self.pushes.append((u, msg["conv"], msg["seq"]))

    def sync(self, conv, after_seq):
        return [m for m in self.log[conv] if m["seq"] > after_seq]

    def mark_read(self, conv, user, seq, now):
        self.read_upto[conv][user] = seq
        receipt = {"id": f"r-{conv}-{user}-{seq}", "conv": conv, "seq": seq,
                   "from": user, "text": f"[read up to {seq}]"}
        for u in self.members[conv]:
            if u != user and self.presence.where(u, now):
                self.bus.publish(f"user:{u}", receipt)


def numbers(dau_m, online_pct, msgs_per_user, peak, conns_per_gw, bytes_per_msg, heartbeat_s, recipients):
    dau = dau_m * 1e6
    concurrent = dau * online_pct / 100
    gateways = -(-concurrent // conns_per_gw)
    msgs_day = dau * msgs_per_user
    avg = msgs_day / 86_400
    return {
        "concurrent": concurrent,
        "gateways": gateways,
        "msgs_per_s": avg,
        "peak_msgs_per_s": avg * peak,
        "deliveries_per_s": avg * peak * recipients,
        "heartbeats_per_s": concurrent / heartbeat_s,
        "gb_per_day": msgs_day * bytes_per_msg / 1e9,
    }


def self_test():
    bus, presence = PubSub(), Presence(timeout=30)
    svc = MessageService(bus, presence)
    gw1, gw2 = Gateway("gw1", bus, presence), Gateway("gw2", bus, presence)
    alice, bob, cara = Client("alice"), Client("bob"), Client("cara")
    t = 0
    gw1.connect(alice, t)
    gw2.connect(bob, t)
    gw2.connect(cara, t)
    svc.create_conv("c1", ["alice", "bob"])
    svc.create_conv("g1", ["alice", "bob", "cara"])

    # 1:1 message crosses gateways through pub/sub.
    assert svc.send("c1", "alice", "hi", "a-1", t) == 1
    assert bob.shown == [("c1", 1, "alice", "hi")]

    # Sender retries after a lost ack: same client id, stored once, seen once.
    assert svc.send("c1", "alice", "hi", "a-1", t) == 1
    assert len(svc.log["c1"]) == 1
    assert bob.duplicates == 1 and len(bob.shown) == 1

    # Group message: each conversation has its own sequence.
    assert svc.send("g1", "bob", "lunch?", "b-1", t) == 1
    assert svc.send("g1", "cara", "yes", "c-1", t) == 2
    assert ("g1", 1, "bob", "lunch?") in alice.shown and ("g1", 2, "cara", "yes") in alice.shown
    assert gw1.delivered >= 2 and gw2.delivered >= 2

    # Bob's heartbeats stop: presence marks him offline, push goes out.
    t = 40
    presence.heartbeat("alice", "gw1", t)
    presence.heartbeat("cara", "gw2", t)
    gw2.disconnect("bob")
    assert presence.where("bob", t) is None
    svc.send("c1", "alice", "are you there?", "a-2", t)
    svc.send("c1", "alice", "ping", "a-3", t)
    assert [p for p in svc.pushes if p[0] == "bob"] == [("bob", "c1", 2), ("bob", "c1", 3)]
    assert [s[1] for s in bob.shown if s[0] == "c1"] == [1]

    # Bob reconnects and syncs everything after his last seq: nothing lost, order kept.
    t = 50
    gw2.connect(bob, t)
    for m in svc.sync("c1", bob.last_seq["c1"]):
        bob.receive(m)
    assert [s[1] for s in bob.shown if s[0] == "c1"] == [1, 2, 3]

    # Read receipt flows back to Alice.
    svc.mark_read("c1", "bob", 3, t)
    assert any(s[3] == "[read up to 3]" for s in alice.shown)
    assert svc.read_upto["c1"]["bob"] == 3
    return alice, bob, svc


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--dau", type=float, default=50, help="daily active users, millions")
    p.add_argument("--online", type=float, default=20, help="percent of DAU connected at peak")
    p.add_argument("--msgs", type=float, default=40, help="messages sent per user per day")
    p.add_argument("--peak", type=float, default=3, help="peak ÷ average")
    p.add_argument("--conns", type=float, default=100_000, help="connections one gateway holds")
    p.add_argument("--bytes", type=float, default=200, help="bytes stored per message")
    p.add_argument("--heartbeat", type=float, default=30, help="seconds between heartbeats")
    p.add_argument("--recipients", type=float, default=2, help="average recipients per message")
    a = p.parse_args()

    alice, bob, svc = self_test()
    print("Self-test passed.")
    print("Bob's screen, in order:")
    for conv, seq, frm, text in bob.shown:
        print(f"  {conv} #{seq:<2} {frm:>5}: {text}")
    print(f"Duplicates Bob dropped: {bob.duplicates}. Pushes sent while offline: {len(svc.pushes)}.")

    n = numbers(a.dau, a.online, a.msgs, a.peak, a.conns, a.bytes, a.heartbeat, a.recipients)
    print("\nNumbers")
    print(f"  Concurrent connections  {n['concurrent']:,.0f}   = {a.dau:g}M × {a.online:g}%")
    print(f"  Gateways                {n['gateways']:,.0f}   = connections ÷ {a.conns:,.0f} (add headroom)")
    print(f"  Messages / s (average)  {n['msgs_per_s']:,.0f}   = {a.dau:g}M × {a.msgs:g} ÷ 86,400")
    print(f"  Messages / s (peak)     {n['peak_msgs_per_s']:,.0f}")
    print(f"  Deliveries / s (peak)   {n['deliveries_per_s']:,.0f}   = peak × {a.recipients:g} recipients")
    print(f"  Heartbeats / s          {n['heartbeats_per_s']:,.0f}   = connections ÷ {a.heartbeat:g} s")
    print(f"  Storage / day           {n['gb_per_day']:,.0f} GB")

    ex = numbers(50, 20, 40, 3, 100_000, 200, 30, 2)
    assert ex["concurrent"] == 10_000_000 and ex["gateways"] == 100
    assert round(ex["msgs_per_s"]) == 23_148 and round(ex["peak_msgs_per_s"]) == 69_444
    assert round(ex["heartbeats_per_s"]) == 333_333 and ex["gb_per_day"] == 400


if __name__ == "__main__":
    main()
