#!/usr/bin/env python3
"""Denial-of-wallet controls: a per-user token bucket for requests, a per-request
token cap and a daily spend budget with an alert. Standard library only.

    python3 wallet_guard.py

Prices are example numbers, not any provider's real price list.
"""
from dataclasses import dataclass, field

PRICE_IN, PRICE_OUT = 3.0, 15.0           # example $ per 1M tokens
MAX_INPUT_TOKENS, MAX_OUTPUT_TOKENS = 16_000, 1_000


def cost(tin, tout):
    return (tin * PRICE_IN + tout * PRICE_OUT) / 1e6


@dataclass
class Bucket:
    rate_per_min: float
    burst: float
    tokens: float = None
    last: float = 0.0

    def take(self, now):
        if self.tokens is None:
            self.tokens = self.burst
        self.tokens = min(self.burst, self.tokens + (now - self.last) * self.rate_per_min / 60)
        self.last = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        return False


@dataclass
class WalletGuard:
    rate_per_min: float = 20
    burst: float = 5
    daily_budget: float = 5.0             # $ per user per day
    alert_at: float = 0.8                 # alert at 80% of budget
    buckets: dict = field(default_factory=dict)
    spent: dict = field(default_factory=dict)
    alerts: list = field(default_factory=list)

    def admit(self, user, now, tin, tout_requested):
        if tin > MAX_INPUT_TOKENS:
            return False, "413 prompt too long"
        tout = min(tout_requested, MAX_OUTPUT_TOKENS)            # cap max_tokens on every call
        b = self.buckets.setdefault(user, Bucket(self.rate_per_min, self.burst))
        if not b.take(now):
            return False, "429 rate limited"
        c = cost(tin, tout)    # reserve the worst case up front; a real system refunds the unused part after the call
        if self.spent.get(user, 0) + c > self.daily_budget:
            return False, "402 daily budget reached"
        self.spent[user] = self.spent.get(user, 0) + c
        if self.spent[user] >= self.alert_at * self.daily_budget and user not in self.alerts:
            self.alerts.append(user)
        return True, f"ok (${c:.4f})"


def main():
    g = WalletGuard()
    outcomes = {}
    # An abusive script: 1 request every 0.5 s for 2 hours, each with a long prompt.
    t = 0.0
    while t < 7200:
        ok, why = g.admit("script", t, tin=12_000, tout_requested=4_000)
        outcomes[why.split(" (")[0]] = outcomes.get(why.split(" (")[0], 0) + 1
        t += 0.5
    # A normal user: a few short requests.
    normal = [g.admit("alice", 60.0 * i, tin=1_500, tout_requested=300) for i in range(10)]

    print("Abusive script, 14,400 attempts over 2 hours:")
    for k, v in sorted(outcomes.items(), key=lambda kv: -kv[1]):
        print(f"  {v:6} x {k}")
    print(f"  spent ${g.spent['script']:.2f} of a ${g.daily_budget:.2f} daily budget")
    unguarded = 14_400 * cost(12_000, 4_000)
    print(f"  without any guard it would have spent ${unguarded:,.2f}")
    print(f"Normal user: {sum(ok for ok, _ in normal)}/10 admitted, spent ${g.spent['alice']:.4f}")
    print("Budget alerts raised for:", g.alerts)
    assert g.spent["script"] <= g.daily_budget and all(ok for ok, _ in normal)
    print("\nOK")


if __name__ == "__main__":
    main()
