#!/usr/bin/env python3
"""Server-side sessions with a cookie, standard library only.

Default (no flags): a self-test. Starts two "app servers" on free ports on
127.0.0.1 that share one session store (standing in for Redis), runs the
login -> request on the other server -> logout -> replay flow, prints each
step and exits. Nothing is left running.

  python3 session_server.py            # self-test, exits by itself
  python3 session_server.py --serve    # interactive server on 127.0.0.1:8081 (Ctrl+C to stop)

Demo login: user "alice", password "CHANGE_ME" (a placeholder, not a real secret).
"""
import hashlib
import hmac
import http.client
import json
import secrets
import sys
import threading
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

SESSION_TTL = 30 * 60  # seconds
COOKIE_NAME = "sid"

# --- "Database" of users: salted PBKDF2 hashes, never plain passwords --------
_SALT = secrets.token_bytes(16)
USERS = {
    "alice": {
        "id": 42,
        "role": "editor",
        "pw_hash": hashlib.pbkdf2_hmac("sha256", b"CHANGE_ME", _SALT, 200_000),
    }
}


def check_password(username, password):
    user = USERS.get(username)
    # Hash even for unknown users so timing doesn't reveal which names exist.
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), _SALT, 200_000)
    return user if user and hmac.compare_digest(candidate, user["pw_hash"]) else None


# --- Session store (in production: Redis/ElastiCache/DynamoDB with TTL) -------
class SessionStore:
    def __init__(self):
        self._data = {}
        self._lock = threading.Lock()

    def create(self, user):
        sid = secrets.token_urlsafe(32)  # 256 bits of randomness, opaque
        with self._lock:
            self._data[sid] = {"user_id": user["id"], "role": user["role"],
                               "expires": time.time() + SESSION_TTL}
        return sid

    def get(self, sid):
        with self._lock:
            s = self._data.get(sid)
            if s and s["expires"] < time.time():
                del self._data[sid]
                return None
            if s:  # sliding expiry: activity extends the session
                s["expires"] = time.time() + SESSION_TTL
            return s

    def delete(self, sid):
        with self._lock:
            self._data.pop(sid, None)

    def __len__(self):
        return len(self._data)


STORE = SessionStore()


def make_handler(app_name, store):
    class App(BaseHTTPRequestHandler):
        def _sid(self):
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            return cookie[COOKIE_NAME].value if COOKIE_NAME in cookie else None

        def _send(self, status, obj, set_cookie=None):
            body = json.dumps({"app": app_name, **obj}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")  # personal data
            if set_cookie:
                self.send_header("Set-Cookie", set_cookie)
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length).decode()
            if self.path == "/login":
                if self.headers.get("Content-Type", "").startswith("application/json"):
                    form = json.loads(raw or "{}")
                else:
                    form = {k: v[0] for k, v in parse_qs(raw).items()}
                # Session fixation defence: drop any session id the client brought.
                old = self._sid()
                if old:
                    store.delete(old)
                user = check_password(form.get("username", ""), form.get("password", ""))
                if not user:
                    return self._send(401, {"error": "invalid credentials"})
                sid = store.create(user)
                cookie = (f"{COOKIE_NAME}={sid}; Path=/; HttpOnly; Secure; "
                          f"SameSite=Lax; Max-Age={SESSION_TTL}")
                return self._send(200, {"ok": True, "user_id": user["id"]}, cookie)
            if self.path == "/logout":
                sid = self._sid()
                if sid:
                    store.delete(sid)
                expired = f"{COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
                return self._send(200, {"ok": True}, expired)
            self._send(404, {"error": "not found"})

        def do_GET(self):
            if self.path == "/me":
                sid = self._sid()
                session = store.get(sid) if sid else None
                if not session:
                    return self._send(401, {"error": "not logged in"})
                return self._send(200, {"user_id": session["user_id"], "role": session["role"]})
            if self.path == "/":
                return self._send(200, {"try": "POST /login, GET /me, POST /logout"})
            self._send(404, {"error": "not found"})

        def log_message(self, *args):
            pass

    return App


def call(port, method, path, body=None, cookie=None, content_type="application/json"):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    headers = {}
    if body is not None:
        headers["Content-Type"] = content_type
    if cookie:
        headers["Cookie"] = cookie
    conn.request(method, path, body=body, headers=headers)
    resp = conn.getresponse()
    data = json.loads(resp.read())
    set_cookie = resp.getheader("Set-Cookie")
    conn.close()
    return resp.status, data, set_cookie


def self_test():
    a1 = ThreadingHTTPServer(("127.0.0.1", 0), make_handler("app-1", STORE))
    a2 = ThreadingHTTPServer(("127.0.0.1", 0), make_handler("app-2", STORE))
    for s in (a1, a2):
        threading.Thread(target=s.serve_forever, daemon=True).start()
    p1, p2 = a1.server_port, a2.server_port
    print(f"app-1 on :{p1}, app-2 on :{p2}, both sharing one session store\n")
    failures = 0

    def check(cond, msg):
        nonlocal failures
        print(("  PASS " if cond else "  FAIL ") + msg)
        failures += not cond

    try:
        print("1) Wrong password")
        st, d, _ = call(p1, "POST", "/login", json.dumps({"username": "alice", "password": "nope"}))
        check(st == 401, f"login with wrong password -> {st}")

        print("2) Log in on app-1")
        st, d, sc = call(p1, "POST", "/login", json.dumps({"username": "alice", "password": "CHANGE_ME"}))
        check(st == 200, f"login -> {st}")
        print(f"     Set-Cookie: {sc[:18]}...{sc[sc.index(';'):]}")
        check("HttpOnly" in sc and "SameSite=Lax" in sc and "Secure" in sc,
              "cookie is HttpOnly, Secure, SameSite=Lax")
        sid_cookie = sc.split(";")[0]
        check("alice" not in sid_cookie and "editor" not in sid_cookie, "cookie holds only an opaque random id, no user data")

        print("3) Next request lands on app-2")
        st, d, _ = call(p2, "GET", "/me", cookie=sid_cookie)
        check(st == 200 and d["user_id"] == 42, f"app-2 /me -> {st} {d}")

        print("4) Log out on app-1")
        st, d, sc2 = call(p1, "POST", "/logout", cookie=sid_cookie)
        check(st == 200 and "Max-Age=0" in sc2, "logout deletes the session and expires the cookie")
        check(len(STORE) == 0, f"store now holds {len(STORE)} sessions")

        print("5) Replay the old cookie on app-2")
        st, d, _ = call(p2, "GET", "/me", cookie=sid_cookie)
        check(st == 401, f"old cookie -> {st} (revoked everywhere, instantly)")

        print("6) Session fixation: a planted id is replaced at login")
        planted = "sid=attacker-chosen-id"
        st, d, sc3 = call(p1, "POST", "/login", "username=alice&password=CHANGE_ME",
                          cookie=planted, content_type="application/x-www-form-urlencoded")
        check(st == 200 and "attacker-chosen-id" not in sc3, "server issued a fresh id")
    finally:
        for s in (a1, a2):
            s.shutdown()
            s.server_close()

    print(f"\n{'All checks passed' if not failures else f'{failures} check(s) failed'}. Servers stopped.")
    return 1 if failures else 0


def serve():
    srv = ThreadingHTTPServer(("127.0.0.1", 8081), make_handler("app", STORE))
    print("Listening on http://127.0.0.1:8081  (Ctrl+C to stop)")
    print("Note: browsers accept Secure cookies on http://localhost; use that host name.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    if "--serve" in sys.argv:
        serve()
    else:
        sys.exit(self_test())
