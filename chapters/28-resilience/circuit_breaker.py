#!/usr/bin/env python3
"""Timeouts, retries with exponential backoff + full jitter, and a circuit breaker.

Simulates Checkout calling a flaky Payments dependency. Uses a fake clock so the
whole run finishes instantly and the output is the same every time (seeded RNG).

Run:  python3 circuit_breaker.py
"""
import random

RNG = random.Random(42)


class FakeClock:
    """Simulated time in seconds. sleep() just moves the clock forward."""

    def __init__(self) -> None:
        self.now = 0.0

    def sleep(self, seconds: float) -> None:
        self.now += seconds


CLOCK = FakeClock()


class TimeoutError_(Exception):
    pass


class CircuitOpenError(Exception):
    pass


class FlakyPayments:
    """A dependency whose health changes over (simulated) time."""

    def __init__(self) -> None:
        # (start, end, mode): healthy, slow (times out) or erroring
        self.schedule = [(0, 5, "healthy"), (5, 25, "slow"), (25, 1e9, "healthy")]

    def mode(self) -> str:
        for start, end, mode in self.schedule:
            if start <= CLOCK.now < end:
                return mode
        return "healthy"

    def charge(self, timeout: float) -> str:
        mode = self.mode()
        if mode == "healthy":
            latency = RNG.uniform(0.02, 0.08)
            if RNG.random() < 0.05:  # occasional transient error even when healthy
                CLOCK.sleep(latency)
                raise ConnectionError("transient 503")
        else:
            latency = RNG.uniform(3.0, 6.0)  # far beyond our timeout
        if latency > timeout:
            CLOCK.sleep(timeout)              # we only wait as long as the timeout
            raise TimeoutError_(f"no answer in {timeout}s")
        CLOCK.sleep(latency)
        return "charged"


class CircuitBreaker:
    """closed -> (N consecutive failures) -> open -> (cool-down) -> half-open
    half-open -> (probe succeeds) -> closed, (probe fails) -> open"""

    def __init__(self, failure_threshold: int = 5, cooldown: float = 10.0,
                 half_open_max_calls: int = 1) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown = cooldown
        self.half_open_max_calls = half_open_max_calls
        self.state = "closed"
        self.failures = 0
        self.opened_at = 0.0
        self.half_open_in_flight = 0

    def _transition(self, new_state: str) -> None:
        if new_state != self.state:
            print(f"    [breaker] {self.state} -> {new_state} at t={CLOCK.now:.2f}s")
            self.state = new_state

    def call(self, fn, *args, **kwargs):
        if self.state == "open":
            if CLOCK.now - self.opened_at >= self.cooldown:
                self._transition("half-open")
                self.half_open_in_flight = 0
            else:
                raise CircuitOpenError("circuit open: failing fast")
        if self.state == "half-open":
            if self.half_open_in_flight >= self.half_open_max_calls:
                raise CircuitOpenError("half-open: probe already in flight")
            self.half_open_in_flight += 1
        try:
            result = fn(*args, **kwargs)
        except Exception:
            self._on_failure()
            raise
        self._on_success()
        return result

    def _on_success(self) -> None:
        self.failures = 0
        if self.state == "half-open":
            self._transition("closed")

    def _on_failure(self) -> None:
        self.failures += 1
        if self.state == "half-open" or self.failures >= self.failure_threshold:
            self.opened_at = CLOCK.now
            self._transition("open")


def backoff_full_jitter(attempt: int, base: float = 0.1, cap: float = 2.0) -> float:
    """AWS-style full jitter: sleep = random(0, min(cap, base * 2**attempt))."""
    return RNG.uniform(0, min(cap, base * (2 ** attempt)))


def call_with_retries(breaker: CircuitBreaker, payments: FlakyPayments, *,
                      max_attempts: int = 3, timeout: float = 2.0) -> str:
    """Retries only make sense for idempotent calls. A real charge call would
    send an Idempotency-Key so a retried charge is not applied twice."""
    last_error: Exception | None = None
    for attempt in range(max_attempts):
        try:
            return breaker.call(payments.charge, timeout=timeout)
        except CircuitOpenError as e:
            return f"FAIL FAST ({e})"  # don't retry against an open breaker
        except (TimeoutError_, ConnectionError) as e:
            last_error = e
            if attempt < max_attempts - 1:
                delay = backoff_full_jitter(attempt)
                print(f"    attempt {attempt + 1} failed ({e}); retry in {delay:.3f}s")
                CLOCK.sleep(delay)
    return f"FAILED after {max_attempts} attempts ({last_error})"


def run(use_breaker: bool, verbose: bool) -> dict:
    global CLOCK
    CLOCK.now = 0.0
    RNG.seed(42)
    payments = FlakyPayments()
    # "No breaker" = a breaker that never opens.
    breaker = CircuitBreaker(failure_threshold=5 if use_breaker else 10**9, cooldown=10.0)
    stats = {"ok": 0, "fail_fast": 0, "failed": 0, "caller_seconds_on_failures": 0.0}
    request = 0
    next_arrival = 0.0
    while next_arrival < 45:
        request += 1
        CLOCK.now = max(CLOCK.now, next_arrival)
        started = CLOCK.now
        if verbose:
            print(f"req {request:>3} t={started:6.2f}s breaker={breaker.state:<9} payments={payments.mode()}")
        result = call_with_retries(breaker, payments) if verbose else _quiet(call_with_retries, breaker, payments)
        took = CLOCK.now - started
        if verbose:
            print(f"    -> {result}  ({took * 1000:.0f} ms)")
        if result == "charged":
            stats["ok"] += 1
        elif result.startswith("FAIL FAST") and took < 0.5:
            stats["fail_fast"] += 1
        else:
            stats["failed"] += 1
            stats["caller_seconds_on_failures"] += took
        next_arrival = started + 1.0  # a new customer every second
    stats["requests"] = request
    return stats


def _quiet(fn, *args):
    import contextlib
    import io
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*args)


def main() -> None:
    print("Payments is healthy for t<5s, times out for 5s<=t<25s, then recovers.")
    print("One customer a second. Timeout 2s per call, up to 3 attempts with full-jitter backoff,")
    print("breaker opens after 5 consecutive failures, 10s cool-down, 1 half-open probe.\n")
    with_breaker = run(use_breaker=True, verbose=True)
    without = run(use_breaker=False, verbose=False)

    print("\n=== Summary (45 simulated seconds) ===")
    print(f"{'':36}{'with breaker':>14}{'no breaker':>12}")
    rows = [("requests", "requests"), ("succeeded", "ok"),
            ("failed slowly (waited on timeouts)", "failed"), ("failed fast (~0 ms)", "fail_fast")]
    for label, key in rows:
        print(f"  {label:<34}{with_breaker[key]:>14}{without[key]:>12}")
    print(f"  {'caller seconds burned on failures':<34}"
          f"{with_breaker['caller_seconds_on_failures']:>13.1f}s{without['caller_seconds_on_failures']:>11.1f}s")
    print("\nThis is ONE caller thread: without a breaker it spends the outage waiting, so it")
    print("serves fewer customers in the same 45 seconds.")
    print("Every slow failure holds a thread or connection for ~6s (3 attempts x 2s).")
    print("At real traffic (hundreds per second) that exhausts the caller's pool: a cascading failure.")
    print("The breaker turns those into instant failures, so checkout can show a fallback instead.")


if __name__ == "__main__":
    main()
