# Idempotency, outbox and sagas

## In one minute

In a distributed system, requests time out without telling you whether they worked, so clients, load balancers, queues and SDKs retry. Every important write will sometimes arrive twice. An operation is **idempotent** when doing it twice has the same effect as doing it once. Three patterns make real systems behave that way. **Idempotency keys** let a server recognise a retry and return the first result instead of charging again. The **transactional outbox** solves the dual-write problem: the business change and the event that announces it commit in one local database transaction, and a relay publishes the event afterwards. **Sagas** replace a distributed transaction across services with a chain of local transactions, each paired with a **compensating action** that undoes it if a later step fails.

## How it works

1. The client sends `POST /orders` with `Idempotency-Key: k1`. The service saves the key, creates order 77 and stores the response under the key. The reply is lost on the way back.
2. The client retries with the same key. The service finds k1 and returns the stored response. No second order is created.
3. Publishing straight to a broker after the commit could be lost in a crash. Instead the order row and an outbox row commit in one transaction.
4. A relay reads unsent outbox rows, publishes them and marks them sent. If it crashes before marking, it publishes again, so consumers dedupe by event id.
5. Saga by choreography: Payment charges the card and emits `Paid`. Inventory reacts, but the item is out of stock.
6. Inventory emits `OutOfStock`. Payment runs its compensation and refunds; the order service cancels the order. No lock was held across services.

The scripts in this folder:

- `idempotency_keys.py`: a payment API on SQLite. Without keys, a lost response plus a retry charges twice. With keys, the retry gets the same status and body; two simultaneous copies get one charge and a 409; a reused key with a different body gets a 422; old keys are purged.
- `outbox_saga.py`: a crash between the database write and the publish loses an event; the outbox fixes it; a relay crash publishes twice and an idempotent consumer sends one email instead of two; an orchestrated saga refunds the payment when stock reservation fails.

## Key terms

- **Idempotent operation**: same effect whether applied once or many times. `PUT` and `DELETE` are meant to be; `POST` usually is not without a key.
- **Idempotency key**: a unique value the client generates per operation (often a UUID) and reuses on every retry. The server stores key, request fingerprint, status and response.
- **Request fingerprint**: a hash of the request body, to reject a key reused for a different request.
- **Recovery point**: for multi-step work, the server records how far it got under the key so a retry can resume instead of restarting.
- **Dual-write problem**: updating two systems (a database and a broker, or two databases) without a shared transaction; a crash in between leaves them inconsistent.
- **Transactional outbox**: an `outbox` table written in the same transaction as the business change; a relay publishes its rows.
- **Relay / message relay**: a poller (`SELECT ... WHERE sent = false ORDER BY id`) or change data capture reading the database log (Debezium's outbox event router).
- **Inbox / processed-events table**: the consumer side; store handled event ids in the same transaction as the consumer's change.
- **Saga**: a sequence of local transactions across services, with compensations run in reverse when a step fails.
- **Compensating action**: a business-level undo (refund, release stock, cancel booking). It is a new action, not a rollback, and other parties may already have seen the earlier state.
- **Orchestration**: one coordinator (a service or a workflow engine such as AWS Step Functions or Temporal) tells each participant what to do and tracks progress.
- **Choreography**: no coordinator; each service listens for events and emits its own.
- **Two-phase commit (2PC)**: a coordinator asks all participants to prepare, then to commit. Atomic, but participants hold locks while they wait and block if the coordinator disappears.

## Trade-offs and pitfalls

- **Generate the key on the client, per operation**, not per HTTP attempt. A key generated inside the retry loop is useless.
- **Claim the key before doing the work**, with a unique constraint, so two concurrent copies cannot both run. Return 409 (or wait) for a copy that arrives while the first is still running.
- **Store the response in the same transaction as the business change.** Otherwise a crash between them leaves a charge with no recorded result, or a result with no charge.
- **Handle keys stuck in "started"** after a crash: let them expire after a short timeout, or record recovery points so a retry can continue.
- **Keys need a retention window**, often 24 hours or more. Clients must stop retrying well before it ends, or a late retry is treated as new.
- **Propagate idempotency downstream.** If your handler calls a payment provider, pass a key derived from yours so that call is idempotent too.
- **The outbox gives at-least-once publishing**, not exactly-once. Consumers must still dedupe. Order is kept per aggregate if the relay publishes in commit order and uses the aggregate id as the message key.
- **Outbox tables grow.** Delete or archive sent rows. Polling adds latency and load; CDC avoids polling but adds infrastructure.
- **Sagas give up isolation.** Between steps, other requests can see partial results (a charged order with no stock). Use visible intermediate states (`pending`), semantic locks, or reorder steps so the step most likely to fail comes first and the hard-to-undo step (shipping) comes last.
- **Compensations can fail too.** Make them idempotent and retry them until they succeed; alert a person if they keep failing.
- **Choreography is hard to follow** once there are many steps and services. Orchestration puts the flow in one place at the cost of a central component.
- **Why not 2PC across services?** Participants hold locks until the coordinator decides, a slow or failed participant blocks everyone, the coordinator itself is a failure point, and most brokers, SaaS APIs and NoSQL stores cannot take part in an XA transaction anyway.

## Interview questions

1. **Design the payment endpoint so a double-click or a retry never charges twice.**
   The client creates an idempotency key per checkout attempt and sends it on every retry. The server inserts the key (unique) with a request hash and status `started`, charges with the provider using a derived key, then in one transaction records the charge and stores the response under the key. Repeats with the same key return the stored response; a different body returns 422; a concurrent copy gets 409. Keys expire after a retention window.

2. **An order service must save the order and publish OrderPlaced. How do you make that reliable?**
   Write the order and an outbox row in the same database transaction. A relay (polling or CDC with Debezium) publishes outbox rows in order and marks them sent. A relay crash can republish, so consumers keep a processed-events table and skip ids they have seen.

3. **Placing an order touches payment, inventory and shipping, each with its own database. How do you keep them consistent?**
   A saga: charge, reserve, book, each a local transaction with a compensation (refund, release, cancel). On failure, run compensations in reverse. Use orchestration (a workflow engine or an order-saga service) for visibility, make every step idempotent, and design the order's states so users see `pending` until the saga finishes.

4. **Why not use a distributed transaction (2PC) instead?**
   It couples availability: every participant must be up, and they hold locks while waiting for the coordinator, so latency and failures spread. Many systems in the path cannot take part at all. Sagas trade isolation for availability and loose coupling, which suits services owned by different teams.

5. **How long should you keep idempotency keys?**
   Longer than the longest retry window of every client, including queues with delayed redelivery. Payment APIs commonly keep them for at least a day. Storage is requests per second × retention × record size, so 500 writes a second kept for a day at about 1 KB each is around 43 GB; a TTL index or a key-value store with expiry handles cleanup.

6. **Is exactly-once delivery possible?**
   Not over an unreliable network in general: a sender cannot tell a lost message from a lost acknowledgment. What systems offer is at-least-once delivery plus idempotent processing, which gives an exactly-once effect. Kafka transactions provide this inside Kafka; anything outside still needs idempotency.

## Try it

```bash
cd chapters/24-idempotency
python3 idempotency_keys.py
python3 outbox_saga.py
```

Change `crash_between=(i == 3)` or the `fail_on=` argument in `outbox_saga.py` to see other failure points, for example make shipping fail so both the refund and the stock release run.

## Further reading

- Stripe API, idempotent requests: https://docs.stripe.com/api/idempotent_requests
- IETF draft, The Idempotency-Key HTTP header field: https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/
- AWS Builders' Library, making retries safe with idempotent APIs: https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
- AWS Prescriptive Guidance, transactional outbox pattern: https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html
- AWS Prescriptive Guidance, saga patterns: https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga.html
- Debezium outbox event router: https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html
