#!/usr/bin/env python3
"""Write-ahead logging in miniature: commits, a crash, recovery and a standby.

Rules modelled here, as in PostgreSQL:
  * Every change is appended to the WAL before the data page changes on disk.
  * COMMIT returns only after the WAL up to the commit record is flushed.
  * Data pages are written lazily (at checkpoints), so after a crash the
    data files can be behind or contain changes of unfinished transactions.
  * Recovery replays the WAL from the last checkpoint: committed work is
    redone, work without a commit record is treated as aborted.
  * A standby receives the same WAL stream and replays it.

One simplification: this model only redoes changes of committed transactions.
Real PostgreSQL redoes every logged change and relies on MVCC and the commit
log, so rows written by an unfinished transaction simply stay invisible.

Run: python3 wal_sim.py
"""


class Server:
    def __init__(self):
        self.wal_disk = []        # flushed WAL records
        self.wal_buffer = []      # WAL in memory, not yet flushed
        self.pages_disk = {}      # data files on disk
        self.pages_mem = {}       # shared buffers (dirty pages)
        self.checkpoint_lsn = 0
        self.lsn = 0

    def _log(self, rec):
        self.lsn += 1
        self.wal_buffer.append((self.lsn, *rec))

    def write(self, xid, key, value):
        self._log(("set", xid, key, value))
        self.pages_mem[key] = value         # page changed only in memory

    def commit(self, xid):
        self._log(("commit", xid))
        self.flush_wal()                    # the fsync that makes COMMIT durable
        return "COMMIT OK"

    def flush_wal(self):
        self.wal_disk += self.wal_buffer
        self.wal_buffer = []

    def checkpoint(self):
        self.flush_wal()
        self.pages_disk.update(self.pages_mem)   # write dirty pages
        self.checkpoint_lsn = self.lsn

    def crash(self):
        self.wal_buffer = []
        self.pages_mem = {}

    def recover(self):
        recs = [r for r in self.wal_disk if r[0] > self.checkpoint_lsn]
        committed = {r[2] for r in recs if r[1] == "commit"}
        redone = 0
        for r in recs:
            if r[1] == "set" and r[2] in committed:
                self.pages_disk[r[3]] = r[4]
                redone += 1
        self.pages_mem = dict(self.pages_disk)
        return redone, committed


def main():
    s = Server()
    s.write(1, "acct:1", 100)
    s.write(1, "acct:2", 50)
    print(f"Tx 1 writes two rows, then {s.commit(1)}")
    s.checkpoint()
    print(f"Checkpoint at LSN {s.checkpoint_lsn}: data pages on disk = {s.pages_disk}")

    s.write(2, "acct:1", 70)
    s.write(2, "acct:2", 80)
    print(f"Tx 2 moves 30 between accounts, then {s.commit(2)}")
    s.write(3, "acct:1", 0)
    print("Tx 3 starts changing acct:1 but has not committed")
    # Its WAL may already be on disk (another commit flushed it), but no commit record.
    s.flush_wal()
    print(f"\nData pages on disk before the crash: {s.pages_disk}   (behind: Tx 2 not written yet)")
    print(f"WAL on disk after the checkpoint: {[r for r in s.wal_disk if r[0] > s.checkpoint_lsn]}")

    s.crash()
    print("\n*** crash: memory is gone ***")
    redone, committed = s.recover()
    print(f"Recovery replays WAL after LSN {s.checkpoint_lsn}: committed transactions {sorted(committed)}, "
          f"{redone} changes redone")
    print(f"Data after recovery: {s.pages_disk}  (Tx 2 kept, Tx 3 ignored)")

    print("\nStreaming replication: a standby replays the same WAL records.")
    standby = Server()
    standby.wal_disk = list(s.wal_disk)
    standby.recover()
    print(f"Standby data: {standby.pages_disk}")
    print("\nThe same log gives durability, crash recovery, replicas, point-in-time")
    print("recovery (base backup + archived WAL) and change data capture (logical decoding).")


if __name__ == "__main__":
    main()
