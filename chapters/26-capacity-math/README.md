# Load scaling math

## In one minute

Five small formulas size almost any service. Turn daily traffic into requests per second, plan for the peak, use Little's law to see how much is in flight, divide peak load by what one pod handles at a safe utilization, then add headroom to survive losing a zone. Round up at every step and say the numbers out loud.

## The formulas

| What | Formula | Example |
|---|---|---|
| Average RPS | requests per day ÷ 86,400 | 10M a day ≈ 115 RPS |
| Peak RPS | average × peak factor (3 to 5) | 115 × 4 ≈ 460 RPS |
| In flight (Little's law) | RPS × latency in seconds | 460 × 0.2 ≈ 92 |
| Pods | peak RPS ÷ (RPS per pod × utilization) | 460 ÷ (60 × 0.7) ≈ 11 → 12 |
| Survive a zone loss | pods × Z ÷ (Z − 1) | 12 × 3 ÷ 2 = 18 |
| Nodes | ceil(pods ÷ pods per node) + 1 spare | 18 ÷ 6 = 3, + 1 = 4 |

Memory hook: **"per day ÷ 86,400, × peak, ÷ (per-pod × 0.7), × Z/(Z−1)."**

## How it works

These steps match the animation on the site.

1. Daily traffic becomes average requests per second.
2. Multiply by the peak factor, because traffic isn't flat.
3. Little's law tells you how many requests are in flight at once. That sizes thread pools, DB connection pools and concurrency limits.
4. A load test gives RPS per pod at your latency target. Run at 60 to 70% of it.
5. Add enough pods that the remaining zones carry everything when one zone fails.
6. Pack pods onto nodes and keep a spare node for upgrades and drains.

## Key terms

- **Little's law:** L = λ × W. Items in a system = arrival rate × time each spends there. True for any stable system.
- **Utilization:** busy time ÷ total time. Queueing delay grows like 1 ÷ (1 − utilization), so 90% is far worse than 70%.
- **Peak factor:** peak ÷ average. Higher for consumer apps and flash sales.
- **N+1:** one more server, node or zone than you strictly need.

## Trade-offs and pitfalls

- RPS per pod must come from a load test at your p99 latency target, not from the point where the pod falls over.
- A connection pool smaller than RPS × downstream latency becomes the bottleneck no matter how many pods you add.
- Scaling app pods multiplies database connections. Put a pooler (PgBouncer, RDS Proxy) in front.
- Autoscalers react in tens of seconds to minutes. A sudden spike still needs headroom.
- For LLMs, swap requests for tokens: replicas = peak tokens per second ÷ tokens per second per replica.

## Interview questions

**1. 50M requests a day, peak 4×, 150 ms latency, a pod handles 80 RPS. Size it.**
Average ≈ 580 RPS, peak ≈ 2,300 RPS. Pods = 2,300 ÷ (80 × 0.7) ≈ 42. Over 3 zones, 42 × 1.5 = 63 pods. In flight ≈ 2,300 × 0.15 ≈ 350.

**2. Why not run pods at 95% CPU to save money?**
Queueing delay explodes near 100% and there's no room for a spike or a lost node. Latency SLOs break first.

**3. Your DB allows 500 connections. 60 pods each open a pool of 20. Problem?**
60 × 20 = 1,200 > 500. Shrink pools to what Little's law needs, or add a pooler.

## Try it

```bash
python3 capacity_calc.py                      # the worked example
python3 capacity_calc.py --daily 50 --peak 4 --latency-ms 150 --pod-rps 80
```

## Further reading

- Little's law: https://en.wikipedia.org/wiki/Little%27s_law
- Google SRE book, "Handling Overload": https://sre.google/sre-book/handling-overload/
