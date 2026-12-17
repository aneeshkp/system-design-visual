# Multi-region and disaster recovery

## In one minute

Running in several availability zones protects you from losing one data centre. Running in several **regions** protects you from losing a whole area, a cloud-wide outage in one region, or a mistake rolled out everywhere in one place. Disaster recovery (DR) starts with two numbers from the business: **RPO**, how much data you can afford to lose, and **RTO**, how long you can be down. Then you pick the cheapest pattern that meets them: backup and restore, pilot light, warm standby, or active-active. Cross-region replication is almost always asynchronous, so a sudden failover loses roughly **write rate × replication lag** of recent writes. Active-active adds a harder problem: two regions can change the same record at once, and you need a rule for which change wins.

## How it works

These steps match the animation on the site.

1. Users look up one global name. DNS (or a global load balancer) health-checks both regions and answers with Region A, where the app is active.
2. Writes land on the primary database in Region A and are copied to Region B asynchronously. Region B runs a small warm standby: the database replica plus a couple of app pods.
3. At 500 writes a second and 2 seconds of lag, about 1,000 recent writes exist only in Region A. That is the RPO you really have, whatever the plan says.
4. Region A fails. Health checks stop passing, and DNS starts answering with Region B, but clients keep using cached answers until the record's TTL runs out.
5. The replica is promoted to primary and the standby scales up. The writes that hadn't been copied are lost, or need manual repair if Region A's disks come back.
6. Users reconnect to Region B. The time from the failure to this point is your RTO. Rehearse it on game days, not for the first time during an outage.

- `dr_calc.py` estimates RPO, writes at risk and RTO for each of the four patterns from your own timings, and marks which ones meet your targets.
- `failover_sim.py` simulates replication lag turning into lost writes, DNS failover with health checks and TTL, and active-active conflicts (last-writer-wins, a CRDT counter, home regions).
- `route53-failover.json` is an example change batch for primary and secondary failover records, with placeholders.

## Key terms

- **RPO (recovery point objective)**: the most data you can lose, measured in time. RPO 5 minutes means losing up to the last 5 minutes of writes is acceptable.
- **RTO (recovery time objective)**: the longest you can be down, from failure to serving again.
- **Backup and restore**: copy backups to another region; rebuild everything after a disaster. Cheapest; RPO and RTO in hours.
- **Pilot light**: data is replicated continuously, but app servers are off or scaled to zero until needed. RTO in tens of minutes.
- **Warm standby**: a smaller but complete copy runs all the time and scales up on failover. RTO in minutes.
- **Active-active (multi-site)**: every region serves real users. Failover means moving traffic away from a region. RTO near zero, highest cost and complexity.
- **Replication lag**: how far the copy in another region is behind. Cross-region lag is usually under a few seconds, but it grows under heavy load or network trouble.
- **Failover and failback**: moving to the standby, and later moving back once the original region is healthy and caught up.
- **DNS failover**: health checks decide which record DNS returns (Route 53 failover routing). Only as fast as detection plus the TTL.
- **Global load balancer / anycast**: one set of IPs announced from many places (AWS Global Accelerator, Google Cloud's global load balancer), so traffic moves without waiting for DNS caches.
- **Last-writer-wins (LWW)**: when two regions change the same record, keep the one with the later timestamp. Simple, but silently drops the other change and depends on clocks.
- **CRDT (conflict-free replicated data type)**: a data structure whose copies can always be merged without conflicts, such as counters, sets and some text types.
- **Home region**: each user or tenant belongs to one region that owns their writes, so every record has a single writer.
- **Data residency**: rules that some data must stay in a given country or region, which can stop you replicating it elsewhere.

## Trade-offs and pitfalls

- **Start from RPO and RTO, not from technology.** Ask what an hour of downtime and a minute of lost orders cost. Many systems need warm standby, not active-active.
- **Async replication means data loss on a sudden failover.** Say so out loud. Synchronous replication across regions adds a cross-region round trip to every write, so it is rare; some databases offer it within a region or for a small subset of critical writes.
- **Detection and decision often dominate RTO.** A person deciding at 3 a.m. can take longer than the technical steps. Write a runbook, decide in advance who can press the button, and consider automatic failover with care: it can also fail over on a false alarm and cause a split brain.
- **DNS caches outlive your TTL.** Some clients and resolvers keep answers longer than they should. Lower TTLs well before you need them, or use anycast.
- **Everything the region depends on must exist in the other region.** Container images, secrets, KMS keys, certificates, DNS, IAM roles, feature flags, third-party allow-lists, quotas. Teams often find a missing piece during the drill, which is the point of the drill.
- **Active-active conflicts are a product decision.** Last-writer-wins loses data quietly. CRDTs fit counters, sets and collaborative text, not bank balances. Home regions per user avoid most conflicts but make cross-region users slower.
- **Strong consistency across regions is slow.** Systems like Spanner or CockroachDB can do it with consensus across regions, at the cost of write latency measured in cross-region round trips.
- **Failback is a second migration.** The old region has stale or diverged data. Plan how to resync it and when to move back.
- **Backups you never restored are hopes, not backups.** Test restores on a schedule, and keep at least one copy that an attacker with your production credentials can't delete (separate account, object lock).

## Interview questions

1. **Explain RPO and RTO and how they drive the design.**
   RPO is how much data you can lose, RTO is how long you can be down. Hours for both points to backup and restore; minutes of RTO with seconds of RPO points to warm standby with continuous replication; near zero for both points to active-active and a conflict strategy. The lower the numbers, the more you pay for infrastructure that sits idle and for complexity.

2. **You run in one AWS region with RDS. How do you add disaster recovery?**
   First get the RPO and RTO. For minutes of RTO: a cross-region read replica (or Aurora Global Database), infrastructure as code so the second region matches, container images and secrets replicated, a small warm copy of the app, and Route 53 failover records with health checks. On failover: promote the replica, scale the app, let DNS move traffic. Practise it regularly and measure the real RTO.

3. **How much data do you lose when the primary region fails with async replication?**
   Roughly the replication lag times the write rate: 2 seconds of lag at 500 writes a second is about 1,000 writes. Monitor lag, alert when it grows, and tell the business the real RPO. If some writes can't be lost (payments), make those synchronous or confirm them only after they reach a second region.

4. **What problems do you hit with active-active, and how do you handle them?**
   The same record can be written in two regions at once. Options: last-writer-wins (simple, drops data, depends on clocks), CRDTs for data that merges naturally (counters, sets), application-level merge, or giving each user a home region so each record has one writer. Also: uniqueness constraints across regions, global IDs (no auto-increment), and data residency rules.

5. **DNS failover took 10 minutes instead of 2. Why?**
   Health checks took a while to mark the region unhealthy (interval times threshold), some resolvers and clients cached the old answer longer than the TTL, long-lived connections (connection pools, WebSockets) stayed open to the old region, and the TTL may have been long. Lower the TTL ahead of time, close old connections, or use a global load balancer with anycast.

6. **How do you know your DR plan works?**
   Run game days: fail over for real, on a schedule, in production or a production-like environment, and measure RPO and RTO. Restore backups regularly and check the data. Track every manual step and remove as many as possible. Test failback too.

## Try it

```bash
cd chapters/29-multi-region
python3 dr_calc.py                                     # defaults: 500 writes/s, 2 s lag
python3 dr_calc.py --writes 2000 --lag 0.5 --rpo 60 --rto 15 --decide 1
python3 failover_sim.py

# Example only, with your own hosted zone and health check IDs filled in:
# aws route53 change-resource-record-sets --hosted-zone-id CHANGE_ME \
#   --change-batch file://route53-failover.json
```

## Further reading

- AWS whitepaper, Disaster Recovery of Workloads on AWS: https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-workloads-on-aws.html
- Amazon Route 53, Configuring DNS failover: https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover.html
- Amazon Aurora Global Database: https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-global-database.html
- Amazon DynamoDB global tables: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html
- Google Cloud, Disaster recovery planning guide: https://cloud.google.com/architecture/dr-scenarios-planning-guide
