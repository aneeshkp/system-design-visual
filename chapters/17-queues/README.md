# Queues and streams

## In one minute

A queue lets one part of a system hand off work and move on. Producers drop messages in; consumers pull them out at their own pace. That decouples services (the producer doesn't care if the consumer is slow or briefly down) and turns traffic spikes into a longer queue instead of a slower or failing site. Most queues deliver **at least once**, so the same message can arrive twice: consumers must be **idempotent**. Messages that keep failing go to a **dead-letter queue** instead of blocking everything.

## How it works

1. The producer sends a message (for example "charge order 42") and returns to the user immediately.
2. A consumer receives the message. The queue hides it from other consumers for the **visibility timeout** (say 30 seconds).
3. The consumer does the work and **deletes** the message. Only the delete makes it gone.
4. If the consumer crashes or takes longer than the timeout, the message becomes visible again and another consumer gets it: a duplicate. An idempotent consumer checks a processed-id store and skips it.
5. A poison message that fails every time is moved to a dead-letter queue after `maxReceiveCount` receives, where you can alarm on it, inspect it and redrive it after a fix.

`queue_sim.py` runs six payment messages through an SQS-style queue with two consumers: a crash before delete, a job slower than the visibility timeout, and a poison message. Without idempotency the customer is charged twice for two orders; with it, zero duplicates, and the poison message lands in the DLQ.

## Key terms

- **Queue (point-to-point)**: each message is processed by one consumer, then deleted. Amazon SQS, RabbitMQ queues.
- **Pub/sub (fan-out)**: each message goes to every subscriber. Amazon SNS, EventBridge; SNS -> multiple SQS queues is the classic fan-out.
- **Stream / log**: an ordered, durable, replayable log split into partitions; consumers track offsets; consumer groups each read every event. Kafka (Amazon MSK), Kinesis Data Streams.
- **At-most-once / at-least-once / exactly-once**: delivery guarantees. "Exactly-once" in practice means at-least-once delivery plus idempotent or transactional processing.
- **Visibility timeout** (SQS), **ack deadline**, **offset commit** (Kafka): how a consumer claims and confirms work.
- **Dead-letter queue (DLQ)** and **redrive**.
- **Ordering**: SQS standard queues are best-effort ordering; SQS FIFO orders per message group; Kafka/Kinesis order within a partition (pick the partition key accordingly).
- **Backpressure**: when consumers fall behind, the queue grows; autoscale on queue depth or age of oldest message.
- **Outbox pattern**: write the event to an outbox table in the same DB transaction as the business change, then publish it, so you never commit without publishing (or vice versa).

## Trade-offs and pitfalls

- **Duplicates are normal**: retries, crashes and timeouts all cause them. Use idempotency keys, conditional writes (`attribute_not_exists` in DynamoDB), unique constraints or upserts.
- **Visibility timeout too short** causes duplicate work; too long delays recovery after a crash. Set it above worst-case processing time and extend it for long jobs (`ChangeMessageVisibility`). For Lambda triggers, set it to at least six times the function timeout.
- **Poison messages** without a DLQ retry forever, burning money and sometimes blocking a FIFO group or partition.
- **Ordering vs throughput**: strict global ordering kills parallelism. Order only where needed, per key.
- **Dual writes** (update DB, then publish) can leave them inconsistent if the process dies in between. Use the outbox pattern or CDC.
- Queues hide failures: a consumer outage looks like a growing queue, not errors. Alarm on `ApproximateAgeOfOldestMessage` and DLQ depth.
- Message size limits (SQS 256 KB): put large payloads in S3 and send a pointer.

## Interview questions

1. **When would you choose SQS, SNS, EventBridge or Kinesis/Kafka?**
   SQS for work queues: each task handled once, buffering between services, simple scaling. SNS (often into several SQS queues) or EventBridge for fan-out of events to many independent consumers; EventBridge adds content-based routing, schemas and SaaS sources. Kinesis or Kafka/MSK when you need an ordered, replayable stream with high throughput, multiple consumer groups reading the same data, or stream processing.

2. **Your consumer charges a credit card. How do you avoid double charges with at-least-once delivery?**
   Give each payment a stable idempotency key (the order id) set by the producer. The consumer records the key with a conditional write before or atomically with the side effect, and passes the same key to the payment provider (most support idempotency keys) so a retried call returns the original result. Duplicates then become no-ops; also make the "mark done" and the delete happen after the charge succeeds.

3. **How does SQS's visibility timeout work and what happens if processing takes too long?**
   On receive, the message becomes invisible to others for the timeout and the consumer gets a receipt handle. If the consumer deletes it in time, it's gone; if not, it reappears and another consumer may process it while the first is still working, and the first's delete with its old receipt may not remove the new delivery. Fix by setting the timeout above worst-case duration, extending it with heartbeats, and keeping processing idempotent.

4. **How do you guarantee ordering for events of the same order while still processing in parallel?**
   Partition by the entity: use the order id as the SQS FIFO `MessageGroupId` or the Kafka/Kinesis partition key. Events for one order are processed in sequence, while different orders spread across groups or partitions and run in parallel. Keep consumers idempotent because retries can still re-deliver within a group.

5. **A service writes to its database and then publishes an event. Sometimes the event is missing. Why, and how do you fix it?**
   It's the dual-write problem: if the process crashes, times out or the publish fails after the DB commit, the event is lost (or, the other way round, an event is published for a rolled-back change). Use the transactional outbox: write the event to an outbox table in the same transaction, and have a relay or CDC (Debezium, DynamoDB Streams) publish it with at-least-once semantics. Consumers stay idempotent.

6. **How would you autoscale consumers for a queue on EKS?**
   Scale on queue metrics, not CPU: KEDA's SQS or Kafka scaler (queue length per pod or consumer lag) drives the HPA, with Karpenter adding nodes when pods are pending. Set a sensible max so you don't overwhelm downstream databases, and alarm on age of the oldest message as the user-facing SLO.

## Try it

```bash
cd chapters/17-queues
python3 queue_sim.py

# Real SQS with the AWS CLI (creates billable resources; placeholders shown)
# aws sqs create-queue --queue-name demo-dlq
# aws sqs create-queue --queue-name demo --attributes '{"VisibilityTimeout":"30",
#   "RedrivePolicy":"{\"deadLetterTargetArn\":\"arn:aws:sqs:us-east-1:111122223333:demo-dlq\",\"maxReceiveCount\":\"3\"}"}'
# aws sqs send-message --queue-url https://sqs.us-east-1.amazonaws.com/111122223333/demo --message-body '{"order":42}'
# aws sqs receive-message --queue-url https://sqs.us-east-1.amazonaws.com/111122223333/demo
```

## Further reading

- Amazon SQS, visibility timeout: https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html
- Amazon SQS, dead-letter queues: https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html
- Apache Kafka documentation: https://kafka.apache.org/documentation/
