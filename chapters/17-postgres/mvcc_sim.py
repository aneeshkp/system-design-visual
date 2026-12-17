#!/usr/bin/env python3
"""A small model of PostgreSQL MVCC and its isolation levels.

Every row version carries xmin (the transaction that created it) and xmax
(the transaction that deleted or replaced it). A snapshot decides which
versions a transaction can see. Read committed takes a new snapshot for each
statement; repeatable read and serializable keep the first one.

Serializable here is a simplified version of PostgreSQL's SSI: at commit, a
transaction is aborted if it and an already committed concurrent transaction
each read something the other wrote. Real SSI tracks more cases, but the
outcome for the classic write-skew example is the same: one transaction gets
a serialization failure and must retry.

The script is single-threaded. Where PostgreSQL would make a transaction wait
for a row lock, the demo runs the other transaction to its commit first and
says so.

Run: python3 mvcc_sim.py
"""

RC, RR, SER = "read committed", "repeatable read", "serializable"


class SerializationFailure(Exception):
    pass


class WouldWait(Exception):
    pass


class Version:
    def __init__(self, key, data, xmin):
        self.key, self.data, self.xmin = key, dict(data), xmin
        self.xmax = None
        self.locked_by = None

    def __repr__(self):
        return f"{self.key} {self.data} xmin={self.xmin} xmax={self.xmax}"


class Snapshot:
    def __init__(self, xmax, active):
        self.xmax = xmax          # first xid not yet started when the snapshot was taken
        self.active = set(active)  # xids in progress at that moment


class DB:
    def __init__(self):
        self.next_xid = 100
        self.status = {}
        self.versions = []
        self.txs = {}

    def load(self, key, **data):
        x = self.next_xid
        self.next_xid += 1
        self.status[x] = "committed"
        self.versions.append(Version(key, data, x))

    def begin(self, iso=RC, name=None):
        return Tx(self, iso, name)

    def snapshot(self):
        return Snapshot(self.next_xid, [x for x, s in self.status.items() if s == "in progress"])

    def committed_for(self, x, snap):
        return self.status.get(x) == "committed" and x < snap.xmax and x not in snap.active

    def visible(self, v, snap, me):
        if not (v.xmin == me or self.committed_for(v.xmin, snap)):
            return False
        if v.xmax is None or self.status.get(v.xmax) == "aborted":
            return True
        if v.xmax == me:
            return False
        return not self.committed_for(v.xmax, snap)

    def newest(self, key):
        """The live end of the version chain: not replaced by a committed transaction."""
        for v in reversed(self.versions):
            if v.key == key and self.status.get(v.xmin) == "committed" and (
                    v.xmax is None or self.status.get(v.xmax) != "committed"):
                return v
        return None

    def vacuum(self):
        """Remove versions no snapshot can ever see again."""
        active = [x for x, s in self.status.items() if s == "in progress"]
        horizon = min(active) if active else self.next_xid
        keep, removed = [], 0
        for v in self.versions:
            dead = (self.status.get(v.xmin) == "aborted") or (
                v.xmax is not None and self.status.get(v.xmax) == "committed" and v.xmax < horizon)
            if dead:
                removed += 1
            else:
                keep.append(v)
        self.versions = keep
        return removed, horizon


class Tx:
    def __init__(self, db, iso, name):
        self.db, self.iso = db, iso
        self.xid = db.next_xid
        db.next_xid += 1
        db.status[self.xid] = "in progress"
        db.txs[self.xid] = self
        self.name = name or f"T{self.xid}"
        self.snap = None
        self.reads, self.writes = set(), set()

    def _snapshot(self):
        if self.iso == RC:
            return self.db.snapshot()          # fresh for every statement
        if self.snap is None:
            self.snap = self.db.snapshot()     # pinned at the first statement
        return self.snap

    def select(self, pred=lambda k, d: True):
        snap = self._snapshot()
        rows = [v for v in self.db.versions if self.db.visible(v, snap, self.xid) and pred(v.key, v.data)]
        self.reads.update(v.key for v in rows)
        return {v.key: dict(v.data) for v in rows}

    def _target(self, key, lock_only=False):
        snap = self._snapshot()
        mine = [v for v in self.db.versions if v.key == key and self.db.visible(v, snap, self.xid)]
        if not mine:
            return None
        v = mine[-1]
        holder = v.locked_by if v.locked_by not in (None, self.xid) else None
        if v.xmax not in (None, self.xid) and self.db.status.get(v.xmax) == "in progress":
            holder = v.xmax
        if holder is not None and self.db.status.get(holder) == "in progress":
            raise WouldWait(f"{self.name} must wait for {self.db.txs[holder].name}")
        if v.xmax is not None and self.db.status.get(v.xmax) == "committed":
            # Someone replaced this row after our snapshot.
            if self.iso != RC:
                raise SerializationFailure("could not serialize access due to concurrent update")
            v = self.db.newest(key)   # read committed: re-check against the newest version
        return v

    def select_for_update(self, key):
        v = self._target(key)
        v.locked_by = self.xid
        self.reads.add(key)
        return dict(v.data)

    def update(self, key, fn):
        v = self._target(key)
        new = Version(key, fn(dict(v.data)), self.xid)
        v.xmax = self.xid
        self.db.versions.append(new)
        self.writes.add(key)
        return dict(new.data)

    def commit(self):
        if self.iso == SER:
            for other in self.db.txs.values():
                if other is self or self.db.status[other.xid] != "committed" or other.iso != SER:
                    continue
                concurrent = other.xid in (self.snap.active if self.snap else set()) or other.xid > self.xid
                if concurrent and (self.reads & other.writes) and (other.reads & self.writes):
                    self.rollback()
                    raise SerializationFailure("could not serialize access due to read/write dependencies among transactions")
        self.db.status[self.xid] = "committed"
        self._release()

    def rollback(self):
        self.db.status[self.xid] = "aborted"
        self._release()

    def _release(self):
        for v in self.db.versions:
            if v.locked_by == self.xid:
                v.locked_by = None


def title(t):
    print(f"\n{t}\n" + "-" * len(t))


def dirty_and_nonrepeatable():
    for iso in (RC, RR):
        title(f"Non-repeatable read under {iso}")
        db = DB()
        db.load("acct", bal=100)
        a, b = db.begin(RC, "A"), db.begin(iso, "B")
        print(f"  B reads: {b.select()['acct']}")
        a.update("acct", lambda d: {**d, "bal": 80})
        print(f"  A sets bal = 80 (not committed). B reads: {b.select()['acct']}  <- no dirty read")
        a.commit()
        print(f"  A commits. B reads again: {b.select()['acct']}")
        b.commit()
    print("  Read committed sees the new value; repeatable read keeps its first snapshot.")


def phantom():
    for iso in (RC, RR):
        title(f"Phantom rows under {iso}")
        db = DB()
        db.load("o1", status="open")
        db.load("o2", status="open")
        reporter = db.begin(iso, "Report")
        is_open = lambda k, d: d["status"] == "open"
        print(f"  Report counts open orders: {len(reporter.select(is_open))}")
        w = db.begin(RC, "Writer")
        w.db.versions.append(Version("o3", {"status": "open"}, w.xid))  # INSERT
        w.commit()
        print(f"  Writer inserts o3 and commits. Report counts again: {len(reporter.select(is_open))}")
        reporter.commit()
    print("  In PostgreSQL, repeatable read also prevents phantoms (the SQL standard allows them).")


def lost_update():
    title("Lost update: read, compute in the app, write back (withdraw 50 twice)")
    for iso, use_lock in ((RC, False), (RR, False), (RC, True)):
        db = DB()
        db.load("acct", bal=100)
        a, b = db.begin(iso, "A"), db.begin(iso, "B")
        label = iso + (" + FOR UPDATE" if use_lock else "")
        try:
            if use_lock:
                bal_a = a.select_for_update("acct")["bal"]
                try:
                    b.select_for_update("acct")
                except WouldWait:
                    note = "blocked until A committed"
                a.update("acct", lambda d: {**d, "bal": bal_a - 50})
                a.commit()
                bal_b = b.select_for_update("acct")["bal"]   # B wakes up and reads the new row
                b.update("acct", lambda d: {**d, "bal": bal_b - 50})
                b.commit()
                print(f"  {label:30s} B {note}, then read {bal_b}. Final bal = {db.newest('acct').data['bal']}")
            else:
                bal_a = a.select()["acct"]["bal"]
                bal_b = b.select()["acct"]["bal"]
                a.update("acct", lambda d: {**d, "bal": bal_a - 50})
                a.commit()   # in PostgreSQL, B's UPDATE would wait here until A commits
                b.update("acct", lambda d: {**d, "bal": bal_b - 50})
                b.commit()
                print(f"  {label:30s} both read 100. Final bal = {db.newest('acct').data['bal']}  <- one withdrawal lost")
        except SerializationFailure as e:
            b.rollback()
            print(f"  {label:30s} B gets ERROR: {e}. Final bal = {db.newest('acct').data['bal']}; B must retry")
    print("  Simplest fix of all: UPDATE accounts SET bal = bal - 50, which re-reads the newest row itself.")


def write_skew():
    title("Write skew: at least one doctor must stay on call")
    for iso in (RR, SER):
        db = DB()
        db.load("alice", on_call=True)
        db.load("bob", on_call=True)
        a, b = db.begin(iso, "Alice"), db.begin(iso, "Bob")
        on = lambda k, d: d["on_call"]
        n_a, n_b = len(a.select(on)), len(b.select(on))
        a.update("alice", lambda d: {**d, "on_call": False})
        b.update("bob", lambda d: {**d, "on_call": False})
        a.commit()
        try:
            b.commit()
            result = "both committed"
        except SerializationFailure as e:
            result = f"Bob gets ERROR: {e}"
        left = [k for k in ("alice", "bob") if db.newest(k).data["on_call"]]
        print(f"  {iso:16s} each saw {n_a} and {n_b} on call and went off. {result}.")
        print(f"  {'':16s} doctors still on call: {left or 'none'}")
    print("  Repeatable read allows write skew. Serializable aborts one, and the app retries it.")


def vacuum_demo():
    title("Dead row versions and VACUUM")
    db = DB()
    db.load("counter", n=0)
    long_tx = db.begin(RR, "Report")
    long_tx.select()   # takes its snapshot and keeps it
    for _ in range(1000):
        t = db.begin(RC)
        t.update("counter", lambda d: {**d, "n": d["n"] + 1})
        t.commit()
    print(f"  1,000 updates to one row left {len(db.versions):,} versions on disk.")
    removed, horizon = db.vacuum()
    print(f"  VACUUM with a long transaction still open removes {removed} (it might still need them).")
    long_tx.commit()
    removed, horizon = db.vacuum()
    print(f"  After it ends, VACUUM removes {removed:,}. Versions left: {len(db.versions)}.")
    print("  This is why long-open transactions cause table bloat.")


def pool_math():
    title("Connection pool sizing with Little's law")
    for tps, ms in ((500, 5), (2000, 5), (2000, 50)):
        busy = tps * ms / 1000
        print(f"  {tps:5,d} tx/s x {ms:3d} ms = {busy:5.1f} connections busy on average")
    print("  40 app pods x 10 connections each = 400 Postgres processes; behind PgBouncer,")
    print("  a server pool of about 20 can carry 2,000 tx/s at 5 ms with room to spare.")


if __name__ == "__main__":
    dirty_and_nonrepeatable()
    phantom()
    lost_update()
    write_skew()
    vacuum_demo()
    pool_math()
