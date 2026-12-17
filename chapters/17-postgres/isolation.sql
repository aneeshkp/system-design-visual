-- Isolation levels, row locks and MVCC in PostgreSQL.
-- Use a throwaway local database. Open two psql sessions, A and B, and run the
-- numbered blocks in order, switching sessions where it says.
--   psql -h localhost -U postgres -d scratch

-- Setup (either session)
DROP TABLE IF EXISTS accounts, doctors;
CREATE TABLE accounts (id int PRIMARY KEY, bal int NOT NULL);
INSERT INTO accounts VALUES (1, 100);
CREATE TABLE doctors (name text PRIMARY KEY, on_call boolean NOT NULL);
INSERT INTO doctors VALUES ('alice', true), ('bob', true);
SHOW default_transaction_isolation;          -- read committed

-------------------------------------------------------------------------------
-- 1. Non-repeatable read under READ COMMITTED
-------------------------------------------------------------------------------
-- A:
BEGIN;
SELECT bal FROM accounts WHERE id = 1;       -- 100
-- B:
UPDATE accounts SET bal = 80 WHERE id = 1;   -- autocommits
-- A:
SELECT bal FROM accounts WHERE id = 1;       -- 80: each statement gets a new snapshot
COMMIT;

-------------------------------------------------------------------------------
-- 2. The same under REPEATABLE READ
-------------------------------------------------------------------------------
-- A:
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT bal FROM accounts WHERE id = 1;       -- 80
-- B:
UPDATE accounts SET bal = 60 WHERE id = 1;
-- A:
SELECT bal FROM accounts WHERE id = 1;       -- still 80: one snapshot for the whole transaction
UPDATE accounts SET bal = bal - 10 WHERE id = 1;
-- ERROR: could not serialize access due to concurrent update
ROLLBACK;                                    -- the application retries the whole transaction

-------------------------------------------------------------------------------
-- 3. Lost update, and SELECT ... FOR UPDATE
-------------------------------------------------------------------------------
UPDATE accounts SET bal = 100 WHERE id = 1;
-- A:
BEGIN;
SELECT bal FROM accounts WHERE id = 1 FOR UPDATE;   -- 100, row now locked by A
-- B:
BEGIN;
SELECT bal FROM accounts WHERE id = 1 FOR UPDATE;   -- waits here...
-- A:
UPDATE accounts SET bal = 50 WHERE id = 1;          -- app computed 100 - 50
COMMIT;
-- B: (its SELECT now returns 50, the newest value)
UPDATE accounts SET bal = 0 WHERE id = 1;           -- app computed 50 - 50
COMMIT;
-- Without FOR UPDATE both would have read 100 and the final balance would be 50.
-- Even simpler: UPDATE accounts SET bal = bal - 50 WHERE id = 1 AND bal >= 50;
-- Job queues: SELECT ... ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED lets workers grab different rows.

-------------------------------------------------------------------------------
-- 4. Write skew: REPEATABLE READ allows it, SERIALIZABLE does not
-------------------------------------------------------------------------------
-- A:
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT count(*) FROM doctors WHERE on_call;          -- 2, so Alice may leave
-- B:
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT count(*) FROM doctors WHERE on_call;          -- 2, so Bob may leave
-- A:
UPDATE doctors SET on_call = false WHERE name = 'alice';
-- B:
UPDATE doctors SET on_call = false WHERE name = 'bob';
-- A:
COMMIT;                                              -- succeeds
-- B:
COMMIT;
-- ERROR: could not serialize access due to read/write dependencies among transactions
-- Rerun this block with REPEATABLE READ and both commit, leaving nobody on call.
UPDATE doctors SET on_call = true;

-------------------------------------------------------------------------------
-- 5. MVCC: see row versions and dead tuples
-------------------------------------------------------------------------------
SELECT xmin, xmax, ctid, * FROM accounts;            -- ctid moves on every UPDATE
UPDATE accounts SET bal = bal + 1 WHERE id = 1;
SELECT xmin, xmax, ctid, * FROM accounts;
SELECT n_live_tup, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables WHERE relname = 'accounts';
VACUUM (VERBOSE) accounts;

-- Long-open transactions hold back VACUUM. Find them:
SELECT pid, state, now() - xact_start AS open_for, left(query, 60) AS query
FROM pg_stat_activity
WHERE xact_start IS NOT NULL
ORDER BY xact_start
LIMIT 5;

-------------------------------------------------------------------------------
-- 6. WAL and connections
-------------------------------------------------------------------------------
SELECT pg_current_wal_lsn();                         -- where the WAL is now
SHOW synchronous_commit;                             -- on: COMMIT waits for the WAL flush
SHOW max_connections;                                -- 100 by default
SELECT count(*), state FROM pg_stat_activity GROUP BY state;   -- many idle = use a pooler
