#!/usr/bin/env python3
"""Database indexes with SQLite (in memory, standard library only).

- 200,000 rows, query by email before and after CREATE INDEX
- EXPLAIN QUERY PLAN: SCAN (full table) vs SEARCH ... USING INDEX
- composite index (last_name, first_name): leftmost-prefix rule
- covering index: answering a query from the index alone
- the write cost of extra indexes

Run: python3 index_demo.py
"""
import random
import sqlite3
import string
import time

N = 200_000
random.seed(42)

LAST = ["Lee", "Garcia", "Smith", "Nguyen", "Patel", "Kim", "Silva", "Brown", "Khan", "Ivanov"]
FIRST = ["Ana", "Ben", "Chen", "Dina", "Eli", "Fatima", "Gus", "Hana", "Ivan", "Jo", "Nina", "Omar"]


def rand_word(n=8):
    return "".join(random.choices(string.ascii_lowercase, k=n))


def rows():
    for i in range(N):
        yield (i, f"{rand_word()}{i}@example.com", random.choice(FIRST),
               f"{random.choice(LAST)}{i % 500}", random.randint(18, 90), rand_word(20))


def timed(conn, sql, params=(), repeat=20):
    t = time.perf_counter()
    for _ in range(repeat):
        result = conn.execute(sql, params).fetchall()
    return result, (time.perf_counter() - t) / repeat * 1000


def plan(conn, sql, params=()):
    return "; ".join(r[-1] for r in conn.execute("EXPLAIN QUERY PLAN " + sql, params))


def main():
    conn = sqlite3.connect(":memory:")
    conn.execute("""CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, first_name TEXT,
                    last_name TEXT, age INTEGER, bio TEXT)""")
    t = time.perf_counter()
    conn.executemany("INSERT INTO users VALUES (?,?,?,?,?,?)", rows())
    conn.commit()
    print(f"Inserted {N:,} rows in {time.perf_counter() - t:.2f}s\n")

    target = conn.execute("SELECT email FROM users WHERE id = 123456").fetchone()[0]
    q = "SELECT id, first_name FROM users WHERE email = ?"

    print("1) Lookup by email, no index")
    print("   plan:", plan(conn, q, (target,)))
    _, before = timed(conn, q, (target,), repeat=5)
    print(f"   time: {before:8.3f} ms per query (reads every row)\n")

    t = time.perf_counter()
    conn.execute("CREATE INDEX idx_users_email ON users(email)")
    print(f"2) CREATE INDEX idx_users_email took {(time.perf_counter() - t) * 1000:.0f} ms (one-off sort + B-tree build)")
    print("   plan:", plan(conn, q, (target,)))
    _, after = timed(conn, q, (target,), repeat=200)
    print(f"   time: {after:8.3f} ms per query -> about {before / after:,.0f}x faster\n")

    print("3) Composite index (last_name, first_name) and the leftmost-prefix rule")
    conn.execute("CREATE INDEX idx_users_name ON users(last_name, first_name)")
    cases = [
        ("last_name only        ", "SELECT id, age FROM users WHERE last_name = ?", ("Lee7",)),
        ("last_name + first_name", "SELECT id, age FROM users WHERE last_name = ? AND first_name = ?", ("Lee7", "Nina")),
        ("first_name only       ", "SELECT id, age FROM users WHERE first_name = ?", ("Nina",)),
        ("last_name range + sort", "SELECT id, age FROM users WHERE last_name BETWEEN ? AND ? ORDER BY last_name", ("Kim1", "Kim2")),
    ]
    for label, sql, params in cases:
        _, ms = timed(conn, sql, params, repeat=10)
        print(f"   {label}: {ms:7.3f} ms  | {plan(conn, sql, params)}")
    print("   SEARCH = jump into the B-tree; SCAN = read every row/entry.")
    print("   first_name alone can't SEARCH the index because it isn't the leftmost")
    print("   column. The range query also returns rows already sorted (no sort step).\n")

    print("4) Covering index: every needed column is in the index")
    print("   Above we selected age, which isn't in the index, so each match needed a")
    print("   trip to the table. Select only indexed columns (id is the rowid) instead:")
    sql = "SELECT id, first_name FROM users WHERE last_name = ?"
    print("   plan:", plan(conn, sql, ("Lee7",)))
    print("   'COVERING INDEX' means the table itself is never read.\n")

    print("5) Function on the column defeats the index")
    sql = "SELECT id FROM users WHERE lower(email) = ?"
    print("   plan:", plan(conn, sql, (target,)))
    print("   lower(email) isn't what the index stores, so SQLite must scan it all.")
    print("   Fix: store normalised values, or CREATE INDEX ... ON users(lower(email)).\n")

    print("6) Write cost: insert 20,000 rows with 1 index vs 4 indexes")
    for n_idx in (1, 4):
        c = sqlite3.connect(":memory:")
        c.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT, b TEXT, c INTEGER, d TEXT)")
        extra = ["CREATE INDEX i1 ON t(a)", "CREATE INDEX i2 ON t(b)",
                 "CREATE INDEX i3 ON t(c)", "CREATE INDEX i4 ON t(d)"][:n_idx]
        for stmt in extra:
            c.execute(stmt)
        data = [(i, rand_word(), rand_word(), random.randint(0, 10**6), rand_word()) for i in range(20_000)]
        t = time.perf_counter()
        c.executemany("INSERT INTO t VALUES (?,?,?,?,?)", data)
        c.commit()
        print(f"   {n_idx} secondary index(es): {(time.perf_counter() - t) * 1000:6.0f} ms")
        c.close()
    print("\nTakeaway: index for your access patterns, mind column order, and remember")
    print("every index makes every write a little slower.")


if __name__ == "__main__":
    main()
