# Sharding (partitioning)

## In one minute

Sharding splits one large dataset across several databases (shards), each holding a slice of the rows and taking a slice of the load. A **shard key** (such as `user_id`) decides which shard owns each row. It's how you scale writes and storage beyond one machine, once caching and read replicas are no longer enough. The shard key is the most important decision: it must spread data and traffic evenly and match how you query, because anything that spans shards (joins, transactions, global queries) becomes slow and complicated.

## How it works

1. Pick a shard key from the access pattern, for example `user_id`, so all of a user's orders live together.
2. A router (in the app, a proxy such as Vitess/ProxySQL, or the database itself) hashes the key to find the owning shard.
3. Queries that include the key go to exactly one shard; queries without it must scatter to all shards and gather the results.
4. To add capacity, add a shard. With `hash % N`, changing N moves almost every key. With **consistent hashing**, keys and shards sit on a ring and only about 1/N of keys move, all to the new shard.
5. Virtual nodes (many ring positions per shard) keep the spread even; hot keys still need special handling.

`consistent_hash.py` measures this with 100,000 keys: `hash % N` moves 80% of keys when going from 4 to 5 shards; consistent hashing moves about 20%, and virtual nodes cut the imbalance from 1.8x to about 1.08x. It ends with a celebrity hot-key example.

## Key terms

- **Shard key / partition key**: the column that decides placement.
- **Hash sharding**: even spread, but range queries hit every shard.
- **Range sharding**: keeps ranges together (time, alphabetical), good for scans, prone to hot spots (all new writes on the last shard).
- **Directory / lookup sharding**: a mapping table says where each tenant lives; flexible, extra lookup.
- **Consistent hashing**: ring placement; adding/removing a node moves about 1/N of keys. Variants: rendezvous (HRW) hashing, jump hash, Maglev.
- **Virtual nodes (vnodes)**: many points per physical node for evenness and smoother rebalancing.
- **Hot partition / hot key**: one key or shard gets a disproportionate share of traffic.
- **Resharding / rebalancing**: moving data when shards are added or split; online with dual writes or log-based copy.
- **Scatter-gather**: query all shards, merge results.
- **Examples**: DynamoDB partitions (automatic), Vitess (MySQL), Citus (PostgreSQL), MongoDB, Cassandra, Kafka partitions.

## Trade-offs and pitfalls

- **Bad keys**: low cardinality (country), monotonically increasing (timestamp, auto-increment with range sharding) or skewed (tenant size varies 1000x) keys create hot shards.
- **Cross-shard operations**: joins, foreign keys, unique constraints and transactions across shards need application logic, sagas or 2PC. Design so the common path is single-shard.
- **Global secondary indexes** (lookup by email when sharded by user_id) need a separate index table or service, which is itself eventually consistent.
- **Resharding is hard**: plan for it from the start (many logical shards mapped onto fewer physical hosts, so you move logical shards instead of rehashing).
- **Operational overhead**: N databases to back up, upgrade, monitor and fail over. Exhaust vertical scaling, caching and read replicas first.
- **Hot keys** defeat any hash: cache them, add write sharding (key + random suffix, fan in on read), or isolate them.

## Interview questions

1. **How do you choose a shard key for an e-commerce orders table?**
   Look at the dominant queries: "orders for this customer" and "this order by id". Sharding by `customer_id` keeps a customer's orders together (single-shard reads) and spreads well across millions of customers; embed the shard in the order id (or keep a lookup) so by-id reads route directly. Watch for giant B2B customers becoming hot shards, and plan a separate path (search index or warehouse) for cross-customer analytics.

2. **Why use consistent hashing instead of `hash(key) % N`?**
   With modulo, changing N remaps almost every key: about (N-1)/N of them, so caches go cold and data must migrate en masse. Consistent hashing places keys and nodes on a ring so adding a node only takes over the keys between it and its predecessor, about 1/N, and removing one only moves its own keys. Virtual nodes fix the uneven arcs you'd get with one point per node.

3. **How does DynamoDB handle partitioning, and how can you still get a hot partition?**
   DynamoDB hashes the partition key to place items on partitions and splits partitions automatically as data and throughput grow; adaptive capacity shifts throughput to busy partitions. You still get throttling if one partition key value receives more than a partition's per-key limits (roughly 3,000 RCU / 1,000 WCU per partition) or if keys are low-cardinality. Fix with high-cardinality keys, write sharding with suffixes, or caching with DAX.

4. **You need to add shards to a live sharded MySQL cluster. How do you do it without downtime?**
   Ideally you pre-split into many logical shards and only move some to new hosts. To move one: copy a snapshot to the target, stream changes from the binlog to catch up, verify, then switch routing for that shard with a brief write pause or dual writes, and keep the old copy until you're confident. Vitess automates this (resharding workflows with VReplication).

5. **A query needs "top 10 products by sales across all shards". How would you serve it?**
   Don't scatter-gather on every request: each shard computes its local aggregates, and a background job or stream (CDC into Kafka/Kinesis) maintains a global aggregate in a separate store or cache. If you must query live, ask each shard for its top K (with K a bit larger than 10 for safety) and merge, accepting the latency of the slowest shard.

## Try it

```bash
cd chapters/19-sharding
python3 consistent_hash.py

# Edit the script and try: more shards, 10 vs 1000 vnodes, removing two shards,
# or making the celebrity key 50% of traffic.
```

## Further reading

- Amazon DynamoDB, designing partition keys to distribute your workload: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html
- Vitess documentation (sharding MySQL): https://vitess.io/docs/
- Amazon's Dynamo paper (consistent hashing with virtual nodes): https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html
