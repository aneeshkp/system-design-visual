# Vertical and horizontal scaling

## In one minute

Vertical scaling ("scale up") means moving to a bigger machine: more CPU, memory or faster disks. Horizontal scaling ("scale out") means adding more machines behind a load balancer. Scale-up is simple but has a ceiling and leaves one point of failure. Scale-out goes much further and survives a server dying, but only if servers keep no state of their own, so any server can handle any request. Once the app tier scales out, the bottleneck usually moves to the database.

## How it works

These steps match the animation on the site.

1. **Vertical:** traffic outgrows the server, so you move to a bigger box. No code changes.
2. **The ceiling:** there is a biggest instance, it is still one point of failure, and resizing usually means a restart.
3. **Horizontal:** several smaller servers sit behind a load balancer that spreads requests across them.
4. **Stateless:** sessions, uploads and caches move to shared stores (Redis, S3, a database), so any server can take any request.
5. **Failure and growth:** one server dies, the load balancer's health check drops it, and the rest carry on. Add servers as traffic grows (Auto Scaling Group or HPA).

## Key terms

- **Scale up / vertical:** a bigger instance type (e.g. `m7i.large` to `m7i.8xlarge`).
- **Scale out / horizontal:** more instances or pods behind a load balancer.
- **Stateless service:** keeps no per-user data in local memory or disk between requests.
- **QPS / RPS:** queries or requests per second. Average = requests per day / 86,400.
- **Peak factor:** peak traffic divided by average, often 2x to 5x, much more for flash events.
- **Headroom:** run at 50 to 70% of tested capacity so spikes and a lost node don't tip you over.
- **N+1 / N+2:** enough spare capacity to lose one (or two) servers or one AZ's share.
- **Read replica, cache, shard:** the usual next steps when the database becomes the bottleneck.

## Trade-offs and pitfalls

- **Hidden state** kills scale-out: in-memory sessions, local file uploads, local caches that must be consistent, cron jobs that run on "every server".
- **Sticky sessions** are a crutch: they make load uneven and lose sessions when a server dies. Prefer a shared session store or JWTs.
- **The database doesn't scale out for free.** Read replicas help reads (with replication lag); writes need sharding, a write-scalable store (DynamoDB, Aurora Limitless, Cassandra) or less write traffic (batching, queues).
- **Vertical is underrated.** A single large Postgres instance handles a lot. Scaling up first is often the right, cheap answer.
- **More servers means more connections** to the database. Use a pooler (RDS Proxy, PgBouncer) before you exhaust `max_connections`.
- **Capacity numbers must be measured.** "400 QPS per server" comes from a load test, not a guess.
- **Cold starts:** new instances or pods take time to boot, pull images and warm caches. Scale before you need it, or keep warm capacity.

## Interview questions

**1. Your service handles 100M requests a day. Size the app tier.**
100,000,000 / 86,400 is about 1,160 QPS on average; with a 3x peak factor that is about 3,500 QPS. If load tests show 400 QPS per server and we target 60% utilization, each server gives 240 usable QPS, so 15 servers for peak plus N+1. Spread them across three AZs so losing one AZ still leaves enough capacity, and put them in an Auto Scaling Group or behind an HPA.

**2. When would you choose vertical over horizontal scaling?**
When the component is hard to distribute (a relational primary, a legacy app with local state) and you're far from the largest instance size. It's faster to ship and has no distributed-systems cost. I'd still plan the exit: replicas, caching, and eventually sharding or a different store once the biggest instance is in sight.

**3. You scaled the app tier to 50 pods and latency got worse. Why?**
The bottleneck moved: likely the database. More pods means more connections and more concurrent queries, so the database hits its connection limit or CPU and everything queues. Check DB connections, CPU and slow queries; add a pooler such as RDS Proxy, a cache in front of hot reads, and read replicas.

**4. How do you make a stateful web app horizontally scalable?**
Move session state to Redis/ElastiCache or use signed tokens, move uploads to S3, make background jobs run once via a queue or leader election instead of on every node, and make writes idempotent so retries on another node are safe. Then any server can take any request and the load balancer can freely drain and replace instances.

**5. On EKS, what has to scale when traffic doubles?**
Pods scale via HPA (or KEDA) on CPU, RPS or queue depth. If new pods don't fit, they go Pending and Karpenter or Cluster Autoscaler adds nodes. The ALB scales itself, but downstream limits (RDS connections, DynamoDB capacity, third-party rate limits) must be checked, because they don't scale with the pods.

## Try it

```bash
python3 capacity_math.py
```

Look for: average vs. peak QPS, servers needed with headroom and N+1, the per-AZ spread, storage growth with replication, and the bottleneck check. Edit `ASSUMPTIONS` (try 100M daily users, or a 10x peak factor) and rerun.

To see horizontal scaling on a cluster, use the HPA topic: `../20-hpa/`.

## Further reading

- AWS Well-Architected Framework, Reliability Pillar: https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html
- Kubernetes Horizontal Pod Autoscaling: https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
- The Twelve-Factor App, VI. Processes (stateless processes): https://12factor.net/processes
