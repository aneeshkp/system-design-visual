#!/usr/bin/env python3
"""An SQS-style queue: at-least-once delivery, visibility timeout, retries,
a dead-letter queue, and an idempotent consumer.

Simulated clock in seconds; runs instantly.

Scenario: 6 "charge card" messages.
- msg 2: the consumer crashes after charging but before deleting the message,
  so the message comes back and would charge twice without idempotency.
- msg 4: processing takes longer than the visibility timeout, so a second
  consumer gets a duplicate while the first is still working.
- msg 5: a poison message that always fails; after 3 receives it moves to
  the DLQ.

Run: python3 queue_sim.py
"""
from collections import deque


class Queue:
    def __init__(self, visibility_timeout=30, max_receive_count=3, dlq=None):
        self.visibility_timeout = visibility_timeout
        self.max_receive_count = max_receive_count
        self.dlq = dlq
        self.ready = deque()
        self.inflight = {}  # receipt -> (msg, invisible_until)
        self.receipts = 0

    def send(self, msg_id, body):
        self.ready.append({"id": msg_id, "body": body, "receive_count": 0})

    def _requeue_expired(self, now):
        for receipt, (msg, until) in list(self.inflight.items()):
            if until <= now:
                del self.inflight[receipt]
                if msg["receive_count"] >= self.max_receive_count and self.dlq is not None:
                    self.dlq.ready.append(msg)
                    print(f"    t={now:>3}s  {msg['id']} received {msg['receive_count']}x -> moved to DLQ")
                else:
                    self.ready.append(msg)
                    print(f"    t={now:>3}s  visibility timeout: {msg['id']} is visible again")

    def receive(self, now):
        self._requeue_expired(now)
        if not self.ready:
            return None
        msg = self.ready.popleft()
        msg["receive_count"] += 1
        self.receipts += 1
        receipt = f"r{self.receipts}"
        self.inflight[receipt] = (msg, now + self.visibility_timeout)
        return receipt, msg

    def delete(self, receipt):
        # Deleting with a stale receipt (message already redelivered) does nothing.
        return self.inflight.pop(receipt, None) is not None

    def __len__(self):
        return len(self.ready) + len(self.inflight)


class PaymentConsumer:
    def __init__(self, name, processed_ids, charges, idempotent=True):
        self.name = name
        self.processed = processed_ids  # shared store, e.g. a DynamoDB table
        self.charges = charges
        self.idempotent = idempotent

    def handle(self, msg):
        if msg["body"].get("poison"):
            raise ValueError("malformed payload")
        if self.idempotent:
            # In real life: a conditional put (attribute_not_exists) or a unique
            # constraint, done atomically with the side effect where possible.
            if msg["id"] in self.processed:
                return "duplicate, skipped"
            self.processed.add(msg["id"])
        self.charges.append(msg["id"])
        return f"charged {msg['body']['amount']}"


def run(idempotent):
    title = "idempotent consumer" if idempotent else "NON-idempotent consumer"
    print(f"=== {title} ===")
    dlq = Queue()
    q = Queue(visibility_timeout=30, max_receive_count=3, dlq=dlq)
    for i in range(1, 7):
        q.send(f"msg-{i}", {"amount": 10 * i, "poison": i == 5})
    processed, charges = set(), []
    workers = [PaymentConsumer("w1", processed, charges, idempotent),
               PaymentConsumer("w2", processed, charges, idempotent)]
    crashed_once = set()
    slow = {}  # receipt -> (consumer, msg, finish_time)
    now = 0
    while (len(q) or slow) and now < 300:
        # finish slow jobs
        for receipt, (w, msg, done_at) in list(slow.items()):
            if done_at <= now:
                result = w.handle(msg)
                deleted = q.delete(receipt)
                print(f"    t={now:>3}s  {w.name} finished slow {msg['id']}: {result}; "
                      f"delete {'ok' if deleted else 'failed (receipt expired)'}")
                del slow[receipt]
        for w in workers:
            if any(sw is w for sw, _, _ in slow.values()):
                continue  # busy
            got = q.receive(now)
            if not got:
                continue
            receipt, msg = got
            tag = f"{w.name} got {msg['id']} (receive #{msg['receive_count']})"
            if msg["id"] == "msg-4" and msg["receive_count"] == 1:
                print(f"    t={now:>3}s  {tag}: slow job, needs 45s (> 30s timeout)")
                slow[receipt] = (w, msg, now + 45)
                continue
            try:
                result = w.handle(msg)
            except ValueError as exc:
                print(f"    t={now:>3}s  {tag}: FAILED ({exc}); not deleted, will retry")
                continue
            if msg["id"] == "msg-2" and msg["id"] not in crashed_once:
                crashed_once.add(msg["id"])
                print(f"    t={now:>3}s  {tag}: {result}, then CRASHED before delete")
                continue
            q.delete(receipt)
            print(f"    t={now:>3}s  {tag}: {result}; deleted")
        now += 5
    dup = len(charges) - len(set(charges))
    print(f"  charges made: {charges}")
    print(f"  duplicate charges: {dup}   DLQ: {[m['id'] for m in dlq.ready]}\n")


def main():
    print("SQS-style queue: visibility timeout 30s, maxReceiveCount 3, two consumers.\n")
    run(idempotent=False)
    run(idempotent=True)
    print("Takeaways:")
    print("- Delivery is at-least-once: crashes and slow consumers cause redelivery.")
    print("- Make consumers idempotent (processed-id table, conditional writes,")
    print("  idempotency keys at the payment provider) so duplicates are harmless.")
    print("- Set the visibility timeout above your worst-case processing time, or")
    print("  extend it while working (ChangeMessageVisibility).")
    print("- A DLQ catches poison messages so they don't block or loop forever;")
    print("  alarm on its depth and redrive after fixing the bug.")


if __name__ == "__main__":
    main()
