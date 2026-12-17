# Design a chat system

## In one minute

Every online user keeps a WebSocket open to a gateway server. A presence service knows which gateway each user is on, kept fresh by heartbeats. When someone sends a message, a message service gives it the next sequence number for that conversation, stores it, and then fans it out: through pub/sub to the gateways that hold the recipients, or as a push notification for recipients who are offline. Delivery is at least once, so clients send a message id and drop ids they have already shown. When a client reconnects it asks for everything after the last sequence number it saw, so nothing is lost.

## Requirements

**Functional**

- 1:1 chat and group chat (say, up to a few hundred members).
- Online and last-seen status.
- Messages reach offline users later, with a push notification.
- Delivered and read receipts.
- History on every device the user signs in on.

**Non-functional**

- Low latency: a message shows up for an online recipient well under a second after it is sent.
- No lost messages, and order kept within each conversation.
- Highly available. A gateway crash should only cost its users a reconnect.
- Out of scope unless asked: end-to-end encryption, media, voice and video calls.

## Numbers

Assumptions: 50 million daily active users, 20% online at the peak hour, 40 messages sent per user a day, 3× peak, 200 bytes stored per message, heartbeats every 30 seconds, one gateway holds 100,000 connections.

| What | Math | Result |
|---|---|---|
| Concurrent connections | 50M × 20% | 10 million |
| Gateways | 10M ÷ 100,000 | 100, plus headroom for a zone loss |
| Messages a day | 50M × 40 | 2 billion |
| Messages a second | 2B ÷ 86,400 | ≈ 23,000 average, ≈ 69,000 at peak |
| Deliveries a second | 69,000 × 2 recipients | ≈ 139,000 at peak (more with big groups) |
| Heartbeats a second | 10M ÷ 30 | ≈ 333,000 |
| Storage | 2B × 200 B | 400 GB a day, about 146 TB a year before replication |

Two things stand out. Heartbeats outnumber messages, so presence must be a cheap in-memory write (a Redis key with a TTL), not a database row. And storage grows fast, so messages need a store that scales by adding nodes and keeps old data on cheaper storage.

## API

```
WebSocket  wss://chat.example/ws        (after login, token in the first frame)

client → server
  {"type":"send", "conv":"c7", "client_msg_id":"m1", "text":"hi"}
  {"type":"read", "conv":"c7", "up_to_seq":43}
  {"type":"heartbeat"}

server → client
  {"type":"ack",  "client_msg_id":"m1", "seq":42}
  {"type":"msg",  "conv":"c7", "seq":42, "msg_id":"...", "from":"alice", "text":"hi"}
  {"type":"receipt", "conv":"c7", "user":"bob", "read_up_to":43}

HTTP (for sync and history)
  GET  /conversations/{conv}/messages?after_seq=42&limit=100
  POST /conversations            {"members":[...]}  creates a group
```

## Data model

Wide-column (Cassandra or ScyllaDB):

```sql
CREATE TABLE messages (
  conversation_id text,
  seq             bigint,
  message_id      text,      -- the client's id, for dedupe
  sender_id       text,
  body            text,
  sent_at         timestamp,
  PRIMARY KEY ((conversation_id), seq)
) WITH CLUSTERING ORDER BY (seq DESC);
```

One partition per conversation, newest first, so "latest 50 messages" and "everything after seq 42" are single-partition reads. Very busy conversations can be bucketed by month, `PRIMARY KEY ((conversation_id, month), seq)`, to keep partitions a sane size.

Supporting data:

- `conversations(conversation_id, type, created_at)` and `members(conversation_id, user_id, last_read_seq)` in Postgres.
- `user_conversations(user_id, conversation_id, last_message_at)` for the inbox list.
- Presence in Redis: `presence:{user_id} = gateway_id` with a 60-second TTL refreshed by each heartbeat.
- Sequence counters: a per-conversation counter (a Redis `INCR` or a lightweight transaction on the conversation row).

Postgres partitioned by `conversation_id` hash is a fine choice at smaller scale and gives you transactions and joins. Wide-column wins when writes and storage grow into hundreds of terabytes.

## High-level design

These steps match the animation on the site.

1. **Connect.** Each user opens a WebSocket to a gateway behind a load balancer. The gateway records `user → gateway` in presence and refreshes it with heartbeats.
2. **Send.** The sender includes its own message id. The message service gets the next sequence number for the conversation, writes the message, then acks the sender with the sequence number.
3. **Fan out.** The service publishes to each recipient's channel. The gateway holding that recipient is subscribed and pushes the message down the socket.
4. **Dedupe.** Delivery is at least once. Retries may send a message twice; the client keeps seen message ids and drops repeats.
5. **Offline.** When heartbeats stop, presence marks the user offline. Messages are still stored, and a push notification goes out through APNs or FCM.
6. **Reconnect and receipts.** The client asks for everything after its last sequence number. Read receipts are small messages that travel back the same way.

## Deep dives

**Why per-conversation sequence numbers.** A global order would need one counter for every message in the system. Users only see order inside a conversation, so give each conversation its own counter. Clients can then spot a gap (they have 41 and 43, so 42 is missing) and fetch it. Assign the number in one place for each conversation, for example by routing every message for a conversation to the same partition of the message service (Kafka partition key = conversation_id) or with an atomic increment.

**Fan-out across gateways.** Options: Redis pub/sub with a channel per user or per gateway, or Kafka with a topic per gateway. Per-gateway channels mean 100 subscriptions instead of 10 million. The service looks up presence, finds `gateway 17`, and publishes to `gw:17`. Redis pub/sub does not keep messages, so if a gateway misses one the client catches up on the next sync. That is why storage, not the bus, is the source of truth.

**Groups.** For a group of 200, one send means 199 deliveries. Small groups fan out on write like above. Very large channels (thousands of members) work better as fan-out on read: store once and let clients pull when they open the channel, the same trade-off as a news feed.

**Delivery guarantees.** "Exactly once" over a network is not achievable on its own. Use at-least-once delivery plus idempotency: the client message id makes the store write idempotent, and the recipient's seen-id set makes display idempotent. The combination looks like exactly once to the user.

**Presence at scale.** 333,000 heartbeats a second is a lot of writes. Keep them in memory with a TTL, and send presence changes to friends lazily: only to users who have the chat open, and batched. Many apps show "last seen" rather than live status for that reason.

**Multiple devices.** Presence maps a user to a set of connections. Each device tracks its own last seen sequence per conversation and syncs independently.

## Trade-offs and pitfalls

- **Sticky, stateful gateways.** Deploys and crashes drop connections. Clients must reconnect with backoff and jitter, or 100,000 clients reconnect in the same second.
- **Acking before storing** loses messages on a crash. Store first, then ack.
- **Ordering by client clocks** breaks: phones have wrong clocks. Use the server's sequence number for order and the client time only for display.
- **Hot conversations.** A giant group concentrates writes on one partition. Bucket by time, or treat it as a broadcast channel.
- **Push notifications** are best effort and rate limited by Apple and Google. Never rely on them for delivery; the sync on reconnect is what guarantees it.

## Interview questions

**1. Why WebSockets and not polling?**
A server needs to push messages the moment they arrive. Polling either adds delay or wastes requests. A WebSocket keeps one connection open for both directions. Server-sent events plus HTTP posts can also work.

**2. How does a message reach a user on a different gateway?**
Presence says which gateway holds them. The message service publishes to that gateway's channel on a pub/sub bus, and the gateway writes it to the socket.

**3. The recipient was offline for a day. How do they get everything, in order?**
Messages are stored with per-conversation sequence numbers. On reconnect the client sends the last sequence it saw for each conversation and fetches the rest.

**4. How do you stop duplicates when the sender retries?**
The client generates a message id. The server stores a message once per id, and receiving clients skip ids they have already shown.

**5. Which database for messages, and why?**
A wide-column store keyed by conversation and ordered by sequence handles huge write volume and makes recent history one partition read. Postgres partitioned by conversation is simpler and fine until storage and writes get very large.

## Try it

```bash
python3 chat_sim.py                          # self-test, Bob's screen and the numbers
python3 chat_sim.py --dau 200 --online 15 --msgs 60
```

The simulation runs two gateways, an in-process pub/sub bus, presence with a heartbeat timeout, per-conversation sequence numbers, a sender retry that is stored once and dropped by the recipient, an offline user who gets push notifications, a sync on reconnect that returns the missed messages in order, and a read receipt.

## Further reading

- WebSocket API (MDN): https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API
- Redis documentation: https://redis.io/docs/latest/
- Apache Cassandra documentation: https://cassandra.apache.org/doc/latest/
