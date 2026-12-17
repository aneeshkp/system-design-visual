#!/usr/bin/env python3
"""mTLS client cases against mtls_server.py.

  python3 mtls_client.py               # starts the server in-process on a free
                                       # port, runs the cases, stops it
  python3 mtls_client.py --port 8443   # use a server you started with --serve

Cases:
  1. trusted client cert            -> 200, server sees our SPIFFE id
  2. trusted cert, forbidden path   -> 403 (authenticated, not authorized)
  3. no client cert                 -> handshake refused
  4. cert from a rogue CA           -> handshake refused
  5. client that doesn't trust the server's CA -> client refuses the server
"""
import http.client
import json
import os
import ssl
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CERTS = os.path.join(HERE, "certs")


def ctx_for(client_cert=None, trust_ca="ca.crt"):
    ctx = ssl.create_default_context(cafile=os.path.join(CERTS, trust_ca))
    if client_cert:
        ctx.load_cert_chain(os.path.join(CERTS, f"{client_cert}.crt"),
                            os.path.join(CERTS, f"{client_cert}.key"))
    return ctx


def call(host, port, path, ctx):
    conn = http.client.HTTPSConnection(host, port, context=ctx, timeout=5)
    try:
        conn.request("GET", path)
        resp = conn.getresponse()
        return f"{resp.status} {json.loads(resp.read())}"
    except (ssl.SSLError, ConnectionError, OSError) as exc:
        return f"FAILED: {exc.__class__.__name__}: {getattr(exc, 'reason', None) or exc}"
    finally:
        conn.close()


def run_cases(host, port, server_log=None):
    print(f"Calling https://{host}:{port}\n")
    cases = [
        ("1) trusted client cert, GET /orders", "/orders", ctx_for("client"), "200"),
        ("2) trusted client cert, GET /admin", "/admin", ctx_for("client"), "403"),
        ("3) no client cert", "/orders", ctx_for(None), "FAILED"),
        ("4) client cert from a rogue CA", "/orders", ctx_for("rogue-client"), "FAILED"),
        ("5) client trusts a different CA", "/orders", ctx_for("client", trust_ca="rogue-ca.crt"), "FAILED"),
    ]
    all_ok = True
    for label, path, ctx, expect in cases:
        result = call(host, port, path, ctx)
        ok = result.startswith(expect)
        all_ok &= ok
        print(f"{label}\n    client sees: {result}  [{'as expected' if ok else 'UNEXPECTED'}]")
        if server_log is not None:
            time.sleep(0.2)  # let the server thread record its side
            while server_log:
                print("    " + server_log.pop(0))
    print()
    print("Notes: with TLS 1.3 the server checks the client cert after the client")
    print("thinks the handshake is done, so case 3/4 can surface as a reset or an")
    print("alert on the first read. Case 2 shows authorization layered on mTLS:")
    print("the caller is proven to be the cart workload, but /admin is only for ops.")
    return all_ok


def main():
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
        return 0 if run_cases("127.0.0.1", port) else 1
    import mtls_server  # same folder
    srv = mtls_server.start(0)
    try:
        ok = run_cases("127.0.0.1", srv.server_port, mtls_server.SERVER_LOG)
    finally:
        srv.shutdown()
        srv.server_close()
    print("Server stopped.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
