# Serving LLMs at scale

## In one minute

An LLM server is not a normal web server. Requests vary a hundredfold in cost, the GPU's memory for the KV cache decides how many users fit, and a new replica can take minutes to load. Three ideas carry most of the weight: **continuous batching** keeps the GPU full, **PagedAttention** keeps KV memory from being wasted, and a **cache-aware router** sends each request to the replica that already holds its prompt prefix and has a short queue.

## The formulas

| What | Formula | Example |
|---|---|---|
| Replicas | peak tokens/s ÷ tokens/s per replica × (1 + headroom) | 20,000 ÷ 2,500 × 1.3 → 11 |
| Users per replica | free KV memory ÷ (KV per token × average context) | 40 GB ÷ (128 KB × 4,000) ≈ 76 |
| Cost per 1M tokens | $ per hour ÷ (tokens/s × 3,600) × 1M | $4 ÷ 9M × 1M ≈ $0.44 |

## How it works

These steps match the animation on the site.

1. An inference gateway asks replicas about prefix-cache hits and queue length.
2. The request goes to the replica that already holds its prefix, so most prefill is skipped.
3. Continuous batching: at every decode step, finished sequences leave the batch and waiting ones join.
4. On a spike, the autoscaler watches queue depth or KV cache usage, not CPU, and adds a replica.
5. The new replica loads weights (minutes for big models) and then takes traffic.

## Key terms

- **vLLM, SGLang, TensorRT-LLM, TGI:** common inference servers.
- **PagedAttention:** KV cache in fixed-size pages, like virtual memory, so little memory is wasted.
- **Gateway API Inference Extension:** a Kubernetes extension that picks the model server by queue, KV usage and LoRA adapter.
- **llm-d:** Kubernetes-native distributed inference with prefix-aware scheduling and prefill/decode disaggregation.
- **LeaderWorkerSet:** runs one model across several nodes as a group (see chapter 35).
- **SLOs:** set them on TTFT, TPOT and error rate, per model.

## Trade-offs and pitfalls

- Round-robin load balancing ignores prefix caches and queue length; cache-aware routing can cut TTFT a lot when prompts share prefixes.
- Scaling to zero saves money but cold starts take minutes. Keep warm capacity for interactive traffic.
- Bigger batches mean more throughput and worse per-user latency. Tune max batch size against your TPOT SLO.
- Pull weights from a nearby cache (a PVC, node-local disk or object store in the same region), not from the internet on every start.
- Never bake model-hub tokens into images. Mount them from a Secret.

## Interview questions

**1. Design an internal chat service for 5,000 employees on a 70B model.**
Gateway with auth and rate limits, cache-aware scheduler, vLLM replicas with TP 4 on H100s, KEDA or HPA on queue depth, warm minimum replicas, dashboards on TTFT/TPOT, cost per million tokens per team.

**2. Why is CPU a bad autoscaling metric here?**
The GPU is the bottleneck and CPU stays low while requests queue. Use waiting requests, KV cache usage or TTFT.

**3. What changes with multi-node models?**
Each replica is a group of pods (LeaderWorkerSet) that must start, scale and fail together.

## Try it

```bash
python3 batching_sim.py              # static vs continuous batching
kubectl apply -f vllm-deployment.yaml   # needs a GPU node; edit the model and Secret name first
```

`vllm-deployment.yaml` reads the model-hub token from a Secret named `hf-token` that you create yourself. Nothing secret is stored in this repo.

## Further reading

- vLLM: https://docs.vllm.ai/
- Gateway API Inference Extension: https://gateway-api-inference-extension.sigs.k8s.io/
- llm-d: https://llm-d.ai/
