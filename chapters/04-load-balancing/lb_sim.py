#!/usr/bin/env python3
"""Load balancing algorithms side by side, with health checks.

Simulates three servers handling requests of different cost. Server 2 fails
part way through; health checks take it out of rotation and bring it back.

Compares:
- round robin
- least connections
- consistent hashing (same user -> same server, minimal reshuffle on failure)

Run: python3 lb_sim.py
"""
import bisect
import hashlib
import random

random.seed(7)


def h(key):
    return int(hashlib.md5(key.encode()).hexdigest(), 16)


class Server:
    def __init__(self, name):
        self.name = name
        self.healthy = True
        self.alive = True
        self.fails = 0
        self.active = []  # end times of in-flight requests
        self.served = 0
        self.peak = 0

    def open_conns(self, now):
        self.active = [t for t in self.active if t > now]
        return len(self.active)


class RoundRobin:
    name = "round robin"

    def __init__(self):
        self.i = 0

    def pick(self, servers, key, now):
        pool = [s for s in servers if s.healthy]
        s = pool[self.i % len(pool)]
        self.i += 1
        return s


class LeastConnections:
    name = "least connections"

    def pick(self, servers, key, now):
        pool = [s for s in servers if s.healthy]
        return min(pool, key=lambda s: (s.open_conns(now), s.name))


class ConsistentHash:
    name = "consistent hashing"

    def __init__(self, servers, vnodes=100):
        self.ring = sorted((h(f"{s.name}#{v}"), s) for s in servers for v in range(vnodes))
        self.keys = [k for k, _ in self.ring]

    def pick(self, servers, key, now):
        i = bisect.bisect(self.keys, h(key)) % len(self.ring)
        # walk clockwise to the first healthy server
        for step in range(len(self.ring)):
            s = self.ring[(i + step) % len(self.ring)][1]
            if s.healthy:
                return s
        raise RuntimeError("no healthy servers")


def health_check(servers, now, log):
    for s in servers:
        ok = s.alive
        if ok:
            s.fails = 0
            if not s.healthy:
                s.healthy = True
                log.append(f"t={now:>3} health check: {s.name} passes again, back in rotation")
        else:
            s.fails += 1
            if s.healthy and s.fails >= 2:  # unhealthy threshold = 2 failed checks
                s.healthy = False
                log.append(f"t={now:>3} health check: {s.name} failed 2 checks, removed")


def run(algo_factory, title):
    servers = [Server(f"s{i}") for i in (1, 2, 3)]
    algo = algo_factory(servers)
    users = [f"user{i}" for i in range(30)]
    errors = 0
    log = []
    first_home = {}
    moved = 0
    for now in range(120):
        if now == 40:
            servers[1].alive = False
            log.append(f"t={now:>3} s2 crashes")
        if now == 90:
            servers[1].alive = True
            log.append(f"t={now:>3} s2 restarts")
        if now % 5 == 0:
            health_check(servers, now, log)
        for _ in range(3):  # 3 requests per tick
            user = random.choice(users)
            cost = random.choice([1, 1, 1, 2, 8])  # some requests are much heavier
            s = algo.pick(servers, user, now)
            if not s.alive:
                errors += 1  # sent to a dead server before health checks noticed
                continue
            s.active.append(now + cost)
            s.served += 1
            s.peak = max(s.peak, s.open_conns(now))
            if user not in first_home:
                first_home[user] = s.name
            elif first_home[user] != s.name:
                moved += 1
                first_home[user] = s.name
    print(f"--- {title} ---")
    for line in log:
        print("  " + line)
    print("  requests served: " + ", ".join(f"{s.name}={s.served}" for s in servers))
    print("  peak open connections: " + ", ".join(f"{s.name}={s.peak}" for s in servers))
    print(f"  errors (sent to dead server before it was removed): {errors}")
    print(f"  times a user landed on a different server than before: {moved}")
    print()


def main():
    print("3 servers, 3 requests per tick, request cost varies (1 to 8 ticks).")
    print("s2 crashes at t=40 and comes back at t=90. Health checks every 5 ticks,")
    print("2 failures to mark unhealthy.\n")
    run(lambda s: RoundRobin(), "Round robin")
    random.seed(7)
    run(lambda s: LeastConnections(), "Least connections")
    random.seed(7)
    run(lambda s: ConsistentHash(s), "Consistent hashing on user id")
    print("Takeaways:")
    print("- Health checks shrink, but don't remove, the window where requests hit a")
    print("  dead server. Clients still need timeouts and retries.")
    print("- Least connections adapts when request costs vary (lower, more even peaks).")
    print("  Its trap: a dead server has zero open connections, so it looks like the")
    print("  best choice until health checks remove it (more errors above).")
    print("- Consistent hashing keeps users on the same server (good for caches);")
    print("  when s2 dies only its users move, and they move back when it returns.")


if __name__ == "__main__":
    main()
