#!/usr/bin/env python3
"""Distributed tracing and RED metrics, simulated with the standard library only.

Three fake services (gateway -> cart -> payments) pass a W3C `traceparent`
header the way OpenTelemetry does:

    traceparent: 00-<32 hex trace id>-<16 hex parent span id>-01
                 ver  trace-id           parent-id            flags (01 = sampled)

Each service starts a span (its own span id, the caller's span id as parent),
records start/end times and status, and "exports" it to an in-memory collector.
At the end we print a span waterfall for one slow trace and RED metrics
(Rate, Errors, Duration) per service.

Uses a simulated clock, so it is instant and deterministic.
Run:  python3 otel_trace_demo.py
"""
import random
import re
from dataclasses import dataclass, field

RNG = random.Random(7)
TRACEPARENT_RE = re.compile(r"^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$")


class SimClock:
    def __init__(self) -> None:
        self.ms = 0.0

    def advance(self, ms: float) -> None:
        self.ms += ms


CLOCK = SimClock()


@dataclass
class Span:
    trace_id: str
    span_id: str
    parent_id: str | None
    service: str
    name: str
    start_ms: float
    end_ms: float = 0.0
    status: str = "OK"
    attributes: dict = field(default_factory=dict)

    @property
    def duration_ms(self) -> float:
        return self.end_ms - self.start_ms


COLLECTOR: list[Span] = []  # stands in for the OpenTelemetry Collector


def new_id(nbytes: int) -> str:
    return "".join(f"{RNG.randrange(256):02x}" for _ in range(nbytes))


def make_traceparent(trace_id: str, span_id: str) -> str:
    return f"00-{trace_id}-{span_id}-01"


def parse_traceparent(header: str | None) -> tuple[str, str] | None:
    if not header:
        return None
    m = TRACEPARENT_RE.match(header)
    return (m.group(1), m.group(2)) if m else None


LOGS: list[dict] = []  # stands in for a log store (Loki, CloudWatch Logs)


def log(span: Span, level: str, msg: str) -> None:
    # Structured log line carrying the trace id: this is how you jump from a
    # trace to its logs.
    LOGS.append({"ts_ms": round(CLOCK.ms), "level": level, "service": span.service,
                 "trace_id": span.trace_id, "span_id": span.span_id, "msg": msg})


def start_span(service: str, name: str, headers: dict) -> Span:
    ctx = parse_traceparent(headers.get("traceparent"))
    if ctx:
        trace_id, parent_id = ctx
    else:
        trace_id, parent_id = new_id(16), None  # edge: start a new trace
    return Span(trace_id, new_id(8), parent_id, service, name, CLOCK.ms)


def end_span(span: Span, status: str = "OK") -> None:
    span.end_ms = CLOCK.ms
    span.status = status
    COLLECTOR.append(span)


# ---- three fake services -------------------------------------------------

def payments(headers: dict, incident: bool) -> int:
    span = start_span("payments", "POST /charge", headers)
    CLOCK.advance(RNG.uniform(5, 15))
    # A slow downstream card processor; during the incident it is much slower.
    db_span = Span(span.trace_id, new_id(8), span.span_id, "payments", "card-processor call", CLOCK.ms)
    slow = incident and RNG.random() < 0.6
    CLOCK.advance(RNG.uniform(250, 400) if slow else RNG.uniform(20, 60))
    failed = incident and RNG.random() < 0.08
    end_span(db_span, "ERROR" if failed else "OK")
    if slow:
        log(span, "WARN", "card processor slow")
    if failed:
        log(span, "ERROR", "card processor returned 502")
        end_span(span, "ERROR")
        return 502
    end_span(span)
    return 200


def cart(headers: dict, incident: bool) -> int:
    span = start_span("cart", "POST /checkout", headers)
    CLOCK.advance(RNG.uniform(20, 45))  # load cart from cache/db
    log(span, "INFO", "cart loaded, calling payments")
    code = payments({"traceparent": make_traceparent(span.trace_id, span.span_id)}, incident)
    CLOCK.advance(RNG.uniform(2, 6))
    end_span(span, "OK" if code < 500 else "ERROR")
    return code


def gateway(incident: bool) -> tuple[str, int]:
    span = start_span("gateway", "POST /api/checkout", {})  # no incoming header: new trace
    CLOCK.advance(RNG.uniform(1, 4))  # auth, routing
    code = cart({"traceparent": make_traceparent(span.trace_id, span.span_id)}, incident)
    CLOCK.advance(RNG.uniform(1, 3))
    end_span(span, "OK" if code < 500 else "ERROR")
    return span.trace_id, code


# ---- reporting -------------------------------------------------------------

def waterfall(trace_id: str) -> None:
    spans = sorted((s for s in COLLECTOR if s.trace_id == trace_id), key=lambda s: s.start_ms)
    t0 = spans[0].start_ms
    total = max(s.end_ms for s in spans) - t0
    by_id = {s.span_id: s for s in spans}

    def depth(s: Span) -> int:
        d = 0
        while s.parent_id and s.parent_id in by_id:
            s = by_id[s.parent_id]
            d += 1
        return d

    width = 50
    print(f"\nTrace {trace_id}  total {total:.0f} ms")
    for s in spans:
        start_col = int((s.start_ms - t0) / total * width)
        length = max(1, int(s.duration_ms / total * width))
        bar = " " * start_col + "#" * length
        label = ("  " * depth(s) + f"{s.service}: {s.name}")[:36]
        flag = " !" if s.status == "ERROR" else ""
        print(f"  {label:<36} |{bar:<{width}}| {s.duration_ms:6.0f} ms{flag}")


def percentile(values: list[float], p: float) -> float:
    vals = sorted(values)
    k = max(0, min(len(vals) - 1, int(round(p / 100 * len(vals) + 0.5)) - 1))
    return vals[k]


def red_metrics(window_seconds: float) -> None:
    print(f"\nRED metrics per service (server spans only, {window_seconds:.0f}s window)")
    print(f"  {'service':<10}{'rate/s':>8}{'errors':>9}{'p50 ms':>9}{'p99 ms':>9}")
    for svc in ("gateway", "cart", "payments"):
        spans = [s for s in COLLECTOR if s.service == svc and s.name.startswith(("POST", "GET"))]
        durs = [s.duration_ms for s in spans]
        errs = sum(1 for s in spans if s.status == "ERROR")
        print(f"  {svc:<10}{len(spans) / window_seconds:>8.1f}{errs / len(spans):>9.1%}"
              f"{percentile(durs, 50):>9.0f}{percentile(durs, 99):>9.0f}")


def main() -> None:
    requests = 400
    window_s = 60.0
    # First half normal, second half the card processor degrades.
    slowest = (None, 0.0)
    for i in range(requests):
        incident = i >= requests // 2
        start = CLOCK.ms
        trace_id, code = gateway(incident)
        took = CLOCK.ms - start
        if incident and took > slowest[1]:
            slowest = (trace_id, took)
        gap = window_s * 1000 / requests  # one request every 150 ms (simplified: sequential)
        CLOCK.advance(max(0.0, gap - took))

    trace_id = slowest[0]
    print("A traceparent header as it travels (from the slowest trace):")
    gw = next(s for s in COLLECTOR if s.trace_id == trace_id and s.service == "gateway")
    ct = next(s for s in COLLECTOR if s.trace_id == trace_id and s.service == "cart")
    print(f"  gateway -> cart:     traceparent: {make_traceparent(trace_id, gw.span_id)}")
    print(f"  cart    -> payments: traceparent: {make_traceparent(trace_id, ct.span_id)}")
    print("  Same trace id at every hop; the parent span id changes per hop.")

    waterfall(trace_id)
    pay = [s for s in COLLECTOR if s.trace_id == trace_id and s.service == "payments"]
    pay_total = sum(s.duration_ms for s in pay if s.parent_id == ct.span_id)
    gw_total = gw.duration_ms
    print(f"  -> payments took {pay_total:.0f} of {gw_total:.0f} ms. That's where to look.")

    # In real life: search the log store for this trace_id.
    print(f"\nLogs for trace {trace_id} (what you'd query in Loki or CloudWatch by trace_id):")
    import json
    for entry in LOGS:
        if entry["trace_id"] == trace_id:
            print("  " + json.dumps(entry))

    red_metrics(window_s)
    gw_spans = [s for s in COLLECTOR if s.service == "gateway"]
    slo_ms = 300
    good = sum(1 for s in gw_spans if s.status == "OK" and s.duration_ms <= slo_ms)
    total = len(gw_spans)
    slo = 0.99
    sli = good / total
    budget = (1 - slo) * total          # bad requests we are allowed in this window
    bad = total - good
    print(f"\nSLI = good / total, good = HTTP OK and under {slo_ms} ms")
    print(f"  first half (normal):   "
          f"{sum(1 for s in gw_spans[:total // 2] if s.status == 'OK' and s.duration_ms <= slo_ms) / (total // 2):.2%}")
    print(f"  whole window:          {sli:.2%} vs SLO {slo:.0%}")
    print(f"  error budget: {budget:.0f} bad requests allowed, {bad} used -> "
          f"{bad / budget:.1f}x the budget (burn rate). Page someone.")

if __name__ == "__main__":
    main()
