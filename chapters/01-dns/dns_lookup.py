#!/usr/bin/env python3
"""DNS in two parts.

1. A real lookup with socket.getaddrinfo (uses your OS resolver; skipped
   gracefully if there is no network).
2. A toy recursive resolver that walks root -> TLD -> authoritative and keeps
   answers in a TTL cache, using a fake clock so it runs instantly.

Run: python3 dns_lookup.py
"""
import socket

# --------------------------------------------------------------------------
# Part 1: real lookup
# --------------------------------------------------------------------------

def real_lookup(name):
    print(f"== Part 1: real lookup of {name} via socket.getaddrinfo ==")
    try:
        socket.setdefaulttimeout(2)
        infos = socket.getaddrinfo(name, 443, proto=socket.IPPROTO_TCP)
        seen = set()
        for family, _, _, _, sockaddr in infos:
            ip = sockaddr[0]
            if ip in seen:
                continue
            seen.add(ip)
            kind = "AAAA (IPv6)" if family == socket.AF_INET6 else "A (IPv4)"
            print(f"  {kind:12} {ip}")
    except OSError as exc:
        print(f"  lookup failed (offline sandbox?): {exc}")
    # localhost always works, even offline
    print("  localhost ->", sorted({i[4][0] for i in socket.getaddrinfo("localhost", 80)}))
    print()


# --------------------------------------------------------------------------
# Part 2: toy recursive resolution with a TTL cache
# --------------------------------------------------------------------------

# Fake "internet": each server knows either a referral or a final answer.
ROOT = {"com.": ("NS", "a.gtld-servers.example", 172800)}
TLD = {"example.com.": ("NS", "ns1.example.com", 86400)}
AUTH = {
    "shop.example.com.": ("A", "203.0.113.7", 300),
    "www.example.com.": ("CNAME", "shop.example.com.", 3600),
    "api.example.com.": ("A", "203.0.113.20", 60),
}
SERVERS = {"root": ROOT, "a.gtld-servers.example": TLD, "ns1.example.com": AUTH}


class Clock:
    def __init__(self):
        self.now = 0

    def advance(self, seconds):
        self.now += seconds
        print(f"  ... {seconds}s pass (t={self.now}s)")


class Resolver:
    def __init__(self, clock):
        self.clock = clock
        self.cache = {}  # name -> (type, value, expires_at)
        self.upstream_queries = 0
        self.referrals = {}  # zone suffix -> (name server, expires_at)

    def _cache_get(self, name):
        hit = self.cache.get(name)
        if hit and hit[2] > self.clock.now:
            return hit
        if hit:
            print(f"    cache entry for {name} expired (TTL ran out)")
            del self.cache[name]
        return None

    def _ask(self, server, name):
        self.upstream_queries += 1
        zone = SERVERS[server]
        # Find the most specific record that is a suffix of the name.
        for key in sorted(zone, key=len, reverse=True):
            if name.endswith(key):
                return zone[key]
        raise LookupError(f"NXDOMAIN {name}")

    def _closest_server(self, name):
        best, best_len = "root", 0
        for zone, (server, expires) in self.referrals.items():
            if expires > self.clock.now and name.endswith(zone) and len(zone) > best_len:
                best, best_len = server, len(zone)
        return best

    def resolve(self, name, depth=0):
        name = name if name.endswith(".") else name + "."
        pad = "    " + "  " * depth
        cached = self._cache_get(name)
        if cached:
            left = cached[2] - self.clock.now
            print(f"{pad}{name} -> {cached[1]} ({cached[0]}, cache HIT, {left}s left)")
            if cached[0] == "CNAME":
                return self.resolve(cached[1], depth + 1)
            return cached[1]

        server = self._closest_server(name)
        print(f"{pad}{name}: cache miss, starting at {server}")
        while True:
            rtype, value, ttl = self._ask(server, name)
            print(f"{pad}  ask {server:24} -> {rtype} {value} (ttl {ttl})")
            if rtype == "NS":
                # Remember the referral too, so next time we skip the upper levels.
                zone = [k for k in SERVERS[server] if name.endswith(k)][0]
                self.referrals[zone] = (value, self.clock.now + ttl)
                server = value  # referral: go one level down
                continue
            self.cache[name] = (rtype, value, self.clock.now + ttl)
            if rtype == "CNAME":
                return self.resolve(value, depth + 1)
            return value


def toy_demo():
    print("== Part 2: toy recursive resolver with TTL cache ==")
    clock = Clock()
    r = Resolver(clock)

    print("First lookup walks root -> .com -> example.com:")
    print("  answer:", r.resolve("shop.example.com"))
    print("Second lookup a moment later is served from cache:")
    clock.advance(10)
    print("  answer:", r.resolve("shop.example.com"))
    print("A CNAME is followed to its target. The resolver already knows the")
    print("example.com name servers (cached referral), so it skips root and .com:")
    print("  answer:", r.resolve("www.example.com"))
    clock.advance(300)
    print("After the 300s TTL, shop.example.com must be fetched again:")
    print("  answer:", r.resolve("shop.example.com"))
    print(f"Upstream queries made in total: {r.upstream_queries}")
    print()
    print("Lesson: the TTL decides how long a change (or a failover) takes to reach")
    print("users. Lower it days before a migration, raise it again afterwards.")


if __name__ == "__main__":
    real_lookup("example.com")
    toy_demo()
