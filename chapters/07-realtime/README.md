# Real-time: WebSockets, SSE and polling

## In one minute

Chat, live scores, notifications, dashboards and streamed LLM answers all need the server to send data the moment it exists. There are four common ways: **short polling** (ask every few seconds), **long polling** (ask, and the server holds the request until there is news), **server-sent events** (one long HTTP response the server keeps writing to) and **WebSockets** (a two-way connection that stays open). Pick the simplest one that fits. The big change from ordinary HTTP is that every open connection is **state** on a particular server. That changes how you size servers (by connections and memory), how you deploy (drain connections first), and how one user's message reaches another user on a different server (pub/sub between gateways).

## How it works

These steps match the animation on the site.

1. Short polling: Alice asks every few seconds whether anything is new. Most answers are empty, and news waits for the next poll.
2. A WebSocket starts as an ordinary HTTP request with `Upgrade: websocket`. The server answers `101 Switching Protocols`, and from then on the same TCP connection carries messages both ways.
3. Bob lands on Gateway 2. Both gateways subscribe to the room's channel (`SUBSCRIBE room:7` in Redis), so it doesn't matter which server each user reached. No sticky sessions are needed.
4. Alice sends a message. Gateway 1 saves it to history and publishes it. Redis delivers it to every gateway subscribed to that channel, and Gateway 2 pushes it down Bob's socket.
5. Gateway 2 is drained for a deploy: the load balancer stops sending it new connections, and it closes existing ones after a grace period. Bob misses message #43 while he waits a random backoff before reconnecting.
6. Bob reconnects, lands on Gateway 1 and sends the last event id he saw. The gateway replays #43 from history, then he is live again.

Redis pub/sub is fire-and-forget: a gateway that isn't subscribed at that moment never gets the message. That is why step 6 reads from a separate history (Redis Streams, Kafka, or the database) to fill the gap.

- `sse_server.py` is a small standard-library server with `/short`, `/poll` (long poll), `/events` (SSE with `Last-Event-ID` resume and `: ping` heartbeats) and `/publish`.
- `compare_transports.py` runs it in-process and measures requests, empty answers and delivery delay for short polling, long polling and SSE, then shows an SSE client resuming after a drop without losing events.
- `fanout_sim.py` shows pub/sub fan-out across 10 gateways, a reconnect storm with and without jitter, and the sizing formulas.

## Key terms

- **Short polling**: a normal request on a timer. Simple and cache-friendly, but wasteful, and news waits up to one interval.
- **Long polling**: the server holds the request until there is news or a timeout (often 20 to 30 seconds), then the client asks again at once.
- **Server-sent events (SSE)**: `Content-Type: text/event-stream`, lines like `id: 42` and `data: ...`, separated by blank lines. Server to client only. The browser's `EventSource` reconnects by itself and sends `Last-Event-ID`. A `retry:` line sets the reconnect delay.
- **WebSocket**: a two-way, message-framed protocol (RFC 6455) that starts with an HTTP upgrade. Used for chat, games, collaborative editing and trading screens.
- **Heartbeat**: a small message on a timer (WebSocket ping/pong frames, or an SSE comment line starting with `:`) so both sides notice dead connections and idle timeouts don't close live ones.
- **Idle timeout**: how long a load balancer or proxy keeps a quiet connection open. An AWS Application Load Balancer defaults to 60 seconds.
- **Connection draining**: before a server stops, the load balancer sends it no new connections and gives existing ones time to finish or move.
- **Pub/sub fan-out**: gateways subscribe to channels (rooms, users, topics) in Redis, NATS or Kafka, so a message published once reaches every gateway that has an interested user.
- **Backoff with jitter**: wait longer after each failed reconnect (1, 2, 4, 8 seconds, capped) and pick a random point in that window, so clients don't reconnect in a synchronized wave.
- **Resume / replay**: the client sends the last event id it saw; the server sends what it missed from a history.

## Trade-offs and pitfalls

- **Choose by direction and frequency.** Rare updates: plain polling is fine and easy to cache. One-way push: SSE works through ordinary HTTP infrastructure and reconnects for free. Frequent two-way messages: WebSockets.
- **Under HTTP/1.1, browsers limit open connections per host** (six in common browsers), and each SSE stream holds one. Over HTTP/2 many streams share one connection, so serve SSE over HTTP/2 when you can.
- **Size by connections, not requests per second.** Each open connection costs memory (buffers, TLS state, your own per-user data) and a file descriptor. Raise the process's open-file limit, and measure memory per connection with a load test.
- **Load balancers need care.** Use a layer 7 balancer that supports WebSockets, or a layer 4 one. Raise idle timeouts above your heartbeat interval. Least-connections balancing spreads long-lived connections better than round robin.
- **Sticky sessions aren't needed** if any gateway can reach any user through pub/sub and session data lives in a shared store. Stickiness makes draining and scaling harder.
- **Deploys cause reconnect storms.** Drain servers gradually, add jitter to client reconnects, and make sure the new servers can accept handshakes (TLS is CPU heavy) at the rate clients return.
- **Messages can be missed or duplicated.** Plain pub/sub drops messages for anyone not connected at that moment. Give every message an id, keep a short history, resume from the last id, and make clients ignore duplicates.
- **Ordering is per channel at best.** If order matters, route a room's messages through one partition (a Kafka partition key, one Redis stream) and number them.
- **Authenticate the connection, then keep checking.** Check the token at the upgrade, and decide what happens when it expires mid-connection. Check `Origin` on WebSocket upgrades so other sites can't open sockets with your users' cookies.

## Interview questions

1. **When would you choose SSE over WebSockets?**
   When data only flows from server to client: notifications, live scores, progress bars, streaming LLM tokens. SSE is plain HTTP, so it passes through existing proxies, CDNs and auth; `EventSource` reconnects by itself and resumes with `Last-Event-ID`. Choose WebSockets when the client also sends frequent messages, as in chat or multiplayer games.

2. **Design the delivery path for a chat app with 1 million users online.**
   Clients hold WebSocket connections to a fleet of stateless gateway servers behind a load balancer. If a load test shows a gateway holds 50,000 connections, that is about 20 gateways plus spares. Messages are written to a durable store (for history and resume) and published to a channel per room or per user in Redis pub/sub, NATS or Kafka. Each gateway subscribes to the channels of the users it holds and pushes messages down their sockets. Presence and session data live in a shared store, so no stickiness is needed.

3. **How do you deploy a new version of a WebSocket gateway without dropping everyone?**
   Roll gateways one or a few at a time. For each, mark it draining so the load balancer stops sending new connections, then close existing connections gradually with a close frame that tells clients to reconnect. Clients reconnect with backoff and jitter to other gateways and resume from their last message id. Set the pod's termination grace period long enough for this.

4. **A client was disconnected for 20 seconds. How does it catch up?**
   Every message has an increasing id per room or per user. The client remembers the last id it processed and sends it when it reconnects (`Last-Event-ID` for SSE, a field in the first message for WebSockets). The server reads newer messages from history (Redis Streams, Kafka, the database) and sends them before switching to live. The client drops any duplicates by id.

5. **Why do connections drop exactly every 60 seconds in production but not locally?**
   An idle timeout on a load balancer or proxy is closing quiet connections; AWS ALB defaults to 60 seconds. Send heartbeats more often than the shortest idle timeout on the path, or raise the timeout.

6. **What metrics do you watch on a real-time gateway fleet?**
   Open connections per server, connection rate and handshake failures, memory per server, messages in and pushes out per second, publish-to-delivery latency, send buffer backlogs (slow consumers), and reconnect rate after deploys.

## Try it

```bash
cd chapters/07-realtime
python3 compare_transports.py      # short poll vs long poll vs SSE, then resume
python3 fanout_sim.py              # pub/sub fan-out and reconnect storms

# Run the server yourself on a high local port and watch it with curl:
python3 sse_server.py --port 18765 --produce 2 &
curl -N http://127.0.0.1:18765/events                       # events stream in; Ctrl+C to stop
curl -N -H 'Last-Event-ID: 3' http://127.0.0.1:18765/events  # resume after id 3
curl -X POST --data 'hello' http://127.0.0.1:18765/publish
curl 'http://127.0.0.1:18765/poll?since=999&timeout=5'       # long poll: waits 5 s, returns []
kill %1                                                      # stop the server
```

In a browser console on a page served from the same origin, `new EventSource('/events').onmessage = e => console.log(e.lastEventId, e.data)` does the same with automatic reconnects.

## Further reading

- WHATWG HTML Standard, Server-sent events: https://html.spec.whatwg.org/multipage/server-sent-events.html
- RFC 6455, The WebSocket Protocol: https://www.rfc-editor.org/rfc/rfc6455
- MDN, The WebSocket API: https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API
- Redis, Pub/Sub: https://redis.io/docs/latest/develop/pubsub/
- AWS, Application Load Balancer connection idle timeout: https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html
