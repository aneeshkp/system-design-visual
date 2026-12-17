#!/usr/bin/env python3
"""Short polling vs long polling vs server-sent events, measured.

Starts sse_server.py in this process on a free local port, publishes a few
events at random moments, and runs three clients side by side. Then it shows
an SSE client dropping, missing events, and resuming with Last-Event-ID.

Run: python3 compare_transports.py   (takes about 10 to 15 seconds)
"""
import http.client
import json
import os
import random
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sse_server  # noqa: E402

EVENTS = 8
SHORT_POLL_EVERY = 0.5  # seconds


def get_json(port, path, timeout=10):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("GET", path)
        return json.loads(conn.getresponse().read())
    finally:
        conn.close()


class Stats:
    def __init__(self, name):
        self.name, self.requests, self.empty, self.delays, self.seen = name, 0, 0, [], set()

    def got(self, ev_id, created):
        if ev_id not in self.seen:
            self.seen.add(ev_id)
            self.delays.append(time.time() - created)


def short_poller(port, st, done):
    last = 0
    while len(st.seen) < EVENTS and not done.is_set():
        evs = get_json(port, f"/short?since={last}")
        st.requests += 1
        if not evs:
            st.empty += 1
        for e in evs:
            st.got(e["id"], e["t"])
            last = e["id"]
        time.sleep(SHORT_POLL_EVERY)


def long_poller(port, st, done):
    last = 0
    while len(st.seen) < EVENTS and not done.is_set():
        evs = get_json(port, f"/poll?since={last}&timeout=5")
        st.requests += 1
        if not evs:
            st.empty += 1
        for e in evs:
            st.got(e["id"], e["t"])
            last = e["id"]


def sse_reader(port, log, last_id=None, stop_after=None, timeout=10):
    """Read an SSE stream. Yields event ids. Stops after stop_after events."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    headers = {"Accept": "text/event-stream"}
    if last_id is not None:
        headers["Last-Event-ID"] = str(last_id)
    conn.request("GET", "/events", headers=headers)
    resp = conn.getresponse()
    assert resp.getheader("Content-Type") == "text/event-stream"
    count, cur = 0, None
    try:
        while stop_after is None or count < stop_after:
            line = resp.readline().decode().rstrip("\n")
            if line.startswith("id: "):
                cur = int(line[4:])
            elif line == "" and cur is not None:
                yield cur
                count += 1
                cur = None
    finally:
        conn.close()


def sse_client(port, log, st, done):
    st.requests = 1
    created = {}
    for ev_id in sse_reader(port, log, stop_after=EVENTS):
        if ev_id not in created:
            created = {e[0]: e[1] for e in log.events}
        st.got(ev_id, created[ev_id])


def producer(log, rng):
    for i in range(1, EVENTS + 1):
        time.sleep(rng.uniform(0.2, 2.0))
        log.publish(f"goal! update {i}")


def compare():
    rng = random.Random(4)
    srv, log = sse_server.start(0, long_poll_timeout=5, heartbeat=1)
    port = srv.server_address[1]
    print(f"Server on 127.0.0.1:{port}. Publishing {EVENTS} events at random moments...\n")
    done = threading.Event()
    stats = [Stats("short poll (every 0.5 s)"), Stats("long poll"), Stats("server-sent events")]
    workers = [
        threading.Thread(target=short_poller, args=(port, stats[0], done)),
        threading.Thread(target=long_poller, args=(port, stats[1], done)),
        threading.Thread(target=sse_client, args=(port, log, stats[2], done)),
    ]
    for w in workers:
        w.start()
    time.sleep(0.2)
    producer(log, rng)
    for w in workers:
        w.join(timeout=15)
    done.set()

    print(f"  {'transport':24s} {'requests':>8s} {'empty':>6s} {'avg delay':>10s} {'worst':>8s}")
    for st in stats:
        assert len(st.seen) == EVENTS, f"{st.name} missed events"
        avg = sum(st.delays) / len(st.delays) * 1000
        worst = max(st.delays) * 1000
        print(f"  {st.name:24s} {st.requests:8d} {st.empty:6d} {avg:8.0f} ms {worst:6.0f} ms")
    print("\n  Short polling pays for empty answers and waits up to one interval.")
    print("  Long polling answers as soon as news arrives, at one request per answer.")
    print("  SSE keeps one response open and pushes each event at once.\n")
    return srv, log, port


def resume_demo(srv, log, port):
    print("Resume after a dropped connection")
    start = log.next_id
    log.publish("event A")
    log.publish("event B")
    seen = list(sse_reader(port, log, last_id=start - 1, stop_after=2))
    print(f"  client reads {seen}, then its connection drops")
    for name in ["event C", "event D", "event E"]:
        log.publish(name)
    print(f"  while it is away the server publishes ids {list(range(seen[-1] + 1, seen[-1] + 4))}")
    time.sleep(random.uniform(0.2, 0.5))  # backoff with jitter before reconnecting
    replay = list(sse_reader(port, log, last_id=seen[-1], stop_after=3))
    print(f"  it reconnects with Last-Event-ID: {seen[-1]} and receives {replay}")
    assert replay == list(range(seen[-1] + 1, seen[-1] + 4))
    print("  Nothing was lost, because the server kept a history keyed by event id.\n")
    srv.shutdown()
    srv.server_close()


if __name__ == "__main__":
    s, l, p = compare()
    resume_demo(s, l, p)
    print("Done.")
