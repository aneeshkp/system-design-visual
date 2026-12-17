# Kafka and event streaming

## In one minute

Kafka stores events in **topics**. A topic is split into **partitions**, and each partition is an append-only log where every event gets an increasing **offset**. Producers choose a partition by hashing the event's **key**, so all events with the same key stay in order in one partition. Consumers read at their own pace and **commit** the offset they have reached. Within a **consumer group**, each partition is read by exactly one consumer, so the number of partitions caps how many consumers can work in parallel; separate groups each get every event. Events are kept for a **retention** period, not until someone reads them, so new consumers can replay history. Partitions are replicated across brokers, and `acks=all` with `min.insync.replicas` decides how many copies must exist before a write is acknowledged.

## How it works

1. The producer sends events keyed by user id. The key picks the partition, so both events for user 7 land in partition 0, in order.
2. With `acks=all`, the partition leader acknowledges only after the in-sync replicas have the events. An acknowledged write survives losing this broker.
3. In the billing group, each partition belongs to one consumer. Each reads in order and commits the next offset to read once it has done the work.
4. Consumer 1 processes offset 1 but crashes before committing. The group rebalances and Consumer 2 restarts partition 0 from offset 1, so that event runs twice: at-least-once delivery.
5. Traffic grows and lag climbs. A third consumer joins, but with only two partitions there is nothing for it to own, so it sits idle.
6. Events stay for the retention period (7 days by default) even after they are read. A new analytics group replays both partitions from offset 0.

`kafka_sim.py` runs each of these: keyed partitioning, a crash before commit that causes a duplicate (and an idempotent consumer that absorbs it), idle consumers, consumer lag with 2 to 12 consumers on 8 partitions (including the uneven-assignment case), replay by a new group, `min.insync.replicas` refusing a write, the idempotent producer dropping a retried send, and the sizing formulas.

## Key terms

- **Broker**: a Kafka server. A cluster has several; each partition has a leader on one broker and followers on others.
- **Topic / partition / offset**: named stream / ordered log within it / position of an event in that log.
- **Key**: decides the partition (default partitioner: murmur2 hash of the key modulo the partition count). Events without a key are spread across partitions.
- **Replication factor (RF)**: copies of each partition, usually 3.
- **ISR (in-sync replicas)**: replicas that are caught up with the leader.
- **acks**: `0` (do not wait), `1` (leader only), `all` (all in-sync replicas). `all` is the default in the Java client since Kafka 3.0.
- **min.insync.replicas**: with `acks=all`, the minimum ISR size for a write to succeed. RF 3 with 2 here tolerates one broker down without losing acknowledged writes.
- **Idempotent producer**: the broker tracks a producer id and per-partition sequence numbers and drops retried duplicates. On by default in the Java client since Kafka 3.0.
- **Transactions**: a producer writes to several partitions and commits consumer offsets atomically (`transactional.id`), and consumers with `isolation.level=read_committed` skip aborted data. This is how Kafka Streams offers exactly-once for read-process-write inside Kafka.
- **Consumer group**: consumers sharing a `group.id`. Partitions are divided among them; a **rebalance** reassigns partitions when members join, leave or time out.
- **Commit**: storing the group's next offset per partition (in the internal `__consumer_offsets` topic). Commit after processing for at-least-once; before processing for at-most-once.
- **Consumer lag**: log end offset minus committed offset, per partition.
- **Retention**: by time (`log.retention.hours`, 168 by default) or size. **Compaction** instead keeps the latest event per key, which suits changelogs and current state.
- **KRaft**: Kafka's built-in Raft-based metadata quorum, which replaced ZooKeeper. Kafka 4.0 removed ZooKeeper mode.

## Trade-offs and pitfalls

- **Ordering is per partition only.** Choose the key that defines what must stay in order (account, order, device). A key that is too coarse (country) creates hot partitions; no key loses ordering.
- **Partition count is hard to change.** Adding partitions changes which partition a key maps to, so ordering for existing keys breaks across the change. Size for growth up front, but not wildly: each partition costs open files, memory and leader elections.
- **More consumers than partitions do nothing.** Scale partitions first, then consumers. Autoscale consumers on lag (KEDA has a Kafka scaler), capped at the partition count.
- **Rebalances pause consumption.** Long processing that exceeds `max.poll.interval.ms` gets a consumer kicked out, which triggers another rebalance. Keep per-poll work bounded; use cooperative rebalancing and static membership to reduce churn.
- **Exactly-once has limits.** Transactions cover writes to Kafka and offset commits. Anything outside Kafka (a database, an email, a payment API) needs idempotent handling: dedupe by event id, upserts, or the outbox pattern on the producing side.
- **A poison message blocks its partition**, because the consumer cannot skip ahead without committing past it. Catch errors, send the event to a dead-letter topic, and move on.
- **acks=1 can lose acknowledged writes** if the leader dies before followers copy them. Use `acks=all` and `min.insync.replicas=2` with RF 3 for data you care about. Avoid `unclean.leader.election.enable=true` for such topics.
- **Large messages** (the default limit is around 1 MB) belong in object storage, with a pointer in the event.
- **Kafka vs a queue like SQS**: Kafka keeps an ordered, replayable log with many independent consumer groups and very high throughput, but you manage partitions, offsets and capacity (or use a managed service such as Amazon MSK or Confluent Cloud). SQS deletes messages once processed, scales without partitions, supports per-message retries, delays and dead-letter queues out of the box, and needs no capacity planning. Pick Kafka for event streams, replay and fan-out to many consumers; pick a queue for distributing independent jobs.

## Interview questions

1. **How do you guarantee that events for one order are processed in order?**
   Use the order id as the key so they all go to one partition, which a single consumer in the group reads in order. Keep the idempotent producer on (it preserves order on retries). Do not process one partition's events in parallel inside the consumer unless you keep per-key ordering there too.

2. **How many partitions would you create?**
   Measure per-partition producer throughput and per-consumer throughput, then partitions ≥ max(target ÷ producer rate, target ÷ consumer rate), with headroom for growth because adding partitions later remaps keys. For 200 MB/s with 20 MB/s per partition and 10 MB/s per consumer, that is 20, so perhaps 30 to 40 for growth.

3. **What does exactly-once mean in Kafka?**
   The idempotent producer removes duplicates from retries, and transactions make "consume, process, produce and commit offsets" atomic, so within Kafka each input affects the output once. It does not cover side effects in other systems. For those, consume at-least-once and make the handler idempotent, for example by storing processed event ids in the same database transaction as the change.

4. **Consumer lag keeps growing. What do you do?**
   Check whether lag is on all partitions or a few (a hot key or a stuck consumer). If it is everywhere, add consumers up to the partition count, speed up processing (batching, fewer remote calls), or add partitions. If one partition, look for a poison message, a hot key or a slow downstream call.

5. **Kafka or SQS for sending order confirmation emails?**
   SQS fits well: each email is an independent job, it needs retries and a dead-letter queue, and nobody needs to replay old emails. If the same order events also feed analytics, search indexing and fraud checks, publish them to Kafka (or SNS fanning out to queues) and let each consumer group read independently.

6. **How do you avoid losing data in Kafka?**
   RF 3, `acks=all`, `min.insync.replicas=2`, the idempotent producer, no unclean leader election, replicas spread across availability zones, and consumers that commit only after processing. Monitor under-replicated partitions.

## Try it

```bash
cd chapters/23-kafka
python3 kafka_sim.py

# With a throwaway local Kafka (for example the official apache/kafka container), if you have one:
#   kafka-topics.sh --bootstrap-server localhost:9092 --create --topic orders --partitions 3 --replication-factor 1
#   kafka-console-producer.sh --bootstrap-server localhost:9092 --topic orders \
#       --property parse.key=true --property key.separator=:
#   (type lines like  user7:created)
#   kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic orders --group billing --from-beginning
#   kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group billing   # shows LAG per partition
```

## Further reading

- Apache Kafka documentation: https://kafka.apache.org/documentation/
- Kafka design (log, replication, delivery semantics): https://kafka.apache.org/documentation/#design
- Producer configs (acks, enable.idempotence): https://kafka.apache.org/documentation/#producerconfigs
- Consumer configs: https://kafka.apache.org/documentation/#consumerconfigs
- Amazon MSK developer guide: https://docs.aws.amazon.com/msk/latest/developerguide/what-is-msk.html
- KEDA Apache Kafka scaler: https://keda.sh/docs/latest/scalers/apache-kafka/
