#!/usr/bin/env python3
"""An HTTPS server that requires a client certificate (mutual TLS).

  python3 mtls_server.py           # self-test: start on a free port, run the
                                   # client cases from mtls_client.py, stop
  python3 mtls_server.py --serve   # serve on 127.0.0.1:8443 until Ctrl+C

Certificates come from ./certs; if they are missing, make-certs.sh is run
first to create throwaway ones (the folder is gitignored).
"""
import json
import os
import ssl
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
CERTS = os.path.join(HERE, "certs")

# Which workload identities may call which paths (authorization after authn).
ALLOWED_CALLERS = {
    "/orders": {"spiffe://cluster.local/ns/shop/sa/cart"},
    "/admin": {"spiffe://cluster.local/ns/ops/sa/admin-tool"},
}

# Handshake failures seen by the server, so the demo can print them in order.
SERVER_LOG = []


def ensure_certs():
    if not os.path.exists(os.path.join(CERTS, "client.crt")):
        print("No certs found, running make-certs.sh ...")
        subprocess.run(["bash", os.path.join(HERE, "make-certs.sh")], check=True)
        print()


def server_context():
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(os.path.join(CERTS, "server.crt"), os.path.join(CERTS, "server.key"))
    ctx.load_verify_locations(os.path.join(CERTS, "ca.crt"))  # trust only our CA for clients
    ctx.verify_mode = ssl.CERT_REQUIRED                         # this line is what makes it mutual
    return ctx


def peer_identity(cert):
    for kind, value in cert.get("subjectAltName", ()):
        if kind == "URI":
            return value
    return None


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        # Handshake in the worker thread, not in the accept loop.
        self.request.do_handshake()
        super().setup()

    def do_GET(self):
        cert = self.connection.getpeercert()
        spiffe_id = peer_identity(cert)
        allowed = ALLOWED_CALLERS.get(self.path)
        if allowed is not None and spiffe_id not in allowed:
            status, body = 403, {"error": f"{spiffe_id} may not call {self.path}"}
        else:
            status, body = 200, {"hello": spiffe_id, "path": self.path,
                                 "tls": self.connection.version(),
                                 "cipher": self.connection.cipher()[0]}
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        pass


class MTLSServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        msg = (f"server side: handshake refused for {client_address[0]}: "
               f"{exc.__class__.__name__}: {getattr(exc, 'reason', None) or exc}")
        SERVER_LOG.append(msg)
        if "--serve" in sys.argv:
            print(msg)


def start(port=0):
    ensure_certs()
    srv = MTLSServer(("127.0.0.1", port), Handler)
    srv.socket = server_context().wrap_socket(srv.socket, server_side=True,
                                              do_handshake_on_connect=False)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    if "--serve" in sys.argv:
        srv = start(8443)
        print("mTLS server on https://127.0.0.1:8443 (Ctrl+C to stop)")
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass
        finally:
            srv.shutdown()
            srv.server_close()
        return 0
    import mtls_client  # same folder
    srv = start(0)
    try:
        ok = mtls_client.run_cases("127.0.0.1", srv.server_port, SERVER_LOG)
    finally:
        srv.shutdown()
        srv.server_close()
    print("Server stopped.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
