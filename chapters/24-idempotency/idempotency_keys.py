#!/usr/bin/env python3
"""Idempotency keys for a payment API, backed by SQLite (standard library).

The client generates a unique key per operation (a UUID) and sends it with
the request, reusing it on every retry. The server:
  1. inserts the key with status 'started' (a primary key stops a second copy),
  2. does the work and stores the response under the key in the same
     transaction as the business change,
  3. on a repeat, returns the stored response instead of doing the work again.
A repeat with a different body is rejected (422), and a repeat that arrives
while the first is still running is told to retry later (409).

Run: python3 idempotency_keys.py
"""
import hashlib
import json
import sqlite3
import uuid

DAY = 86400


def setup():
    db = sqlite3.connect(":memory:", isolation_level=None)  # we issue BEGIN/COMMIT ourselves
    db.executescript("""
        CREATE TABLE charges (id INTEGER PRIMARY KEY, customer TEXT, amount INTEGER);
        CREATE TABLE idem_keys (
            key TEXT PRIMARY KEY,
            request_hash TEXT NOT NULL,
            status TEXT NOT NULL,          -- started | done
            response TEXT,
            created_at INTEGER NOT NULL
        );
    """)
    return db


def fingerprint(body):
    return hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()


class PaymentAPI:
    def __init__(self, db, use_keys=True):
        self.db, self.use_keys = db, use_keys
        self.now = 0

    def charge_start(self, key, body):
        """First half of a request: claim the key. Returns (status, response) or None to proceed."""
        if not self.use_keys:
            return None
        try:
            self.db.execute("INSERT INTO idem_keys VALUES (?, ?, 'started', NULL, ?)",
                            (key, fingerprint(body), self.now))
            return None
        except sqlite3.IntegrityError:
            h, status, resp = self.db.execute(
                "SELECT request_hash, status, response FROM idem_keys WHERE key = ?", (key,)).fetchone()
            if h != fingerprint(body):
                return 422, {"error": "key reused with a different request"}
            if status == "started":
                return 409, {"error": "request with this key is still in progress, retry later"}
            code, saved = json.loads(resp)
            return code, saved                 # the same status and body as the first time

    def charge_finish(self, key, body):
        """Second half: do the work and store the response atomically."""
        self.db.execute("BEGIN")
        cur = self.db.execute("INSERT INTO charges (customer, amount) VALUES (?, ?)",
                              (body["customer"], body["amount"]))
        resp = {"charge_id": cur.lastrowid, "amount": body["amount"]}
        if self.use_keys:
            self.db.execute("UPDATE idem_keys SET status = 'done', response = ? WHERE key = ?",
                            (json.dumps([201, resp]), key))
        self.db.execute("COMMIT")
        return 201, resp

    def charge(self, key, body):
        early = self.charge_start(key, body)
        return early if early else self.charge_finish(key, body)

    def purge(self, max_age):
        n = self.db.execute("DELETE FROM idem_keys WHERE created_at < ?", (self.now - max_age,)).rowcount
        return n


def count(db):
    return db.execute("SELECT count(*), coalesce(sum(amount), 0) FROM charges").fetchone()


def main():
    body = {"customer": "cus_123", "amount": 4000}

    print("1) Without idempotency keys: the response is lost, the client retries")
    db = setup()
    api = PaymentAPI(db, use_keys=False)
    api.charge(None, body)        # the server charged, but the 201 never reached the client
    api.charge(None, body)        # client retries after its timeout
    n, total = count(db)
    print(f"   charges: {n}, total {total / 100:.2f}  <- customer charged twice\n")

    print("2) With a key: the retry gets the stored response")
    db = setup()
    api = PaymentAPI(db)
    key = str(uuid.uuid4())
    first = api.charge(key, body)
    retry = api.charge(key, body)
    n, total = count(db)
    print(f"   first: {first}")
    print(f"   retry: {retry}")
    print(f"   charges: {n}, total {total / 100:.2f}\n")

    print("3) Two copies arrive at the same time (double-click, aggressive retry)")
    key = str(uuid.uuid4())
    a = api.charge_start(key, body)          # copy A claims the key
    b = api.charge_start(key, body)          # copy B arrives while A is still working
    print(f"   copy A: {'proceeds' if a is None else a}")
    print(f"   copy B: {b}")
    print(f"   copy A finishes: {api.charge_finish(key, body)}")
    print(f"   copy B retries:  {api.charge(key, body)}\n")

    print("4) Same key, different request body")
    print(f"   {api.charge(key, {'customer': 'cus_123', 'amount': 9900})}\n")

    print("5) Keys do not live forever")
    api.now += 2 * DAY
    print(f"   purged {api.purge(DAY)} keys older than 24 hours. A retry after that would")
    print("   be treated as new, so clients must stop retrying well before the window ends.")
    print("\nNotes: generate the key on the client, per operation, and reuse it on retries.")
    print("Store the response in the same transaction as the change. If the work calls another")
    print("service, pass a key derived from yours so that call is idempotent too.")


if __name__ == "__main__":
    main()
