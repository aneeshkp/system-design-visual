# Consensus and leader election

## In one minute

Some jobs must have exactly one owner at a time: the primary of a database, the scheduler that hands out work, the controller that reconciles a resource, the holder of a lock. If two machines both believe they are the owner (**split brain**), both accept writes and the data drifts apart or gets corrupted. A **consensus** protocol such as Raft lets a group of machines agree on one leader and on the order of changes, as long as a **majority** of them can still talk to each other. A cluster of 2f + 1 nodes survives f failures, so 3 nodes survive 1 and 5 survive 2. In practice you don't build this: you use etcd, ZooKeeper or a Kubernetes Lease, and you protect storage with **fencing tokens** so a leader that was replaced can't do damage when it wakes up.

## How it works

These steps match the animation on the site.

1. Node A leads in term 1. It sends regular heartbeats, so the followers know it is alive and don't start an election.
2. A crashes. Each follower waits a **random** election timeout (the Raft paper suggests 150 to 300 ms). B's runs out first, so B becomes a candidate for term 2. Randomness makes it unlikely that two followers start at the same moment.
3. B votes for itself and asks the others. A is down, but C grants its vote. 2 of 3 is a majority, so B leads term 2. Each node votes at most once per term, and only for a candidate whose log is at least as up to date as its own.
4. The client sends a write to the new leader. B appends it to its log and sends it to the followers (an AppendEntries message, which doubles as the heartbeat).
5. C stores it and acknowledges. The entry is now on 2 of 3 nodes, a majority, so it is **committed** and the client gets OK. A committed entry survives any later election, because any new majority must include at least one node that has it.
6. A wakes up still thinking it leads term 1. Storage has already seen token 2 from B, so A's write with token 1 is refused. A then hears about term 2 and steps down.

`raft_sim.py` runs these ideas with real message passing: an election among 3 nodes, majority commit, a leader crash, a 5-node cluster split 2 | 3 where only the majority side commits, the old leader stepping down and discarding its uncommitted entry when the network heals, and a lease with a fencing token. It checks that there is never more than one leader per term and that committed logs agree.

## Key terms

- **Leader election**: choosing one node to coordinate. Everyone else follows it until it disappears.
- **Split brain**: two nodes both acting as leader at once. Majority quorums prevent it because two groups can't both be a majority.
- **Quorum / majority**: floor(N / 2) + 1 nodes. 3 needs 2, 5 needs 3, 7 needs 4.
- **Term**: Raft's logical clock. Every election starts a new term, and a node that sees a higher term steps down at once.
- **Election timeout**: how long a follower waits without hearing from a leader before it runs for election. Randomized per node.
- **Heartbeat**: an empty AppendEntries from the leader. etcd's defaults are a 100 ms heartbeat and a 1000 ms election timeout.
- **Log replication**: the leader appends each command to its log and copies it to followers in order.
- **Commit**: an entry is committed once a majority stores it. Only then is it applied and acknowledged to the client.
- **Up-to-date check**: a node refuses to vote for a candidate whose log is behind its own, so a new leader always has every committed entry.
- **Lease**: permission to act as leader until a deadline. The holder must keep renewing it.
- **Fencing token**: a number that goes up every time leadership changes. Storage remembers the highest token it has seen and refuses anything lower.
- **etcd**: a key-value store built on Raft. Kubernetes keeps all its state there.
- **ZooKeeper**: a coordination service built on ZAB, a protocol in the same family. Kafka used it for years before moving to its own Raft-based KRaft mode.
- **Kubernetes Lease**: an object in the `coordination.k8s.io` API group. Controllers that run several replicas use one so only one replica is active.

## Trade-offs and pitfalls

- **Use odd sizes.** 4 nodes need 3 votes and survive 1 failure, exactly like 3 nodes, while adding one more machine that must vote. Go to 5 when you need to survive 2 failures or one zone plus one node.
- **More members means slower writes.** Every commit waits for a majority, and the leader sends to everyone. Consensus groups stay small (3 to 7). Scale reads and data elsewhere.
- **Spread members across zones.** 3 nodes in 3 zones survive a zone outage. 3 nodes in 2 zones don't, if the zone with 2 goes down.
- **A minority side stops.** During a partition the smaller side can't elect a leader or commit. That is the price of consistency (the C in CAP).
- **Leases depend on clocks and pauses.** A leader can be paused by garbage collection, a slow disk or a stopped VM, then act on a lease that has already expired. Fencing tokens in the storage layer are the fix; a lease alone is not enough.
- **Don't build your own.** Correct consensus has subtle cases (log conflicts, old-term entries, membership changes). The simulation here skips several of them on purpose. Use etcd, ZooKeeper, Consul, a cloud lock service, or a database that already runs consensus inside.
- **Leader election isn't free availability.** After a leader dies there is a gap of roughly one election timeout plus an election before writes resume. Tune timeouts to your network, not lower than it can support.
- **etcd needs fast disks.** Each commit is written to disk before it is acknowledged, so slow disks cause missed heartbeats and needless elections.

## Interview questions

1. **Why does a consensus cluster need a majority, and why 3 or 5 nodes?**
   Any two majorities of the same group share at least one node, so two leaders can't both win in the same term and any committed entry is seen by the next leader. 2f + 1 nodes survive f failures: 3 survive 1, 5 survive 2. An even number adds cost without adding tolerance.

2. **Walk me through a Raft leader election.**
   Followers expect heartbeats. One whose random election timeout runs out increments the term, becomes a candidate, votes for itself and sends RequestVote to everyone. Each node grants one vote per term, and only to a candidate whose log is at least as up to date. A candidate with a majority becomes leader and starts heartbeating at once. If votes split, timeouts expire again with new random values and a new term starts.

3. **When is a write in Raft safe to acknowledge?**
   When the leader knows a majority has stored the entry in its log. Then any future leader must have it, because it needs votes from a majority and those voters refuse candidates with older logs. The leader applies the entry to its state machine and replies to the client.

4. **What is a fencing token and why do you need it with leases?**
   The lock or lease service gives every new holder a number larger than the last. The protected resource keeps the highest number it has seen and rejects requests with a smaller one. A holder can be paused past its lease, by garbage collection for example, and wake up still believing it leads. The token makes its late writes harmless.

5. **How do Kubernetes controllers make sure only one replica acts?**
   They use leader election through a Lease object. Each replica tries to create or update the Lease with its identity; the API server's optimistic concurrency (resourceVersion) means only one update wins. The leader renews it regularly (controller-runtime defaults: 15 s lease duration, 10 s renew deadline, 2 s retry period). If it stops renewing, another replica takes over after the lease expires. Because etcd underneath runs Raft, the Lease itself is consistent.

6. **A 5-node cluster spans two data centres, 3 in one and 2 in the other. What happens when the link between them fails?**
   The side with 3 keeps a majority, elects or keeps a leader and carries on. The side with 2 can't commit, so it stops accepting writes. If the data centre with 3 burns down, the remaining 2 can't make progress at all. That is why critical clusters use three locations, for example 2 + 2 + 1.

## Try it

```bash
cd chapters/21-consensus
python3 raft_sim.py

# Change the seed in scenario_three_nodes() or scenario_partition() to see
# split votes and different winners. Try Sim(4, ...) and crash two nodes:
# no leader can be elected because 2 of 4 isn't a majority.

# On a Kubernetes cluster you can already reach, look at real Leases:
kubectl get lease -n kube-system
kubectl get lease kube-scheduler -n kube-system -o yaml   # holderIdentity, renewTime
```

`lease.yaml` shows the fields of a Lease and the minimal RBAC a controller needs to take part in leader election. It is for reading; controllers create the Lease themselves.

## Further reading

- Raft, by its authors (paper and visualizations): https://raft.github.io/
- etcd documentation, including tuning heartbeat and election timeouts: https://etcd.io/docs/
- Apache ZooKeeper documentation: https://zookeeper.apache.org/doc/current/
- Kubernetes, Leases: https://kubernetes.io/docs/concepts/architecture/leases/
- Kubernetes, Operating etcd clusters: https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/
