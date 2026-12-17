#!/usr/bin/env python3
"""The dual-write problem, the transactional outbox, an idempotent consumer,
and a saga with compensating actions. Standard library only (SQLite).

Run: python3 outbox_saga.py
"""
import json
import sqlite3
import uuid


class Crash(Exception):
    """The process dies at this point."""


class Broker:
    def __init__(self):
        self.events = []

    def publish(self, event):
        self.events.append(event)


def new_db():
    db = sqlite3.connect(":memory:", isolation_level=None)
    db.executescript("""
        CREATE TABLE orders (id TEXT PRIMARY KEY, status TEXT);
        CREATE TABLE outbox (id TEXT PRIMARY KEY, type TEXT, payload TEXT, sent INTEGER DEFAULT 0);
        CREATE TABLE processed (event_id TEXT PRIMARY KEY);
        CREATE TABLE emails (order_id TEXT);
    """)
    return db


def section(t):
    print(f"\n{t}\n" + "-" * len(t))


# --- 1. Dual writes --------------------------------------------------------
def dual_write(db, broker, order_id, crash_between):
    db.execute("INSERT INTO orders VALUES (?, 'placed')", (order_id,))   # commit 1: database
    if crash_between:
        raise Crash()
    broker.publish({"type": "OrderPlaced", "order": order_id})            # commit 2: broker


def demo_dual_write():
    section("1) Dual write: save the order, then publish the event")
    db, broker = new_db(), Broker()
    for i in range(5):
        try:
            dual_write(db, broker, f"o{i}", crash_between=(i == 3))
        except Crash:
            print(f"   process died after saving o{i}, before publishing")
    orders = db.execute("SELECT count(*) FROM orders").fetchone()[0]
    print(f"   orders in DB: {orders}, events published: {len(broker.events)}  <- o3 never announced")
    print("   Publishing first is no better: a crash before the DB commit announces an order")
    print("   that does not exist. Two systems, two commits, no atomicity.")


# --- 2. Transactional outbox ----------------------------------------------
def place_order(db, order_id):
    """One local transaction: the business row and the event row commit together."""
    db.execute("BEGIN")
    db.execute("INSERT INTO orders VALUES (?, 'placed')", (order_id,))
    db.execute("INSERT INTO outbox (id, type, payload) VALUES (?, 'OrderPlaced', ?)",
               (str(uuid.uuid4()), json.dumps({"order": order_id})))
    db.execute("COMMIT")


def relay_once(db, broker, crash_after_publish=False):
    """Poll unsent rows in order, publish, then mark sent. (Or use CDC such as Debezium.)"""
    rows = db.execute("SELECT rowid, id, type, payload FROM outbox WHERE sent = 0 ORDER BY rowid").fetchall()
    for rowid, eid, typ, payload in rows:
        broker.publish({"id": eid, "type": typ, **json.loads(payload)})
        if crash_after_publish:
            raise Crash()
        db.execute("UPDATE outbox SET sent = 1 WHERE rowid = ?", (rowid,))


def email_consumer(db, event, idempotent):
    if idempotent:
        db.execute("BEGIN")
        try:
            db.execute("INSERT INTO processed VALUES (?)", (event["id"],))
        except sqlite3.IntegrityError:
            db.execute("ROLLBACK")
            return "skipped duplicate"
        db.execute("INSERT INTO emails VALUES (?)", (event["order"],))
        db.execute("COMMIT")
        return "sent email"
    db.execute("INSERT INTO emails VALUES (?)", (event["order"],))
    return "sent email"


def demo_outbox():
    section("2) Transactional outbox, a relay crash, and an idempotent consumer")
    db, broker = new_db(), Broker()
    place_order(db, "o42")
    print("   order o42 and its OrderPlaced row committed in one transaction")
    try:
        relay_once(db, broker, crash_after_publish=True)
    except Crash:
        print("   relay published the event, then died before marking it sent")
    relay_once(db, broker)
    print(f"   relay restarted and published again: broker has {len(broker.events)} copies of the event")
    for idempotent in (False, True):
        cdb = new_db()
        results = [email_consumer(cdb, e, idempotent) for e in broker.events]
        n = cdb.execute("SELECT count(*) FROM emails").fetchone()[0]
        label = "idempotent consumer" if idempotent else "naive consumer     "
        print(f"   {label}: {results} -> {n} email(s)")
    print("   The outbox guarantees the event is published at least once, never lost.")
    print("   The consumer turns at-least-once into effectively once by remembering event ids,")
    print("   in the same transaction as its own change.")


# --- 3. Saga with compensations -------------------------------------------
class Service:
    def __init__(self, name, fail_on=None):
        self.name, self.fail_on, self.state = name, fail_on, {}

    def do(self, action, order):
        if action == self.fail_on:
            raise RuntimeError(f"{self.name}: {action} failed for {order}")
        self.state[order] = action
        return f"{self.name}.{action}"

    def undo(self, action, order):
        # Compensations must be idempotent and retried until they succeed.
        self.state[order] = action
        return f"{self.name}.{action}"


def run_saga(order, payment, inventory, shipping, orders_log):
    """Orchestration: one coordinator calls each step and runs compensations in reverse."""
    steps = [
        (payment, "charge", "refund"),
        (inventory, "reserve", "release"),
        (shipping, "book_courier", "cancel_courier"),
    ]
    done, log = [], []
    orders_log[order] = "pending"
    for svc, action, comp in steps:
        try:
            log.append(svc.do(action, order))
            done.append((svc, comp))
        except RuntimeError as e:
            log.append(f"FAILED ({e})")
            for s, c in reversed(done):
                log.append(s.undo(c, order))
            orders_log[order] = "cancelled"
            return log
    orders_log[order] = "confirmed"
    return log


def demo_saga():
    section("3) Saga: charge, reserve stock, book courier")
    orders = {}
    ok = run_saga("o1", Service("payment"), Service("inventory"), Service("shipping"), orders)
    print(f"   happy path: {' -> '.join(ok)}; order {orders['o1']}")
    pay, inv = Service("payment"), Service("inventory", fail_on="reserve")
    bad = run_saga("o2", pay, inv, Service("shipping"), orders)
    print(f"   out of stock: {' -> '.join(bad)}")
    print(f"   order {orders['o2']}, last payment action: {pay.state['o2']}")
    print("   Between the charge and the refund, other requests could see a charged order:")
    print("   sagas give up isolation, so design states like 'pending' and make every step")
    print("   and compensation idempotent, because the coordinator retries them after crashes.")
    print("\n   Choreography does the same without a coordinator: each service reacts to")
    print("   events (OrderPlaced -> Paid -> OutOfStock -> Refunded). Fewer moving parts at")
    print("   first, harder to follow once there are many steps.")
    print("\n   Why not two-phase commit across services? Every participant holds locks until")
    print("   the coordinator decides, one slow or unreachable service blocks the rest, and")
    print("   most brokers and HTTP APIs cannot take part in 2PC anyway.")


if __name__ == "__main__":
    demo_dual_write()
    demo_outbox()
    demo_saga()
