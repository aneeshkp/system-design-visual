#!/usr/bin/env python3
"""Compare static and continuous batching on a toy workload. Standard library only.

Each request needs a random number of decode steps. A batch slot is busy until
its request finishes. Static batching waits for the whole batch to finish
before taking new work; continuous batching refills a slot as soon as it frees.
"""
import random

BATCH = 8
random.seed(7)
REQUESTS = [random.choice([20, 40, 80, 300]) for _ in range(64)]   # output tokens each


def static():
    steps, i, busy_slot_steps = 0, 0, 0
    while i < len(REQUESTS):
        batch = REQUESTS[i:i + BATCH]
        i += BATCH
        steps += max(batch)                  # everyone waits for the longest
        busy_slot_steps += sum(batch)
    return steps, busy_slot_steps / (steps * BATCH)


def continuous():
    queue = list(REQUESTS)
    slots = [queue.pop(0) for _ in range(BATCH)]
    steps, busy = 0, 0
    while any(slots) or queue:
        steps += 1
        for s in range(BATCH):
            if slots[s] == 0 and queue:
                slots[s] = queue.pop(0)      # join at any step
            if slots[s] > 0:
                slots[s] -= 1
                busy += 1
    return steps, busy / (steps * BATCH)


if __name__ == "__main__":
    total = sum(REQUESTS)
    for name, (steps, util) in (("static", static()), ("continuous", continuous())):
        print(f"{name:>10}: {steps:5d} decode steps, slots busy {util:5.1%}, "
              f"{total / steps:5.2f} tokens per step")
    print(f"\n{len(REQUESTS)} requests, {total:,} output tokens, batch of {BATCH}.")
    print("Continuous batching finishes the same work in fewer steps because short requests")
    print("don't wait for the longest one in their batch.")
