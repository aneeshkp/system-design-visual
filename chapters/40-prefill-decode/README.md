# Prefill and decode

## In one minute

Every LLM request runs in two phases. **Prefill** reads the whole prompt in one parallel pass, fills the KV cache and produces the first token. It is limited by compute (FLOPs). **Decode** then produces one token per step, and each step rereads all the weights. It is limited by memory bandwidth. Users feel prefill as time to first token (TTFT) and decode as streaming speed (time per output token, TPOT).

## The formulas

| What | Formula | Example |
|---|---|---|
| Prefill FLOPs | ≈ 2 × parameters × prompt tokens | 8B × 2 × 2,000 = 32 TFLOP |
| Decode ceiling, batch 1 | memory bandwidth ÷ model bytes | 3.35 TB/s ÷ 16 GB ≈ 200 tokens/s |
| Response time | TTFT + output tokens × TPOT | 0.3 s + 500 × 20 ms = 10.3 s |

## How it works

These steps match the animation on the site.

1. Prefill pushes every prompt token through the model at once. Big matrix multiplies keep the GPU's compute busy.
2. It writes a key and value per token into the KV cache and emits token one.
3. Decode reads the KV cache and the weights to make the next token, then appends one more K and V.
4. This repeats once per output token.
5. Batching many users' decode steps shares each weight read, so total throughput rises until the KV cache is full.
6. Large systems split prefill and decode onto separate GPU pools and hand the KV cache across (disaggregated serving).

## Key terms

- **TTFT:** time to first token = queueing + prefill.
- **TPOT / ITL:** time per output token, or inter-token latency.
- **Arithmetic intensity:** FLOPs per byte moved. High in prefill, low in decode at small batch sizes.
- **Chunked prefill:** split a long prompt into pieces interleaved with decode steps so other users don't stall.
- **Prefix caching:** reuse the KV cache of a shared prefix (system prompt, document) so prefill is skipped for it.
- **Speculative decoding:** a small draft model guesses several tokens and the big model checks them in one pass.

## Trade-offs and pitfalls

- RAG and long-document jobs are prefill-heavy; chatbots with long answers are decode-heavy. Size and scale for your mix.
- Bigger batches raise throughput but also raise each user's TPOT. Set an SLO for both TTFT and TPOT.
- The bandwidth formula is a ceiling; real systems reach maybe 60 to 80% of it.
- Disaggregation adds a KV transfer over the network, so it pays off mainly at large scale with long prompts.

## Interview questions

**1. Users complain the first word takes 4 seconds, then text is fast. What do you look at?**
TTFT: queue depth and prefill. Check for long prompts, missing prefix caching, too few replicas, or long prefills blocking others (turn on chunked prefill).

**2. Why does a 70B model stream slower than an 8B on the same GPUs?**
Decode rereads all the weights for each token. 140 GB per step instead of 16 GB means about 9× fewer steps per second per GPU's bandwidth.

**3. When would you run prefill and decode on separate pools?**
Long prompts with strict TPOT SLOs at large scale, where prefill bursts would otherwise slow down decode for everyone.

## Try it

```bash
python3 phase_estimator.py                                     # 8B on an H100
python3 phase_estimator.py --params 70 --gpus 4 --prompt 8000 --out 300
```

## Further reading

- vLLM chunked prefill and prefix caching: https://docs.vllm.ai/
- llm-d (Kubernetes-native distributed inference): https://llm-d.ai/
- NVIDIA Dynamo: https://github.com/ai-dynamo/dynamo
