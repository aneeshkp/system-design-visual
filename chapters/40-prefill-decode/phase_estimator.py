#!/usr/bin/env python3
"""Rough, ideal-case estimate of prefill and decode time. Standard library only."""
import argparse


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--params", type=float, default=8, help="billions of parameters")
    p.add_argument("--bytes", type=float, default=2, help="bytes per weight")
    p.add_argument("--gpus", type=int, default=1, help="tensor-parallel GPUs")
    p.add_argument("--bw", type=float, default=3.35, help="memory bandwidth per GPU, TB/s (H100 SXM)")
    p.add_argument("--tflops", type=float, default=400, help="usable dense TFLOPS per GPU")
    p.add_argument("--prompt", type=int, default=2000)
    p.add_argument("--out", type=int, default=500)
    a = p.parse_args()

    flops = 2 * a.params * 1e9 * a.prompt
    prefill_s = flops / (a.tflops * 1e12 * a.gpus)
    model_bytes = a.params * 1e9 * a.bytes
    tps = a.bw * 1e12 * a.gpus / model_bytes
    tpot = 1 / tps
    print(f"Prefill: 2 × {a.params:g}B × {a.prompt:,} tokens = {flops / 1e12:,.0f} TFLOP → ≈ {prefill_s * 1000:,.0f} ms")
    print(f"Decode ceiling at batch 1: {a.bw:g} TB/s × {a.gpus} ÷ {model_bytes / 1e9:,.0f} GB ≈ {tps:,.0f} tokens/s "
          f"({tpot * 1000:.1f} ms per token)")
    print(f"Whole response ≈ {prefill_s:.2f} s + {a.out} × {tpot * 1000:.1f} ms = {prefill_s + a.out * tpot:.1f} s")
    print("\nBatching decode (weights read once per step, shared by the batch):")
    for b in (1, 8, 32, 128):
        print(f"  batch {b:>3}: up to ≈ {tps * b:>8,.0f} tokens/s total (until compute or KV memory runs out)")
    print("\nThese are ideal ceilings. Real systems land around 60 to 80% of them.")


if __name__ == "__main__":
    main()
