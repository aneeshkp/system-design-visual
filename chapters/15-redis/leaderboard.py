#!/usr/bin/env python3
"""A sorted-set leaderboard, the way you would build it with Redis ZSETs.

Redis keeps a sorted set as a hash (member -> score) plus a skip list ordered
by score, so ZADD, ZINCRBY and ZRANK are O(log N) and reading the top N is
O(log N + N). Here a dict plus a sorted list (bisect) plays the same role.

Redis commands used in a real app:
    ZINCRBY lb:2026-12 50 nina           add points
    ZRANGE  lb:2026-12 0 9 REV WITHSCORES top 10
    ZREVRANK lb:2026-12 nina             my rank (0-based)
    ZSCORE  lb:2026-12 nina              my score

Run: python3 leaderboard.py
"""
import bisect
import random


class SortedSet:
    def __init__(self):
        self.score = {}     # member -> score
        self.order = []     # sorted list of (score, member)

    def zincrby(self, member, delta):
        old = self.score.get(member)
        if old is not None:
            i = bisect.bisect_left(self.order, (old, member))
            self.order.pop(i)
        new = (old or 0) + delta
        self.score[member] = new
        bisect.insort(self.order, (new, member))
        return new

    def zrevrange(self, start, stop):
        """Highest scores first, like ZRANGE key start stop REV WITHSCORES."""
        n = len(self.order)
        out = []
        for i in range(start, min(stop, n - 1) + 1):
            s, m = self.order[n - 1 - i]
            out.append((m, s))
        return out

    def zrevrank(self, member):
        s = self.score.get(member)
        if s is None:
            return None
        i = bisect.bisect_left(self.order, (s, member))
        return len(self.order) - 1 - i

    def zcard(self):
        return len(self.order)


def main():
    lb = SortedSet()
    rng = random.Random(3)
    players = [f"player{i:04d}" for i in range(5000)] + ["nina", "sam", "li"]
    for _ in range(50000):
        lb.zincrby(rng.choice(players), rng.randint(1, 20))
    lb.zincrby("nina", 900)
    lb.zincrby("sam", 700)
    lb.zincrby("li", 650)

    print(f"{lb.zcard():,} players on the board\n")
    print("Top 5 (ZRANGE lb 0 4 REV WITHSCORES):")
    for rank, (m, s) in enumerate(lb.zrevrange(0, 4), 1):
        print(f"  {rank}. {m:10s} {s:5d}")

    r = lb.zrevrank("player0042")
    print(f"\nplayer0042 is rank {r + 1} (ZREVRANK returns {r}, it counts from 0)")
    print("Players around them (ZRANGE lb r-2 r+2 REV):")
    for i, (m, s) in enumerate(lb.zrevrange(max(r - 2, 0), r + 2), max(r - 2, 0) + 1):
        mark = "  <- you" if m == "player0042" else ""
        print(f"  {i:5d}. {m:10s} {s:5d}{mark}")

    print("\nTies: Redis orders members with equal scores by member name, as here.")
    print("Tip: one key per season (lb:2026-12) and EXPIRE old ones, so the set stays small.")


if __name__ == "__main__":
    main()
