#!/usr/bin/env python3
"""A tiny reverse proxy using only the standard library.

It starts two backend servers and a proxy, all on 127.0.0.1 with free ports
picked by the OS, sends a few requests through the proxy, prints what
happens, then shuts everything down.

What it shows:
- the client only ever talks to the proxy
- round robin across two backends
- the proxy adds X-Forwarded-For / X-Forwarded-Proto so the backend knows
  the real client
- when one backend dies the proxy skips it (passive health check)

Run: python3 reverse_proxy.py
"""
import http.client
import itertools
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def make_backend(name):
    class Backend(BaseHTTPRequestHandler):
        def do_GET(self):
            body = json.dumps({
                "served_by": name,
                "path": self.path,
                "tcp_peer": self.client_address[0],
                "x_forwarded_for": self.headers.get("X-Forwarded-For"),
                "x_forwarded_proto": self.headers.get("X-Forwarded-Proto"),
            }).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    return Backend


class Proxy(BaseHTTPRequestHandler):
    backends = []          # list of (host, port)
    rr = None              # itertools.cycle over backends

    def do_GET(self):
        tried = 0
        while tried < len(self.backends):
            host, port = next(self.rr)
            tried += 1
            try:
                conn = http.client.HTTPConnection(host, port, timeout=2)
                headers = {k: v for k, v in self.headers.items()
                           if k.lower() not in ("connection", "keep-alive")}
                prior = self.headers.get("X-Forwarded-For")
                client_ip = self.client_address[0]
                headers["X-Forwarded-For"] = f"{prior}, {client_ip}" if prior else client_ip
                headers["X-Forwarded-Proto"] = "http"  # would be https after TLS termination
                conn.request("GET", self.path, headers=headers)
                resp = conn.getresponse()
                body = resp.read()
                conn.close()
            except OSError:
                print(f"    proxy: backend :{port} is down, trying the next one")
                continue
            self.send_response(resp.status)
            self.send_header("Content-Type", resp.getheader("Content-Type", "text/plain"))
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Via", "1.1 toy-proxy")
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_error(502, "Bad Gateway: no healthy backend")

    def log_message(self, *args):
        pass


def start(server):
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server


def main():
    b1 = start(ThreadingHTTPServer(("127.0.0.1", 0), make_backend("app-1")))
    b2 = start(ThreadingHTTPServer(("127.0.0.1", 0), make_backend("app-2")))
    Proxy.backends = [("127.0.0.1", b1.server_port), ("127.0.0.1", b2.server_port)]
    Proxy.rr = itertools.cycle(Proxy.backends)
    proxy = start(ThreadingHTTPServer(("127.0.0.1", 0), Proxy))
    print(f"backends on :{b1.server_port} and :{b2.server_port}, proxy on :{proxy.server_port}")
    print("The client below only knows the proxy's address.\n")

    def call(path, extra_headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", proxy.server_port, timeout=3)
        conn.request("GET", path, headers=extra_headers or {})
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        if resp.status == 200:
            d = json.loads(data)
            print(f"  GET {path:10} -> {resp.status} served_by={d['served_by']} "
                  f"XFF={d['x_forwarded_for']} proto={d['x_forwarded_proto']} via={resp.getheader('Via')}")
        else:
            print(f"  GET {path:10} -> {resp.status}")

    try:
        print("1) Round robin:")
        for p in ("/a", "/b", "/c", "/d"):
            call(p)

        print("\n2) A client that already came through another proxy (XFF is appended):")
        call("/e", {"X-Forwarded-For": "198.51.100.23"})

        print("\n3) app-2 dies. The proxy notices on connect and skips it:")
        b2.shutdown()
        b2.server_close()
        for p in ("/f", "/g", "/h"):
            call(p)

        print("\n4) Both backends down -> 502 Bad Gateway:")
        b1.shutdown()
        b1.server_close()
        call("/i")
    finally:
        proxy.shutdown()
        proxy.server_close()
    print("\nAll servers stopped.")
    print("Note: X-Forwarded-For can be spoofed by clients; only trust the entries")
    print("added by proxies you run (count hops from the right).")


if __name__ == "__main__":
    main()
