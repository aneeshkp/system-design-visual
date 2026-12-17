#!/usr/bin/env python3
"""Estimate GPU memory and GPU count for serving an LLM. Standard library only."""
import argparse
import math

PRESETS = {
    # name: (params in billions, layers, kv heads, head dim)
    "llama3-8b": (8, 32, 8, 128),
    "llama3-70b": (70, 80, 8, 128),
    "llama3-405b": (405, 126, 8, 128),
}


def kv_bytes_per_token(layers, kv_heads, head_dim, kv_bytes):
    return 2 * layers * kv_heads * head_dim * kv_bytes      # key + value


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--preset", choices=PRESETS, default="llama3-70b")
    p.add_argument("--bytes", type=float, default=2, help="bytes per weight: 2 BF16, 1 FP8, 0.5 INT4")
    p.add_argument("--kv-bytes", type=float, default=2, help="bytes per KV value")
    p.add_argument("--users", type=int, default=32)
    p.add_argument("--ctx", type=int, default=8192, help="tokens held per user")
    p.add_argument("--overhead", type=float, default=0.10)
    p.add_argument("--gpu-gb", type=float, default=80)
    a = p.parse_args()

    params, layers, kvh, hd = PRESETS[a.preset]
    weights_gb = params * a.bytes
    per_tok = kv_bytes_per_token(layers, kvh, hd, a.kv_bytes)
    kv_gb = per_tok * a.users * a.ctx / 1e9
    total = (weights_gb + kv_gb) * (1 + a.overhead)
    exact = total / a.gpu_gb
    tp = 1
    while tp < exact:
        tp *= 2

    print(f"Model {a.preset}: {params}B params, {layers} layers, {kvh} KV heads, head dim {hd}")
    print(f"Weights        {weights_gb:8.1f} GB  = {params}B × {a.bytes:g} bytes")
    print(f"KV per token   {per_tok / 1024:8.1f} KB  = 2 × {layers} × {kvh} × {hd} × {a.kv_bytes:g}")
    print(f"KV cache       {kv_gb:8.1f} GB  = {a.users} users × {a.ctx:,} tokens")
    print(f"Total          {total:8.1f} GB  (+{a.overhead:.0%} overhead)")
    print(f"GPUs           {exact:8.2f}     → {tp} × {a.gpu_gb:g} GB for tensor parallel")

    free = tp * a.gpu_gb / (1 + a.overhead) - weights_gb
    if free > 0:
        print(f"With {tp} GPUs, KV room ≈ {free:.0f} GB ≈ {free * 1e9 / per_tok:,.0f} tokens "
              f"≈ {free * 1e9 / per_tok / a.ctx:,.0f} users at {a.ctx:,} tokens")
    print(f"Training with Adam needs ≈ {params * 16:,.0f} GB before activations (16 bytes/param)")


if __name__ == "__main__":
    main()
