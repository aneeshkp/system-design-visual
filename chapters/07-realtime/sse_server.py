#!/usr/bin/env python3
"""A tiny real-time server with three ways to get updates, using only the
standard library:

  GET  /short?since=N   short poll: answers at once, often with nothing
  GET  /poll?since=N    long poll: holds the request until there is news or a timeout
  GET  /events          server-sent events: one open response, events pushed as they happen;
                        honours the Last-Event-ID header (or ?last=N) to resume
  POST /publish         body becomes a new event (handy with curl)

Events are kept in a small in-memory history (the last 1,000), standing in
for Redis Streams, Kafka or a database. Each event has an increasing id, which
is what lets a client resume after a reconnect.

Run:  python3 sse_server.py --port 18765 --produce 2
Then: curl -N http://127.0.0.1:18765/events
      curl -N -H 'Last-Event-ID: 3' http://127.0.0.1:18765/events
      curl -X POST --data 'hello' http://127.0.0.1:18765/publish
Stop with Ctrl+C.
"""
import argparse
import json
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse


class EventLog:
    """Append-only history with a condition variable so waiters wake on news."""

    def __init__(self, keep=1000):
        self.events = deque(maxlen=keep)  # (id, created_at, data)
        self.next_id = 1
        self.cond = threading.Condition()

    def publish(self, data):
        with self.cond:
            ev = (self.next_id, time.time(), data)
            self.next_id += 1
            self.events.append(ev)
            self.cond.notify_all()
            return ev

    def after(self, last_id):
        with self.cond:
            return [e for e in self.events if e[0] > last_id]

    def wait_after(self, last_id, timeout):
        """Block until an event newer than last_id exists, or the timeout passes."""
        deadline = time.monotonic() + timeout
        with self.cond:
            while True:
                news = [e for e in self.events if e[0] > last_id]
                left = deadline - time.monotonic()
                if news or left <= 0:
                    return news
                self.cond.wait(left)


def make_handler(log, long_poll_timeout=25.0, heartbeat=15.0):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):  # keep the output quiet
            pass

        def _json(self, code, body):
            raw = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _since(self, q):
            try:
                return int(q.get("since", q.get("last", ["0"]))[0])
            except ValueError:
                return 0

        def do_GET(self):
            url = urlparse(self.path)
            q = parse_qs(url.query)
            if url.path == "/short":
                evs = log.after(self._since(q))
                return self._json(200, [{"id": i, "t": t, "data": d} for i, t, d in evs])
            if url.path == "/poll":
                timeout = float(q.get("timeout", [long_poll_timeout])[0])
                evs = log.wait_after(self._since(q), timeout)
                return self._json(200, [{"id": i, "t": t, "data": d} for i, t, d in evs])
            if url.path == "/events":
                return self._sse(q)
            self._json(404, {"error": "not found"})

        def do_POST(self):
            if urlparse(self.path).path != "/publish":
                return self._json(404, {"error": "not found"})
            n = int(self.headers.get("Content-Length") or 0)
            data = self.rfile.read(n).decode("utf-8", "replace") if n else ""
            ev = log.publish(data)
            self._json(200, {"id": ev[0]})

        def _sse(self, q):
            header = self.headers.get("Last-Event-ID")
            try:
                last = int(header) if header else self._since(q)
            except ValueError:
                last = 0
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            try:
                # Tell the browser how long to wait before reconnecting.
                self.wfile.write(b"retry: 2000\n\n")
                self.wfile.flush()
                while True:
                    news = log.wait_after(last, heartbeat)
                    if not news:
                        # A comment line keeps proxies and load balancers from
                        # closing an idle connection, and shows the client we're alive.
                        self.wfile.write(b": ping\n\n")
                    for ev_id, _, data in news:
                        lines = "".join(f"data: {line}\n" for line in str(data).split("\n"))
                        self.wfile.write(f"id: {ev_id}\n{lines}\n".encode())
                        last = ev_id
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                return  # client went away

    return Handler


def start(port=0, long_poll_timeout=25.0, heartbeat=15.0, log=None):
    """Start the server in a background thread. Returns (server, log)."""
    log = log or EventLog()
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(log, long_poll_timeout, heartbeat))
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, log


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=18765)
    ap.add_argument("--produce", type=float, default=0, help="publish a demo event every N seconds (0 = off)")
    ap.add_argument("--heartbeat", type=float, default=15.0)
    args = ap.parse_args()
    srv, log = start(args.port, heartbeat=args.heartbeat)
    print(f"listening on http://127.0.0.1:{args.port}  (/short /poll /events /publish)", flush=True)
    try:
        n = 0
        while True:
            if args.produce:
                time.sleep(args.produce)
                n += 1
                log.publish(f"score update {n}")
            else:
                time.sleep(3600)
    except KeyboardInterrupt:
        pass
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    main()
