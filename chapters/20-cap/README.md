# CAP theorem and consistency

## In one minute

When the network between replicas breaks (a partition), a distributed system has to choose: refuse some requests so nobody ever sees inconsistent data (**consistency**), or keep answering with whatever each side has, accepting that answers may be stale or conflicting (**availability**). Partitions do happen on real networks, so "P" isn't optional; the real choice is C or A during a partition. PACELC adds the everyday version: even when the network is fine, stronger consistency costs latency. The useful interview move is to tie the choice to the product: a bank balance wants consistency; a like counter is fine with eventual consistency.

## How it works

1. Two replicas hold the same cart. Writes go to both; reads from either agree.
2. The network between them breaks.
3. A CP system refuses writes (and possibly reads) on any side that can't reach a majority: correct but unavailable there.
4. An AP system lets both sides accept writes. Each side answers, but they now disagree.
5. When the network heals, an AP system must reconcile: last-writer-wins (simple, drops a write), or detect concurrent writes with vector clocks/CRDTs and merge them.

`cap_sim.py` runs the same scenario in CP and AP mode, shows last-writer-wins dropping an item from the cart, and uses vector clocks to detect that the two writes were concurrent so they could be merged instead.

## Key terms

- **Consistency (in CAP)**: linearizability, every read sees the latest acknowledged write as if there were one copy. (Not the C in ACID.)
- **Availability (in CAP)**: every request to a non-failed node gets a non-error response.
- **Partition tolerance**: the system keeps operating despite lost messages between nodes.
- **PACELC**: if Partition, choose A or C; Else, choose Latency or Consistency.
- **Consistency models**, strongest to weakest: linearizable, sequential, causal, read-your-writes / monotonic reads (session guarantees), eventual.
- **Quorum**: majority agreement (2 of 3, 3 of 5). Consensus protocols: Raft (etcd), Paxos (Spanner, Chubby), ZAB (ZooKeeper).
- **Last-writer-wins (LWW)**: keep the write with the highest timestamp; simple, loses concurrent updates, depends on clocks.
- **Vector clock**: per-node counters attached to each version; tells "happened before" from "concurrent".
- **CRDT**: data types (counters, sets, maps) that merge automatically without conflicts.

## Trade-offs and pitfalls

- CAP is about behaviour **during a partition** only. Most of the time the real trade-off is latency vs consistency (PACELC).
- Systems aren't simply "CP" or "AP": many are tunable per request (Cassandra consistency levels, DynamoDB `ConsistentRead`, MongoDB read/write concerns).
- LWW relies on clocks; clock skew can make an older write "win". Use hybrid logical clocks or server-assigned versions.
- Eventual consistency without a conflict strategy loses data silently. Decide: LWW, merge, or surface conflicts to users.
- Strong consistency across regions costs round trips on every write (tens to hundreds of ms). Most global apps use strong consistency within a region and async replication between regions.
- Don't recite the theorem; explain which parts of the product need which guarantee and why.

## Interview questions

1. **Explain CAP in practical terms. Is a system "CA" possible?**
   During a network partition, a replicated system must either reject some requests to stay linearizable (CP) or keep serving and allow divergence (AP). "CA" only makes sense for a single node or a network that can't partition, which doesn't exist for distributed systems in practice. So the question is what you do when the partition happens, and PACELC reminds you that without partitions you still trade latency for consistency.

2. **Which consistency would you choose for: a bank transfer, a social feed, a shopping cart, an inventory count?**
   Bank transfer: strong consistency and transactions (a single-leader SQL database or a consensus-based store), since anomalies cost money. Social feed: eventual consistency is fine, maybe with read-your-writes so users see their own posts. Shopping cart: highly available with mergeable state (the classic Dynamo case, union merge). Inventory: eventual for display, but the final reservation at checkout must be strongly consistent (conditional write) to avoid overselling.

3. **How does DynamoDB fit into CAP, and how do you get strong consistency when you need it?**
   By default, reads are eventually consistent (cheaper, may miss a write from the last second or so). Setting `ConsistentRead=true` on GetItem/Query gives strongly consistent reads within a region (not on GSIs). Conditional writes and transactions give atomic, consistent updates. Global tables replicate asynchronously across regions (last-writer-wins), with a multi-region strong consistency option on newer versions; check the docs for current limits.

4. **What are vector clocks and what problem do they solve?**
   Each version of a value carries a map of node to counter; a node increments its entry on write. Comparing two clocks tells you whether one version descends from the other (safe to discard the older) or they're concurrent (a real conflict). They let an AP system detect conflicts instead of silently dropping data like last-writer-wins, and hand siblings to the application to merge.

5. **Why do etcd and ZooKeeper clusters run with 3 or 5 nodes, not 2 or 4?**
   They use majority quorums to stay consistent: a write needs a majority, and only the side of a partition holding a majority can make progress. With 3 nodes you tolerate 1 failure, with 5 you tolerate 2. An even number adds cost without adding fault tolerance (4 nodes still tolerate only 1), and 2 nodes tolerate none.

## Try it

```bash
cd chapters/20-cap
python3 cap_sim.py

# Edit run() to try: three replicas with majority quorum, a partition that
# isolates only one replica, or a CRDT-style merge for counters.
```

## Further reading

- Eric Brewer, CAP Twelve Years Later: How the "Rules" Have Changed: https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/
- Jepsen, consistency models: https://jepsen.io/consistency
- Amazon DynamoDB, read consistency: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html
