#!/usr/bin/env python3
"""A toy CDN: two edge locations in front of one origin.

Shows cache misses and hits, Cache-Control max-age expiry, why personal
responses (Cache-Control: private) are never stored at the edge, and why
content-hashed file names beat purging on deploy.

Run: python3 cdn_sim.py
"""
import hashlib


class Origin:
    def __init__(self):
        self.files = {}
        self.requests = 0

    def publish(self, logical_name, body, max_age):
        """Store a file under a content-hashed name, like a build tool would."""
        digest = hashlib.sha256(body.encode()).hexdigest()[:8]
        stem, ext = logical_name.rsplit(".", 1)
        name = f"/{stem}.{digest}.{ext}"
        self.files[name] = (body, f"public, max-age={max_age}")
        return name

    def get(self, path):
        self.requests += 1
        if path.startswith("/api/cart"):
            return 200, "cart for this user", "private, no-store"
        if path not in self.files:
            return 404, "not found", "public, max-age=10"
        body, cc = self.files[path]
        return 200, body, cc


def parse_max_age(cache_control):
    if "private" in cache_control or "no-store" in cache_control:
        return None
    for part in cache_control.split(","):
        part = part.strip()
        if part.startswith("s-maxage="):  # shared caches prefer s-maxage
            return int(part.split("=")[1])
    for part in cache_control.split(","):
        part = part.strip()
        if part.startswith("max-age="):
            return int(part.split("=")[1])
    return None


class Edge:
    def __init__(self, name, origin):
        self.name = name
        self.origin = origin
        self.cache = {}  # cache key -> (status, body, expires_at)
        self.hits = 0
        self.misses = 0

    def get(self, path, now):
        key = path  # real CDNs let you add selected headers/cookies/query to the key
        entry = self.cache.get(key)
        if entry and entry[2] > now:
            self.hits += 1
            return "HIT ", entry[0]
        state = "EXPIRED" if entry else "MISS"
        self.misses += 1
        status, body, cc = self.origin.get(path)
        ttl = parse_max_age(cc)
        if ttl:
            self.cache[key] = (status, body, now + ttl)
        else:
            state = "PASS"  # not cacheable, forwarded every time
        return state.ljust(4), status

    def ratio(self):
        total = self.hits + self.misses
        return self.hits / total if total else 0.0


def main():
    origin = Origin()
    app_v1 = origin.publish("app.js", "console.log('v1')", max_age=31536000)
    logo = origin.publish("logo.png", "PNGDATA", max_age=86400)
    print(f"Origin published {app_v1} and {logo} (hashed names, long max-age)\n")

    eu = Edge("edge-eu", origin)
    us = Edge("edge-us", origin)

    def req(edge, user, path, t):
        state, status = edge.get(path, t)
        print(f"t={t:>6}s  {user:7} -> {edge.name}  GET {path:24} {state} {status}")

    print("1) First request per region misses, the rest hit:")
    req(eu, "alice", app_v1, 0)
    req(eu, "bob", app_v1, 5)
    req(eu, "carol", app_v1, 9)
    req(us, "dave", app_v1, 12)   # another edge has its own cache
    req(us, "erin", app_v1, 15)

    print("\n2) Personal API responses are marked private and always go to origin:")
    req(eu, "alice", "/api/cart", 20)
    req(eu, "bob", "/api/cart", 21)

    print("\n3) max-age expiry: logo has max-age=86400 (one day):")
    req(eu, "alice", logo, 30)
    req(eu, "bob", logo, 3600)
    req(eu, "carol", logo, 86431)  # after a day, edge must revalidate/refetch

    print("\n4) Deploy v2. New content -> new hashed name -> new cache key, no purge:")
    app_v2 = origin.publish("app.js", "console.log('v2')", max_age=31536000)
    req(eu, "alice", app_v2, 90000)
    req(eu, "bob", app_v2, 90001)
    req(eu, "carol", app_v1, 90002)  # old pages still get v1 consistently

    print("\nResults")
    for e in (eu, us):
        print(f"  {e.name}: hits={e.hits} misses/pass={e.misses} hit ratio={e.ratio():.0%}")
    print(f"  origin requests: {origin.requests}")
    print("\nLesson: hit ratio is the key CDN metric. Hash file names so deploys")
    print("never need a purge, and keep the cache key small (no cookies on static files).")


if __name__ == "__main__":
    main()
