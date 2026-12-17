# LLM model sizing math

## In one minute

GPU memory for serving an LLM is two big piles: the **weights** and the **KV cache**. Weights = parameters × bytes per parameter. The KV cache holds a key and a value for every token in every user's context, in every layer. Add 10 to 20% overhead, divide by one GPU's memory, and round up to a tensor-parallel size (1, 2, 4 or 8).

## The formulas

| What | Formula | Example |
|---|---|---|
| Weights | parameters × bytes | 70B × 2 (BF16) = 140 GB |
| Shortcut | 2 GB per billion params at 16-bit | 8B ≈ 16 GB |
| KV per token | 2 × layers × KV heads × head dim × bytes | Llama 3 70B: 2 × 80 × 8 × 128 × 2 = 320 KB |
| KV total | KV per token × users × tokens each | 32 × 8,192 × 320 KB ≈ 86 GB |
| GPUs | (weights + KV) × 1.1 ÷ GPU memory | 249 ÷ 80 ≈ 3.1 → 4 |
| Training (Adam, mixed precision) | ≈ 16 bytes per parameter + activations | 8B ≈ 128 GB before activations |

Bytes per weight: FP32 4, BF16/FP16 2, FP8/INT8 1, INT4 0.5.

## How it works

These steps match the animation on the site.

1. Weights: 70B parameters × 2 bytes = 140 GB.
2. KV per token: the "2" is one key and one value, per layer, per KV head, per dimension.
3. Multiply by every token held for every concurrent user.
4. Add overhead for activations, CUDA graphs and fragmentation.
5. Divide by GPU memory and round up to a tensor-parallel size.
6. Quantize to FP8 and both piles halve.

## Key terms

- **Parameters:** the learned numbers in the model. Read the count from the model card.
- **GQA (grouped-query attention):** many query heads share a few KV heads. Llama 3 70B has 64 query heads and 8 KV heads, so the KV cache is 8× smaller than full multi-head attention.
- **Tensor parallel (TP):** split each layer across GPUs in one node over NVLink. Usual sizes 2, 4, 8.
- **Pipeline parallel / multi-node:** split layers across nodes when one node isn't enough (see the LeaderWorkerSet chapter).
- **Quantization:** store weights (and optionally KV) in fewer bits: FP8, INT8, INT4 (AWQ, GPTQ).

## Trade-offs and pitfalls

- Long context is expensive: KV grows linearly with tokens, and 128k-token users can need more memory than the weights.
- INT4 weights save memory but can lose quality on reasoning and code. Test on your own evals.
- An FP8 KV cache doubles concurrent users, with a small accuracy risk.
- Read `num_key_value_heads`, `num_hidden_layers` and `head_dim` (or hidden_size ÷ num_attention_heads) from the model's config.json.
- Mixture-of-experts models must hold all experts in memory even though each token uses only a few.

## Interview questions

**1. Can Llama 3 8B serve 64 users at 4k context on one 24 GB GPU?**
Weights 16 GB. KV per token = 2 × 32 × 8 × 128 × 2 = 128 KB. 64 × 4,096 × 128 KB ≈ 34 GB. No: you need a 48 GB or 80 GB GPU, FP8, or fewer users.

**2. How do you fit a 405B model?**
BF16 weights ≈ 810 GB, more than one 8 × 80 GB node. Use FP8 (≈ 405 GB) on one 8-GPU node, or split across two nodes with pipeline parallelism.

**3. Why does GQA matter so much for serving cost?**
KV memory scales with KV heads. Fewer KV heads means more users per GPU, which means more tokens per dollar.

## Try it

```bash
python3 model_sizing.py                           # Llama 3 70B, 32 users × 8k, H100 80 GB
python3 model_sizing.py --preset llama3-8b --users 64 --ctx 4096 --gpu-gb 24
python3 model_sizing.py --bytes 1 --kv-bytes 1    # FP8 weights and KV
```

## Further reading

- vLLM docs on memory and quantization: https://docs.vllm.ai/
- Hugging Face model memory estimator: https://huggingface.co/docs/accelerate/usage_guides/model_size_estimator
