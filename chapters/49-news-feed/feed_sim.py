#!/usr/bin/env python3
"""Compare fan-out on write, fan-out on read and the hybrid. Standard library only.

A small social graph with one celebrity. Every store call is counted, so you
can see where each strategy pays: at post time (writes) or at read time (reads).
It also checks that all three build the same feed, and that cursor pagination
does not skip or repeat posts when a new post arrives between pages.

    python3 feed_sim.py
    python3 feed_sim.py --users 20000 --follows 40 --threshold 1000
"""
import argparse
import heapq
import random
from collections import defaultdict

PAGE = 20
KEEP = 500          # entries kept per feed cache, like a capped Redis sorted set


class Store:
    """Counts reads and writes so the strategies can be compared."""

    def __init__(self):
        self.reads = 0
        self.writes = 0


class FeedCache(Store):
    """user -> list of (score, post_id), newest first. Stands in for Redis ZSETs:
    ZADD feed:{user} score post_id, then ZREMRANGEBYRANK to cap the size."""

    def __init__(self):
        super().__init__()
        self.feeds = defaultdict(list)

    def add(self, user, score, post_id):
        self.writes += 1
        f = self.feeds[user]
        f.append((score, post_id))
        f.sort(reverse=True)
        del f[KEEP:]

    def top(self, user, n):
        self.reads += 1
        return self.feeds[user][:n]


class Timelines(Store):
    """author -> their own posts, newest first (the posts table, by author)."""

    def __init__(self):
        super().__init__()
        self.by_author = defaultdict(list)

    def add(self, author, score, post_id):
        self.writes += 1
        self.by_author[author].insert(0, (score, post_id))

    def recent(self, author, n):
        self.reads += 1
        return self.by_author[author][:n]


def build_graph(users, follows, celeb_share, seed=7):
    rnd = random.Random(seed)
    celeb = 0
    following = defaultdict(set)
    for u in range(1, users):
        following[u].update(rnd.sample(range(1, users), follows))
        following[u].discard(u)
        if rnd.random() < celeb_share:
            following[u].add(celeb)
    followers = defaultdict(set)
    for u, fs in following.items():
        for f in fs:
            followers[f].add(u)
    return celeb, following, followers


class Strategy:
    def __init__(self, name, following, followers, threshold):
        self.name = name
        self.following, self.followers = following, followers
        self.threshold = threshold      # push only for authors with fewer followers than this
        self.cache, self.timelines = FeedCache(), Timelines()

    def pushes(self, author):
        if self.name == "push":
            return True
        if self.name == "pull":
            return False
        return len(self.followers[author]) < self.threshold

    def post(self, author, score, post_id):
        self.timelines.add(author, score, post_id)
        if self.pushes(author):
            for f in self.followers[author]:
                self.cache.add(f, score, post_id)

    def feed(self, user, n=PAGE, before=None):
        """Top n entries strictly older than the cursor `before` (score, id)."""
        def older(items):
            return [x for x in items if before is None or x < before]
        parts = []
        if self.name != "pull":
            parts.append(older(self.cache.top(user, KEEP)))
        for a in self.following[user]:
            if not self.pushes(a):
                parts.append(older(self.timelines.recent(a, KEEP)))
        return heapq.nlargest(n, (x for p in parts for x in p))


def run(users, follows, celeb_share, posts, celeb_posts, loads_per_user, threshold, seed=7):
    celeb, following, followers = build_graph(users, follows, celeb_share, seed)
    rnd = random.Random(seed + 1)
    events = [(rnd.randrange(1, users), False) for _ in range(posts)]
    events += [(celeb, True) for _ in range(celeb_posts)]
    rnd.shuffle(events)
    strategies = [Strategy(n, following, followers, threshold) for n in ("push", "pull", "hybrid")]
    for i, (author, _) in enumerate(events, start=1):
        for s in strategies:
            s.post(author, score=i, post_id=f"p{i}")
    results = {}
    for s in strategies:
        w0 = s.cache.writes + s.timelines.writes
        r0 = s.cache.reads + s.timelines.reads
        for _ in range(loads_per_user):
            for u in range(1, users):
                s.feed(u)
        results[s.name] = {
            "feed_writes": s.cache.writes,
            "post_writes": s.timelines.writes,
            "reads": s.cache.reads + s.timelines.reads - r0,
            "writes_total": w0,
        }
    return celeb, following, followers, strategies, results


def self_test():
    celeb, following, followers, strategies, res = run(
        users=3000, follows=30, celeb_share=0.9, posts=600, celeb_posts=3,
        loads_per_user=1, threshold=1000)
    push, pull, hybrid = strategies
    # All three show the same feed.
    for u in (1, 2, 500, 2999):
        assert push.feed(u) == pull.feed(u) == hybrid.feed(u)
    # Push writes once per follower; pull writes no feed entries at all.
    n_celeb = len(followers[celeb])
    assert res["pull"]["feed_writes"] == 0
    assert res["push"]["feed_writes"] > res["hybrid"]["feed_writes"]
    assert res["push"]["feed_writes"] - res["hybrid"]["feed_writes"] == 3 * n_celeb
    # Pull pays at read time: one timeline read per followee.
    assert res["pull"]["reads"] == sum(len(following[u]) for u in range(1, 3000))
    assert res["push"]["reads"] == 2999
    assert res["push"]["reads"] < res["hybrid"]["reads"] < res["pull"]["reads"]

    # Cursor pagination: a new post between pages does not shift page 2.
    u = 1
    page1 = hybrid.feed(u)
    cursor = page1[-1]
    hybrid.post(next(iter(following[u])), score=10_000, post_id="p-new")
    page2 = hybrid.feed(u, before=cursor)
    assert not set(page1) & set(page2)
    full = hybrid.feed(u, n=1000)
    assert [x for x in full if x[1] != "p-new"][:len(page1) + len(page2)] == page1 + page2
    return res, n_celeb


def numbers(posts_m, followers, dau_m, loads, celeb_followers, worker_rate, keep, bytes_per_entry):
    fanout = posts_m * 1e6 * followers
    return {
        "fanout_per_day": fanout,
        "fanout_per_s": fanout / 86_400,
        "feed_loads_per_s": dau_m * 1e6 * loads / 86_400,
        "pull_reads_per_s": dau_m * 1e6 * loads / 86_400 * followers,
        "celeb_seconds": celeb_followers / worker_rate,
        "cache_tb": dau_m * 1e6 * keep * bytes_per_entry / 1e12,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--users", type=int, default=5000)
    p.add_argument("--follows", type=int, default=30, help="accounts each user follows (plus maybe the celebrity)")
    p.add_argument("--celeb-share", type=float, default=0.9, help="share of users who follow the celebrity")
    p.add_argument("--posts", type=int, default=1000, help="posts by normal users")
    p.add_argument("--celeb-posts", type=int, default=3)
    p.add_argument("--loads", type=int, default=2, help="feed loads per user")
    p.add_argument("--threshold", type=int, default=1000, help="hybrid: no push for authors with this many followers")
    a = p.parse_args()

    res, n_celeb = self_test()
    print("Self-test passed: all three strategies build the same feed, and cursors do not skip or repeat.")

    celeb, following, followers, _, res = run(a.users, a.follows, a.celeb_share, a.posts,
                                               a.celeb_posts, a.loads, a.threshold)
    print(f"\nGraph: {a.users:,} users, each follows {a.follows}; the celebrity has {len(followers[celeb]):,} followers.")
    print(f"Posts: {a.posts:,} by normal users, {a.celeb_posts} by the celebrity. Feed loads: {a.loads} per user.\n")
    print(f"{'strategy':<8} {'feed writes':>12} {'reads on load':>14}   where the cost lands")
    notes = {"push": "at post time; one celebrity post = one write per follower",
             "pull": "at read time; one timeline read per account followed",
             "hybrid": "push for most, pull only the few celebrities followed"}
    for name in ("push", "pull", "hybrid"):
        r = res[name]
        print(f"{name:<8} {r['feed_writes']:>12,} {r['reads']:>14,}   {notes[name]}")
    print(f"\nOne celebrity post under push costs {len(followers[celeb]):,} feed writes on its own.")

    n = numbers(50, 200, 200, 10, 50e6, 1e6, 500, 16)
    print("\nBack-of-envelope (README numbers)")
    print(f"  Fan-out writes a day     {n['fanout_per_day'] / 1e9:,.0f} billion = 50M posts × 200 followers")
    print(f"  Fan-out writes a second  {n['fanout_per_s']:,.0f}")
    print(f"  Feed loads a second      {n['feed_loads_per_s']:,.0f}   = 200M users × 10 ÷ 86,400")
    print(f"  Pull reads a second      {n['pull_reads_per_s']:,.0f}   = loads × 200 followees")
    print(f"  One 50M-follower post    {n['celeb_seconds']:,.0f} s of fan-out at 1M writes a second")
    print(f"  Feed cache, raw          {n['cache_tb']:,.1f} TB = 200M × 500 entries × 16 B")
    assert n["fanout_per_day"] == 1e10 and round(n["fanout_per_s"]) == 115_741
    assert round(n["feed_loads_per_s"]) == 23_148 and n["celeb_seconds"] == 50
    assert abs(n["cache_tb"] - 1.6) < 1e-9


if __name__ == "__main__":
    main()
