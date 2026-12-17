#!/usr/bin/env python3
"""Rate limiting: token bucket vs fixed window vs sliding window.

Uses a fake clock so the demo is instant and repeatable.

Run: python3 token_bucket.py
"""
import math
from collections import deque


class TokenBucket:
    """Capacity = max burst. Refills at `rate` tokens per second."""

    def __init__(self, capacity, rate):
        self.capacity = capacity
        self.rate = rate
        self.tokens = float(capacity)
        self.last = 0.0

    def allow(self, now):
        # Refill lazily based on elapsed time: no background timer needed.
        self.tokens = min(self.capacity, self.tokens + (now - self.last) * self.rate)
        self.last = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True, 0
        retry_after = math.ceil((1 - self.tokens) / self.rate)
        return False, retry_after


class FixedWindow:
    def __init__(self, limit, window):
        self.limit, self.window = limit, window
        self.current_window = None
        self.count = 0

    def allow(self, now):
        w = int(now // self.window)
        if w != self.current_window:
            self.current_window, self.count = w, 0
        if self.count < self.limit:
            self.count += 1
            return True, 0
        return False, math.ceil((w + 1) * self.window - now)


class SlidingWindowLog:
    """Exact sliding window: keep timestamps of recent requests."""

    def __init__(self, limit, window):
        self.limit, self.window = limit, window
        self.log = deque()

    def allow(self, now):
        while self.log and self.log[0] <= now - self.window:
            self.log.popleft()
        if len(self.log) < self.limit:
            self.log.append(now)
            return True, 0
        return False, math.ceil(self.log[0] + self.window - now)


def show(limiter, times, label):
    print(f"--- {label} ---")
    allowed = 0
    for t in times:
        ok, retry = limiter.allow(t)
        allowed += ok
        extra = f"  tokens left={limiter.tokens:.1f}" if isinstance(limiter, TokenBucket) else ""
        verdict = "200 OK" if ok else f"429 Too Many Requests, Retry-After: {retry}"
        print(f"  t={t:5.1f}s  {verdict}{extra}")
    print(f"  allowed {allowed} of {len(times)}\n")


def main():
    print("Scenario A: a burst of 5 requests, then a pause, then 2 more.")
    print("Token bucket: capacity 3, refill 1 token/second.\n")
    burst = [0.0, 0.1, 0.2, 0.3, 0.4, 1.5, 3.5]
    show(TokenBucket(capacity=3, rate=1), burst, "Token bucket (3 burst, 1/s)")

    print("Scenario B: the fixed-window edge problem.")
    print("Limit 5 per 10s. A client sends 5 at t=9.5 and 5 at t=10.1.")
    edge = [9.5, 9.6, 9.7, 9.8, 9.9, 10.1, 10.2, 10.3, 10.4, 10.5]
    show(FixedWindow(limit=5, window=10), edge, "Fixed window (5 per 10s)")
    show(SlidingWindowLog(limit=5, window=10), edge, "Sliding window log (5 per 10s)")

    print("Fixed window let 10 requests through in under one second, double the")
    print("intended rate, because the counter reset at t=10. The sliding window")
    print("looks back a full 10s from every request, so it holds the line.")
    print("Sliding window *counter* (weighted average of two fixed windows) gets")
    print("close to this with O(1) memory; it's what many gateways use.\n")
    print("In production the state lives in Redis so every gateway instance shares")
    print("it; see redis_token_bucket.lua for an atomic version.")


if __name__ == "__main__":
    main()
