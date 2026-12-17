# Database indexes

## In one minute

An index is a separate, sorted data structure (usually a B-tree) that maps column values to the rows that hold them, like the index at the back of a book. Without one, finding a row by email means reading every row: a full table scan. With one, the database walks a few levels of the tree and jumps straight to the row, turning a million-row search into a handful of page reads. The price is paid on every write, because each insert, update and delete must also update every index, and indexes take disk and memory.

## How it works

1. No index: the database reads every row to find one email. That's a full table scan.
2. With a B-tree index on `email`, it starts at the root page and picks a branch by comparing keys.
3. `n` comes after `m`, so it follows the right branch, then down to a leaf page.
4. The leaf points straight at the row: about 3 page reads instead of a million.
5. The cost: every insert and update must also update this tree.

`index_demo.py` loads 200,000 rows into an in-memory SQLite database, times a lookup before and after `CREATE INDEX` (thousands of times faster), prints `EXPLAIN QUERY PLAN` (`SCAN` vs `SEARCH ... USING INDEX`), demonstrates the composite-index leftmost-prefix rule, covering indexes, an index-defeating function, and the write cost of extra indexes.

## Key terms

- **B-tree / B+tree**: balanced tree with high fan-out; serves equality, range (`BETWEEN`, `<`) and `ORDER BY`. The default in PostgreSQL, MySQL InnoDB and SQLite.
- **Hash index**: equality only. **GIN / GiST** (PostgreSQL): full-text, JSONB, geometric. **LSM trees**: write-optimised storage (Cassandra, RocksDB).
- **Primary / clustered index**: rows are stored in key order (InnoDB, SQLite rowid tables). **Secondary index**: points to the primary key or row location.
- **Composite index**: on several columns, ordered left to right. Usable for any leftmost prefix.
- **Covering index**: contains every column a query needs (PostgreSQL `INCLUDE`), so the table isn't read.
- **Selectivity / cardinality**: how many rows a value matches. Indexes help most on selective predicates.
- **Partial index**: only rows matching a condition (`WHERE deleted_at IS NULL`).
- **Query planner / EXPLAIN (ANALYZE)**: shows whether an index is used and estimated vs actual rows.
- **DynamoDB**: partition key (+ sort key) is the primary index; GSIs and LSIs are alternate access paths with their own keys.

## Trade-offs and pitfalls

- Every index slows writes and uses storage and buffer-cache memory. Drop unused ones (`pg_stat_user_indexes`).
- **Column order matters** in composite indexes: put equality columns first, then range/sort columns. `(last_name, first_name)` helps `WHERE last_name = ?` but not `WHERE first_name = ?`.
- Functions, implicit casts and leading wildcards (`LIKE '%foo'`) defeat B-tree indexes. Use expression indexes or normalised columns.
- Low-selectivity columns (booleans, status with 3 values) rarely benefit, unless combined or partial.
- Building an index on a big live table can lock writes. Use `CREATE INDEX CONCURRENTLY` (PostgreSQL) or online DDL (MySQL), or tools like gh-ost/pt-osc.
- Planners rely on statistics; stale stats cause bad plans. `ANALYZE` after bulk loads.
- ORMs can hide N+1 queries and unindexed foreign keys. Index foreign key columns used in joins.

## Interview questions

1. **A query that used to take 5 ms now takes 2 seconds. How do you investigate?**
   Run `EXPLAIN ANALYZE` to see the plan and actual row counts: look for sequential scans, a changed index choice or bad estimates. Check whether data grew past a tipping point, statistics are stale, an index was dropped, or the query changed (a function on a column, a type mismatch). Check slow query logs and Performance Insights on RDS/Aurora for locks or I/O waits.

2. **You have an index on `(customer_id, created_at)`. Which of these queries use it?**
   `WHERE customer_id = ?` yes (leftmost prefix). `WHERE customer_id = ? AND created_at > ?` yes, ideal: equality then range. `WHERE customer_id = ? ORDER BY created_at DESC LIMIT 20` yes, and avoids a sort. `WHERE created_at > ?` alone generally no, because `created_at` isn't the leftmost column (some engines can do a skip scan, but don't rely on it).

3. **Why not just index every column?**
   Each index must be maintained on every write, so write throughput drops and write latency rises; they consume disk and, more importantly, memory in the buffer pool, evicting useful data. Many would never be used because the planner prefers composite indexes matching real access patterns. Start from the queries and index for them.

4. **How does indexing differ in DynamoDB compared with a relational database?**
   DynamoDB only supports efficient queries on the table's primary key (partition key, optionally sort key) and on secondary indexes you define up front: GSIs (any keys, eventually consistent, own throughput) and LSIs (same partition key, different sort key, defined at creation). You design keys from access patterns first, often with single-table design and composite sort keys, and anything else is a Scan.

5. **What is a covering index and when is it worth it?**
   An index that contains every column the query reads, so the database answers from the index without touching the table (an "index-only scan"). It's worth it for very hot, read-heavy queries that select a few columns, at the cost of a larger index and more write work. PostgreSQL's `INCLUDE` lets you add non-key columns just for coverage.

## Try it

```bash
cd chapters/16-indexes
python3 index_demo.py

# Poke at it yourself with the sqlite3 CLI, if installed:
sqlite3 :memory: <<'SQL'
CREATE TABLE t(id INTEGER PRIMARY KEY, email TEXT, last TEXT, first TEXT);
EXPLAIN QUERY PLAN SELECT * FROM t WHERE email = 'a@example.com';
CREATE INDEX t_email ON t(email);
EXPLAIN QUERY PLAN SELECT * FROM t WHERE email = 'a@example.com';
SQL

# PostgreSQL equivalent (placeholder table):
# EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM users WHERE email = 'a@example.com';
# CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
```

## Further reading

- SQLite, The Query Optimizer Overview and query planning: https://www.sqlite.org/queryplanner.html
- SQLite, EXPLAIN QUERY PLAN: https://www.sqlite.org/eqp.html
- PostgreSQL documentation, Indexes: https://www.postgresql.org/docs/current/indexes.html
- Use The Index, Luke (SQL indexing guide): https://use-the-index-luke.com/
