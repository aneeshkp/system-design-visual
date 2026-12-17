# Replication

## In one minute

Replication keeps copies of the same data on several machines. It serves two different goals: **high availability** (if one machine dies, another takes over) and **read scaling** (spread reads across copies). The usual setup is leader-follower: one primary accepts writes and streams them to replicas. With asynchronous replication, writes are fast but replicas lag behind, so reads from them can be stale and a failover can lose the last few acknowledged writes; synchronous replication avoids the loss at the cost of write latency.

## How it works

1. All writes go to the primary, which appends them to its log (WAL/binlog).
2. Replicas pull or receive the log and apply it in order. Each one is some milliseconds (or seconds) behind: replica lag.
3. A user updates their profile and immediately reloads; the read hits a lagging replica and shows old data. Read-your-writes fixes this by sending that user's reads to the primary for a short while.
4. The primary crashes. The most up-to-date replica is promoted and clients reconnect to it.
5. With async replication, any writes the primary acknowledged but hadn't shipped are lost. Semi-sync or sync replication (a replica must ack before the client gets "OK") prevents this.

`replication_sim.py` runs these steps with a primary and two replicas that lag 40 ms and 250 ms, then repeats the failover with semi-sync replication.

## Key terms

- **Leader-follower (primary-replica)**: one writer, many readers. PostgreSQL streaming replication, MySQL binlog replication, RDS, Aurora.
- **Multi-leader**: several nodes accept writes (multi-region); needs conflict resolution.
- **Leaderless / quorum (Dynamo-style)**: write to W of N nodes, read from R; `W + R > N` means reads overlap the latest write. Cassandra, DynamoDB internally.
- **Synchronous / semi-synchronous / asynchronous**: wait for all / one / no replicas before acknowledging.
- **Replica lag**: how far behind a replica is (seconds or log bytes).
- **Read-your-writes, monotonic reads, consistent prefix**: client-facing guarantees you can build on top of lagging replicas.
- **Failover**: detect failure, choose a new primary, repoint clients (DNS/endpoint), fence the old primary.
- **Split brain**: two nodes both think they're primary and accept writes. Prevented with consensus/fencing.
- **RPO / RTO**: how much data you may lose / how long recovery may take.

## Trade-offs and pitfalls

- **HA is not read scaling.** An RDS Multi-AZ (instance) standby isn't readable; read replicas are async and can't guarantee zero data loss on promotion. Design for each goal separately. (RDS Multi-AZ DB *clusters* and Aurora blur this: readable standbys, shared storage.)
- **Stale reads** surprise users ("I saved it and it's gone"). Use read-your-writes routing, session stickiness to the primary after writes, or read from the primary for critical flows.
- **Async failover loses data** (RPO > 0). Sync replication across AZs costs a few ms per write; across regions it costs much more.
- **Lag spikes** under heavy writes, long transactions or replica queries holding locks. Monitor `ReplicaLag` and alert.
- **Failover takes time**: detection + promotion + DNS/endpoint update + connection pool refresh. Apps need retries and should re-resolve DNS (RDS failover is typically tens of seconds; Aurora usually faster).
- Replicas need the same capacity as the primary if they might be promoted.
- Replication isn't backup: a `DROP TABLE` replicates instantly. Keep point-in-time recovery and snapshots.

## Interview questions

1. **What's the difference between RDS Multi-AZ and RDS read replicas?**
   Classic Multi-AZ keeps a synchronous standby in another AZ purely for high availability: it takes no reads and is promoted automatically on failure with no committed data lost. Read replicas use asynchronous replication, serve read traffic, can live in other regions, and can be promoted manually, possibly losing the last writes. Multi-AZ DB clusters (two readable standbys) and Aurora (shared storage, up to 15 low-lag replicas) combine both roles.

2. **A user edits their profile and immediately sees the old version. Why, and how do you fix it?**
   The write went to the primary and the read went to an async replica that hadn't applied it yet. Fixes: route reads to the primary for that user for a short window after a write (read-your-writes), pin reads to the primary for the rest of the request, track the write's log position and only read from replicas that have reached it, or update the UI optimistically from the write response.

3. **Explain quorums in a leaderless system. What do W and R mean?**
   With N replicas, a write succeeds after W acks and a read queries R replicas. If W + R > N, every read set overlaps every write set in at least one node, so the read sees the latest acknowledged write (barring concurrent writes and sloppy quorums). Tuning W and R trades write latency, read latency and availability; Cassandra exposes this as consistency levels like QUORUM and ONE.

4. **How would you design a database setup with an RPO of zero and an RTO under one minute on AWS?**
   Within a region: Aurora (six copies across three AZs, quorum writes) or RDS Multi-AZ with synchronous replication, giving RPO zero for AZ failures and automatic failover in tens of seconds; apps connect via the cluster endpoint or RDS Proxy to shorten reconnection. Across regions, Aurora Global Database is async (RPO about a second), so true zero RPO across regions needs synchronous writes and accepting much higher latency, or a system like DynamoDB global tables with application-level conflict handling (which also isn't zero RPO).

5. **What is split brain and how do systems avoid it?**
   After a network partition, the old primary may still be alive and accept writes while a new primary is promoted, producing two diverging histories. Systems avoid it with consensus-based leader election (Raft/Paxos in etcd, Patroni with a DCS), quorums so only the majority side can elect a leader, and fencing (STONITH, revoking the old primary's storage or network access, or fencing tokens checked by downstream systems).

## Try it

```bash
cd chapters/18-replication
python3 replication_sim.py

# PostgreSQL: see replica lag on the primary (placeholder connection)
# psql "host=203.0.113.30 user=CHANGE_ME dbname=app" -c "SELECT client_addr, state, replay_lag FROM pg_stat_replication;"
# AWS: watch the ReplicaLag metric for an RDS read replica
# aws cloudwatch get-metric-statistics --namespace AWS/RDS --metric-name ReplicaLag \
#   --dimensions Name=DBInstanceIdentifier,Value=CHANGE_ME-replica --statistics Maximum \
#   --start-time 2026-01-01T00:00:00Z --end-time 2026-01-01T01:00:00Z --period 60
```

## Further reading

- PostgreSQL documentation, High Availability, Load Balancing, and Replication: https://www.postgresql.org/docs/current/high-availability.html
- Amazon RDS, working with read replicas: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ReadRepl.html
- Amazon RDS, Multi-AZ deployments: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.html
- Amazon's Dynamo paper (2007): https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html
