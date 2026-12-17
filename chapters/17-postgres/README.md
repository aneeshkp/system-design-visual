# PostgreSQL: transactions, MVCC and WAL

## In one minute

PostgreSQL gives you ACID transactions: a group of changes either all happens or none does (atomicity), constraints hold (consistency), concurrent transactions are kept apart to the degree you choose (isolation), and a committed change survives a crash (durability). Two mechanisms do most of the work. **MVCC** keeps several versions of each row, so readers see a consistent snapshot and never wait for writers; the old versions are cleaned up later by **VACUUM**. The **write-ahead log (WAL)** records every change before the data files change, which gives durability, crash recovery and replication from one log. Each connection is its own server process, so large fleets of app servers need a **connection pooler** such as PgBouncer or RDS Proxy.

## How it works

1. Tx A runs `UPDATE accounts SET bal = 80`. Postgres does not overwrite the row: it writes a new version (`xmin` = A) and marks the old one as replaced (`xmax` = A).
2. Tx B reads at the same time. A has not committed, so B's snapshot still shows version 1. Readers never wait for writers, and nobody sees uncommitted data.
3. A commits. The commit record goes into the WAL and is flushed to disk before A hears `COMMIT`. Data pages are written later, at checkpoints.
4. Under read committed, B's next statement gets a new snapshot and sees 80: a non-repeatable read. Under repeatable read it would still see 100.
5. B and A both use `SELECT ... FOR UPDATE`. B gets the row lock first, so A waits until B updates and commits, then reads the new balance. No update is lost.
6. Version 1 is now dead because no snapshot needs it, and VACUUM frees its space. The same WAL streams to a standby, which replays it.

The files in this folder:

- `mvcc_sim.py`: row versions with xmin and xmax, snapshots, read committed versus repeatable read (non-repeatable reads and phantoms), the lost update and its three fixes, write skew under repeatable read versus serializable, VACUUM blocked by a long transaction, and pool sizing with Little's law.
- `wal_sim.py`: commits that wait for the WAL flush, a crash with data pages behind the log, recovery from the last checkpoint and a standby replaying the same WAL.
- `isolation.sql`: the same experiments against a real PostgreSQL in two psql sessions.

## Key terms

- **Transaction**: `BEGIN ... COMMIT` (or `ROLLBACK`). Every statement outside one runs in its own transaction.
- **Isolation levels in PostgreSQL**:

  | Level | Dirty read | Non-repeatable read | Phantom | Lost update | Write skew |
  |---|---|---|---|---|---|
  | Read committed (default) | no | yes | yes | yes, with read-then-write in the app | yes |
  | Repeatable read | no | no | no in PostgreSQL | no, the second writer gets an error | yes |
  | Serializable | no | no | no | no | no, one transaction gets an error |

  Read uncommitted is accepted but behaves like read committed.
- **Snapshot**: which transactions count as committed for this statement (read committed) or for this whole transaction (repeatable read and serializable).
- **Serialization failure**: SQLSTATE `40001`. Expected under repeatable read and serializable; the application must retry the whole transaction.
- **MVCC**: multiversion concurrency control. Each row version has `xmin` (creator) and `xmax` (the transaction that deleted or replaced it).
- **Dead tuple**: a row version no running or future snapshot can see.
- **VACUUM / autovacuum**: marks dead tuples' space for reuse, updates the visibility map and freezes old transaction ids so the 32-bit counter can wrap around safely. `VACUUM FULL` rewrites the table and takes an exclusive lock.
- **Row locks**: `SELECT ... FOR UPDATE` (and the weaker `FOR NO KEY UPDATE`, `FOR SHARE`). `NOWAIT` fails instead of waiting; `SKIP LOCKED` skips locked rows, which suits job queues.
- **Deadlock**: two transactions each wait for a lock the other holds. Postgres detects it and aborts one. Lock rows in a consistent order.
- **WAL**: the write-ahead log. `synchronous_commit = on` (default) makes `COMMIT` wait for the WAL flush.
- **Checkpoint**: writes dirty pages to the data files so recovery can start from that point.
- **Streaming replication**: standbys receive and replay WAL. Asynchronous by default; synchronous replication waits for a standby too.
- **Logical decoding / logical replication**: turns WAL into row changes, used for change data capture (for example Debezium) and selective replication.
- **PITR**: point-in-time recovery from a base backup plus archived WAL.
- **Connection pooler**: PgBouncer (transaction pooling hands a server connection to a client only for the length of a transaction) or RDS Proxy on AWS.

## Trade-offs and pitfalls

- **Read committed does not protect read-then-write logic.** If the app reads a value, computes and writes it back, two transactions can lose an update. Use a single `UPDATE ... SET x = x - 1`, `SELECT ... FOR UPDATE`, a higher isolation level with retries, or optimistic locking with a version column.
- **Higher isolation means retries.** Repeatable read and serializable raise `40001` errors under contention. Keep transactions short and wrap them in a retry loop.
- **Long transactions hurt everyone.** They hold back VACUUM (bloat), hold locks, and can block schema changes. Set `idle_in_transaction_session_timeout` and watch `pg_stat_activity`.
- **Update-heavy tables bloat.** Every update writes a new version. Tune autovacuum for hot tables, and keep frequently updated columns out of indexes where possible so HOT (heap-only tuple) updates can apply.
- **Transaction id wraparound** is a real outage risk if autovacuum is blocked for a long time on a busy database. Alert on the age of the oldest unfrozen transaction id.
- **Connections are expensive.** Each is a process with its own memory. Hundreds of idle connections from many pods waste memory and slow things down. Pool in front of the database, and size the server pool from Little's law, not from pods × pool size.
- **PgBouncer transaction pooling** breaks session state: session-level prepared statements (in older PgBouncer versions), `SET` without `LOCAL`, advisory locks held across transactions and `LISTEN`. Know what your driver does.
- **Async replicas lag.** A read right after a write can be stale on a replica, and an async failover can lose the last commits.
- **When Postgres is enough**: a large single instance handles a lot of OLTP traffic. Add read replicas for reads, partitioning for very large tables and time-based data, a pooler for connections and a cache for hot reads. Move on, or shard (Citus, application-level sharding, Aurora Limitless, or a distributed SQL database), when writes outgrow one primary, when you need writes in several regions at once, or when the data no longer fits comfortably on one machine.

## Interview questions

1. **Two requests withdraw money from the same account at the same time. How do you stop the balance going negative?**
   Do it in one statement: `UPDATE accounts SET bal = bal - 50 WHERE id = 1 AND bal >= 50` and check the row count. If the logic is more complex, use `SELECT ... FOR UPDATE` inside a transaction so the second request waits and sees the new balance, or run at serializable and retry on `40001`. Add an idempotency key so a retried request does not withdraw twice.

2. **What does MVCC buy you and what does it cost?**
   Readers and writers do not block each other and every statement sees a consistent snapshot. The cost is extra row versions: updates write new rows, tables and indexes bloat, and VACUUM has to run to reclaim space and freeze old transaction ids. Long-open transactions make it worse.

3. **Explain write skew and how to prevent it.**
   Two transactions read the same data, each decides based on it, and each updates a different row, so no row conflict is detected. The on-call doctors example leaves nobody on call. Prevent it with serializable isolation (and retries), by locking the rows you read with `FOR UPDATE`, or with a constraint that makes the invariant a single row or a unique index.

4. **What happens between COMMIT and the data being on disk?**
   The commit record is appended to the WAL and the WAL is flushed (fsync) up to it, then the client gets success. The changed data pages stay in shared buffers and are written later by the background writer and checkpoints. If the server crashes, recovery replays the WAL from the last checkpoint. Standbys apply the same WAL.

5. **Your service runs 50 pods with a pool of 20 connections each and Postgres is struggling. What do you do?**
   That is up to 1,000 server processes. Measure the real need with Little's law (transactions per second × transaction time), put PgBouncer or RDS Proxy in transaction pooling mode in front, shrink per-pod pools and set a server pool of a few times the busy count. Also look for long or idle-in-transaction sessions.

6. **When would you stop scaling Postgres vertically?**
   When write throughput or data size outgrows the largest sensible instance after tuning, indexes, partitioning, caching and moving reads to replicas, or when the product needs multi-region writes. Then shard by a key that keeps most transactions on one shard, or move that workload to a store built for it.

## Try it

```bash
cd chapters/17-postgres
python3 mvcc_sim.py
python3 wal_sim.py

# Against a throwaway local PostgreSQL, if you have one:
#   createdb scratch
#   open two terminals with: psql -d scratch
#   and follow isolation.sql block by block, switching sessions where it says.
```

## Further reading

- Transaction isolation: https://www.postgresql.org/docs/current/transaction-iso.html
- MVCC introduction: https://www.postgresql.org/docs/current/mvcc-intro.html
- Explicit locking: https://www.postgresql.org/docs/current/explicit-locking.html
- Routine vacuuming: https://www.postgresql.org/docs/current/routine-vacuuming.html
- Write-ahead logging: https://www.postgresql.org/docs/current/wal-intro.html
- Streaming replication and high availability: https://www.postgresql.org/docs/current/high-availability.html
- Number of database connections (PostgreSQL wiki): https://wiki.postgresql.org/wiki/Number_Of_Database_Connections
- PgBouncer features and pooling modes: https://www.pgbouncer.org/features.html
- Amazon RDS Proxy: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy.html
