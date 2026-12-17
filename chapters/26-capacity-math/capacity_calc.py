#!/usr/bin/env python3
"""Size a service from daily traffic. Standard library only.

    python3 capacity_calc.py --daily 10 --peak 4 --latency-ms 200 --pod-rps 60
"""
import argparse
import math


def size(daily_millions, peak, latency_ms, pod_rps, util, zones, pods_per_node):
    avg = daily_millions * 1e6 / 86_400
    pk = avg * peak
    in_flight = pk * latency_ms / 1000            # Little's law
    pods = math.ceil(pk / (pod_rps * util))
    pods_zone = math.ceil(pods * zones / (zones - 1)) if zones > 1 else pods
    nodes = math.ceil(pods_zone / pods_per_node) + 1
    return avg, pk, in_flight, pods, pods_zone, nodes


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--daily", type=float, default=10, help="requests a day, in millions")
    p.add_argument("--peak", type=float, default=4, help="peak ÷ average")
    p.add_argument("--latency-ms", type=float, default=200)
    p.add_argument("--pod-rps", type=float, default=60, help="RPS one pod handles at target latency")
    p.add_argument("--util", type=float, default=0.7, help="target utilization, 0 to 1")
    p.add_argument("--zones", type=int, default=3)
    p.add_argument("--pods-per-node", type=int, default=6)
    a = p.parse_args()
    avg, pk, fl, pods, pz, nodes = size(a.daily, a.peak, a.latency_ms, a.pod_rps, a.util, a.zones, a.pods_per_node)
    print(f"Average RPS            {avg:,.0f}   = {a.daily:g}M ÷ 86,400")
    print(f"Peak RPS               {pk:,.0f}   = average × {a.peak:g}")
    print(f"In flight at peak      {fl:,.0f}   = peak × {a.latency_ms / 1000:g}s (Little's law)")
    print(f"Pods for peak          {pods}   = peak ÷ ({a.pod_rps:g} × {a.util:g})")
    print(f"Pods with a zone down  {pz}   = pods × {a.zones} ÷ {a.zones - 1}")
    print(f"Nodes                  {nodes}   = ceil({pz} ÷ {a.pods_per_node}) + 1 spare")

    # Why 70%? Mean wait in an M/M/1 queue grows like util / (1 - util).
    print("\nQueueing delay vs utilization (M/M/1, relative to service time):")
    for u in (0.5, 0.7, 0.8, 0.9, 0.95):
        print(f"  {int(u * 100):>3}%  wait ≈ {u / (1 - u):5.1f} × service time  " + "#" * int(u / (1 - u) * 2))


if __name__ == "__main__":
    main()
