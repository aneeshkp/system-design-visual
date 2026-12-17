# Timeouts, retries and circuit breakers

## In one minute

In a distributed system, a slow dependency is worse than a dead one: callers wait, threads and connections pile up, and the failure spreads upstream until the whole site is down. Three tools stop that. A **timeout** bounds how long you wait. A **retry** (with exponential backoff, jitter and a budget) rides out brief blips. A **circuit breaker** notices a dependency is failing, stops calling it for a while and fails fast, then tests it with a few calls before letting traffic back. Bulkheads and fallbacks limit the blast radius further.

## How it works

These steps match the animation on the site.

1. **Closed:** Checkout calls Payments through a breaker. Calls flow normally and failures are counted.
2. **Slow dependency:** Payments gets slow. Each call waits for the 2 second timeout, and failures add up.
3. **Open:** after 5 consecutive failures the breaker opens. Calls fail immediately without touching Payments, so Checkout's threads stay free and it can show a fallback ("we'll email your receipt").
4. **Half-open:** after a cool-down, the breaker lets one probe call through.
5. **Closed again:** the probe succeeds, so the breaker closes. If it had failed, the breaker would open again for another cool-down. Retries use backoff with jitter so a recovering service isn't flooded.

## Key terms

- **Timeout / deadline:** the maximum wait for one call. A deadline covers the whole request including retries, and should shrink as it propagates downstream (gRPC deadlines do this).
- **Idempotent:** safe to repeat. GET, PUT and DELETE usually are; a payment POST is not, unless it carries an **idempotency key** the server de-duplicates on.
- **Exponential backoff:** wait `base × 2^attempt` between retries, capped.
- **Full jitter:** wait a random time between 0 and the backoff, so many clients don't retry in lockstep (the "thundering herd").
- **Retry budget:** cap retries to a fraction of traffic (for example 10%) so retries can't multiply load during an outage.
- **Retry amplification:** 3 retries at each of 4 layers is up to 4^4 = 256 calls at the bottom. Retry at one layer only.
- **Circuit breaker states:** closed, open, half-open.
- **Bulkhead:** separate pools per dependency so one slow dependency can't use every thread.
- **Outlier detection:** a load balancer feature (Envoy, Istio) that ejects individual bad hosts rather than the whole service.
- **Load shedding:** reject excess work early (429/503) to protect what you can still serve.

## Trade-offs and pitfalls

- **Timeouts too long** are as bad as none; too short and you fail requests that would have succeeded. Set them from measured p99 latency plus margin.
- **Retrying non-idempotent calls** double-charges customers. Use idempotency keys, and never retry on ambiguous errors without one.
- **Retries during an outage** add load exactly when the dependency is weakest. Use budgets and backoff, and don't retry against an open breaker.
- **Breaker per what?** Per dependency (and sometimes per endpoint). One global breaker hides partial failures; one per pod is what outlier detection does.
- **Fallbacks must be tested.** A fallback path that only runs during outages is often broken when you need it.
- **Library vs. mesh:** in-process libraries (resilience4j, Polly, failsafe-go) know the business context; mesh policies (Istio, Envoy) are uniform and language-agnostic. Don't stack both blindly, or retries multiply.
- **Istio's "circuit breaker"** is really connection-pool limits plus outlier detection, not the classic closed/open/half-open machine.

## Interview questions

**1. Tell me how a slow payments service can take down the whole site, and how you'd prevent it.**
Checkout calls payments synchronously with no timeout; payments slows to 30 seconds, so each checkout request holds a thread for 30 seconds, the pool fills, and checkout stops answering even unrelated requests; the gateway's health checks then fail and the outage spreads. Prevent it with a timeout on every call, bounded retries with jitter only for idempotent operations, a circuit breaker that fails fast with a fallback, and a separate bulkhead pool for payments. For the payment itself, use an idempotency key and consider making it asynchronous via a queue.

**2. Why add jitter to exponential backoff?**
Without jitter, all clients that failed at the same moment retry at the same moments, creating synchronized waves that knock the recovering service over again. Full jitter (random between 0 and the backoff) spreads retries evenly in time. AWS SDKs use jittered backoff by default for this reason.

**3. How do you make retries safe for a payment API?**
The client generates an idempotency key per logical operation and sends it on every attempt; the server stores the key with the result and returns the stored result for repeats instead of charging again. Retries should still be limited to errors where the request may not have been processed or the operation is known to be repeatable, and the whole thing needs an overall deadline.

**4. What do Istio's DestinationRule and VirtualService give you here, and what don't they?**
VirtualService sets per-route timeouts and retries (attempts, per-try timeout, which errors). DestinationRule sets connection-pool limits, which act as a bulkhead and fail fast with 503s, and outlier detection, which ejects bad pods. They don't know which operations are idempotent or what a sensible fallback is; that still belongs in the application.

**5. Your service calls three dependencies in sequence with a 1 second SLO. How do you set timeouts?**
Start from the end-to-end budget and divide it, leaving room for your own work: perhaps 250 ms each, based on each dependency's p99. Propagate a deadline so downstream calls know how much time is left and don't keep working after the caller gave up. Call independent dependencies in parallel to cut total latency, and allow at most one fast retry only if the budget allows it.

## Try it

```bash
python3 circuit_breaker.py
```

Look for: the transient 503 at t=0 that one retry absorbs, the breaker going `closed -> open` during the outage, the instant "FAIL FAST" calls, `open -> half-open -> closed` after recovery, and the summary comparing caller time burned with and without a breaker. Change `failure_threshold`, `cooldown` or the outage window in `FlakyPayments.schedule` and rerun.

With Istio installed and a `payments` Service in a `shop` namespace:

```bash
kubectl apply -f istio-destinationrule-outlier.yaml -f istio-virtualservice-retries.yaml
istioctl x describe svc payments -n shop      # shows the policies that apply
istioctl proxy-config cluster deploy/checkout -n shop \
  --fqdn payments.shop.svc.cluster.local -o json | grep -A5 outlierDetection
```

To see outlier detection eject a pod, make one payments pod return 500s (for example with Istio fault injection on a subset) and watch `istioctl proxy-config endpoint deploy/checkout -n shop` show it as unhealthy. Envoy response flags in the access log (`UO` = upstream overflow, `URX` = retry limit exceeded, `UT` = upstream timeout) tell you which mechanism acted.

## Further reading

- AWS Builders' Library, Timeouts, retries, and backoff with jitter: https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
- Martin Fowler, CircuitBreaker: https://martinfowler.com/bliki/CircuitBreaker.html
- Istio circuit breaking task: https://istio.io/latest/docs/tasks/traffic-management/circuit-breaking/
- Istio DestinationRule reference: https://istio.io/latest/docs/reference/config/networking/destination-rule/
