#!/usr/bin/env python3
"""The HPA scaling formula, with the details that trip people up.

    desiredReplicas = ceil(currentReplicas * currentMetricValue / desiredMetricValue)

Extra rules the controller applies (simplified):
  * tolerance: if currentMetric/target is within 10% of 1.0, do nothing
  * clamp to [minReplicas, maxReplicas]
  * scale-down stabilization: use the HIGHEST recommendation seen in the
    last stabilizationWindowSeconds (default 300s), so a brief dip doesn't
    remove pods that are needed a minute later.

Run:  python3 hpa_math.py
"""
import math

TOLERANCE = 0.10


def desired_replicas(current: int, metric: float, target: float,
                     min_r: int = 1, max_r: int = 10) -> int:
    ratio = metric / target
    if abs(ratio - 1.0) <= TOLERANCE:
        raw = current  # within tolerance: no change
    else:
        raw = math.ceil(current * ratio)
    return max(min_r, min(max_r, raw))


def explain(current: int, metric: float, target: float, min_r: int = 2, max_r: int = 10) -> None:
    ratio = metric / target
    result = desired_replicas(current, metric, target, min_r, max_r)
    note = ""
    if abs(ratio - 1.0) <= TOLERANCE:
        note = "  (within 10% tolerance, no change)"
    elif math.ceil(current * ratio) != result:
        note = f"  (clamped to [{min_r}, {max_r}])"
    print(f"  {current:>2} pods at {metric:>5.0f}% vs target {target:.0f}% -> "
          f"ceil({current} x {metric:.0f} / {target:.0f}) = "
          f"{math.ceil(current * ratio):>2} -> {result:>2}{note}")


def stabilization_demo() -> None:
    print("\nScale-down stabilization (window = 5 samples, one sample a minute, target 50%):")
    target = 50
    # Total CPU demand, in "% of one pod's request". 360 = 4 pods at 90%.
    # Minute 2 is a brief dip: without stabilization HPA would drop to 3 pods
    # and then scramble back to 8 a minute later.
    demand = [360, 360, 120, 360, 300, 200, 150, 100, 100, 100, 100]
    current = 4
    history: list[int] = []
    for minute, d in enumerate(demand):
        per_pod = d / current
        rec = desired_replicas(current, per_pod, target, min_r=2, max_r=10)
        history.append(rec)
        window = history[-5:]
        chosen = max(window) if rec < current else rec
        print(f"  t={minute:>2}m {current:>2} pods at {per_pod:>4.0f}% -> raw {rec:>2}, "
              f"last 5 {window} -> replicas {chosen}")
        current = chosen
    print("  The dip at t=2m is ignored; real scale-down starts once the whole window is low.")


def main() -> None:
    print("HPA formula examples (target = average CPU utilization of requests):")
    explain(2, 90, 50)    # the site animation: 2 -> 4
    explain(4, 80, 40)    # the quiz: 4 -> 8
    explain(3, 52, 50)    # within tolerance
    explain(6, 20, 50)    # scale down: ceil(2.4) = 3
    explain(8, 300, 50)   # would be 48, clamped at max 10
    explain(3, 10, 50)    # would be 1, clamped at min 2

    print("\nWhy requests matter: CPU % is usage / request.")
    for request_m in (100, 200, 500):
        usage_m = 180
        print(f"  usage {usage_m}m with request {request_m}m = {usage_m / request_m:.0%} utilization")

    print("\nQueue-based (KEDA-style) math: replicas = ceil(queue_length / target_per_replica)")
    for q in (0, 15, 200, 5000):
        print(f"  queue {q:>5} msgs, target 20/replica -> {max(0, min(50, math.ceil(q / 20)))} replicas (max 50)")

    stabilization_demo()


if __name__ == "__main__":
    main()
