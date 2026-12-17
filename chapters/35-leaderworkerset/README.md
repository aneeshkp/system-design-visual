# LeaderWorkerSet

## In one minute

Some models are too big for the GPUs in one machine, so a single copy of the model runs across several pods on several nodes: one leader and its workers. Kubernetes' built-in workloads manage pods one at a time, which is wrong here, because half a model can't serve anything. LeaderWorkerSet (LWS), a Kubernetes SIG Apps project, manages each leader-plus-workers group as one unit: created together, scaled together, rolled out together, placed together and restarted together. vLLM, SGLang and llm-d use it for multi-node inference.

## How it works

These steps match the animation on the site.

1. One copy of a big model is split across a leader and two workers (`size: 3`). Together they are one replica.
2. LWS manages that group as a unit. `replicas: 2` creates a second full group, so 6 pods in total. Under the hood the controller runs a StatefulSet of leaders, and each leader gets a StatefulSet of its workers.
3. Every pod gets environment variables and labels: `LWS_LEADER_ADDRESS` (the leader's stable DNS name), `LWS_GROUP_SIZE`, `LWS_WORKER_INDEX` (0 for the leader). Workers use the leader address to join it, for example as Ray workers joining a Ray head, or as NCCL ranks.
4. Requests go to the leaders (a Service selecting `role: leader`, or an inference gateway). Each group answers as one model server.
5. A worker in group 1 fails. With `restartPolicy: RecreateGroupOnPodRestart`, LWS deletes and recreates all pods of that group, because the distributed job can't resume with one rank missing.
6. Group 1 is back. Groups also roll out one group at a time (`rolloutStrategy` with `maxUnavailable` and `maxSurge` counted in groups) and can be placed with exclusive topology, for example one group per rack or zone.

## Key terms

- **Group / replica:** one leader plus `size − 1` workers. `replicas` counts groups.
- **leaderTemplate / workerTemplate:** pod templates; if `leaderTemplate` is omitted, the worker template is used for the leader too.
- **Pod names:** leaders are `<lws>-<group>`; workers are `<lws>-<group>-<index>` (index 1 to size−1).
- **Labels:** `leaderworkerset.sigs.k8s.io/name`, `.../group-index`, `.../worker-index`, `.../group-key`.
- **restartPolicy:** `RecreateGroupOnPodRestart` (the usual choice for distributed inference) or `None`.
- **startupPolicy:** `LeaderCreated` (default; workers start once the leader pod exists) or `LeaderReady` (workers wait for the leader to be ready).
- **Exclusive placement:** the annotation `leaderworkerset.sigs.k8s.io/exclusive-topology: <topology key>` puts a whole group in one topology domain (rack, zone, NVLink domain) and keeps other groups out.
- **Subgroups:** split a group into smaller units for placement (for example, sets of pods sharing a fast interconnect).
- **Scale subresource:** HPA or KEDA can scale `replicas` (groups), not individual pods.
- **Tensor parallelism (TP):** each layer's matrices are split across GPUs; every token needs all-reduce communication between them, so TP wants the fastest interconnect (NVLink inside a node).
- **Pipeline parallelism (PP):** different layers live on different GPUs or nodes; activations flow from stage to stage, so it tolerates slower links (network between nodes) but adds pipeline bubbles.
- **Data parallelism:** more full replicas of the model; in LWS terms, more groups.
- **Expert parallelism (EP):** for mixture-of-experts models, experts are spread across GPUs, and tokens are routed to the GPUs holding their experts.

### Tensor vs. pipeline parallel, in one picture

```
Tensor parallel (inside one 8-GPU node)      Pipeline parallel (across 3 nodes)
 layer N:  [GPU0|GPU1|...|GPU7] all-reduce     node 0 (leader): layers  0-41
 layer N+1:[GPU0|GPU1|...|GPU7] all-reduce     node 1 (worker): layers 42-83   --> next stage
   -> lots of traffic, needs NVLink             node 2 (worker): layers 84-125
                                                 -> little traffic, network is fine
```

The common recipe: `--tensor-parallel-size` = GPUs per node, `--pipeline-parallel-size` = number of nodes (the LWS `size`).

### How vLLM and llm-d use LWS

- **vLLM** multi-node serving uses Ray: the leader starts a Ray head, workers join it at `LWS_LEADER_ADDRESS`, and once `LWS_GROUP_SIZE` nodes have joined, the leader starts the OpenAI-compatible server with TP inside nodes and PP across them. That is exactly what `lws.yaml` does. (Newer vLLM versions also offer multi-node modes without Ray; the LWS structure stays the same.)
- **llm-d** (a Kubernetes-native distributed inference stack built on vLLM and the Gateway API Inference Extension) uses LWS for multi-node deployments, notably wide expert-parallel serving of large MoE models and disaggregated prefill/decode, where prefill and decode run as separately scaled groups. Its inference scheduler routes requests to the best replica based on KV-cache hits and load rather than round robin.

## Trade-offs and pitfalls

- **Whole-group restarts are expensive.** Reloading hundreds of GB of weights onto many GPUs can take many minutes. Use fast model loading (local NVMe caches, pre-pulled images, streaming loaders) and keep spare capacity.
- **Gang scheduling:** if only some pods of a group fit, the rest sit Pending while expensive GPUs idle. LWS can integrate with gang-scheduling and queueing systems (for example Kueue or Volcano); plan node capacity in whole groups.
- **Topology matters:** a group spread across zones gets slow, costly inter-node traffic. Use exclusive topology placement, and on AWS use placement groups and EFA-enabled instances (p5, p4d) for the interconnect.
- **Big `/dev/shm`:** NCCL and PyTorch need a memory-backed shared memory volume; the default 64 MiB fails in odd ways.
- **Autoscaling in groups:** scaling adds a whole group (here 24 GPUs). Scale on queue depth or KV-cache utilization, not CPU, and expect minutes of lag.
- **Prefer fewer nodes:** if the model fits on one node with TP, don't add PP; multi-node is a necessity, not a goal.

## Interview questions

**1. Serve a 400B-parameter model on nodes with 8 GPUs each. Sketch the design.**
In 16-bit precision, 400B parameters is about 800 GB of weights plus KV cache, which is more than one 8×80 GB node can hold comfortably, so each model replica spans two or more nodes: tensor parallel 8 inside each node over NVLink, pipeline parallel across nodes over EFA. Each replica is one LWS group (size = node count) with `RecreateGroupOnPodRestart` and exclusive placement per rack or placement group. Run several groups for throughput, put an inference-aware gateway (Gateway API Inference Extension, llm-d's scheduler) in front, and autoscale groups on queue depth or KV-cache usage, keeping warm capacity because cold starts take minutes. Quantization (FP8) can cut the node count.

**2. Why not just use a StatefulSet with 6 replicas?**
A StatefulSet treats every pod as independent: it would restart one failed pod while its peers wait on a collective that can never complete, roll out pods one by one so a group runs mixed versions, and scale by single pods instead of whole model replicas. It also has no notion of "this pod's leader". LWS provides group-level lifecycle, the leader address and indexes, group-wise rollout and topology-aware placement.

**3. Tensor parallel vs. pipeline parallel: where does each go?**
TP splits each layer across GPUs and needs an all-reduce per layer per token, so it needs the highest-bandwidth, lowest-latency links: inside a node over NVLink. PP splits layers into stages and passes activations between them, so the traffic is far smaller and tolerates network links between nodes, at the cost of pipeline bubbles and more complex scheduling. Hence TP = GPUs per node, PP = nodes per replica.

**4. How do pods in a group find each other?**
LWS creates a headless Service so each pod has a stable DNS name, and injects `LWS_LEADER_ADDRESS` with the leader's name, `LWS_GROUP_SIZE` and `LWS_WORKER_INDEX`. Workers connect to the leader (for vLLM, as Ray workers to the Ray head; for torch distributed, as `MASTER_ADDR`) and use the index as their rank.

**5. How would you run this on EKS?**
GPU node pools via Karpenter (p5 or p4d instances) with the NVIDIA device plugin or the EKS-optimized accelerated AMI, EFA enabled for inter-node traffic and a cluster placement group for each group's nodes. Cache model weights close to the nodes (S3 with a fast loader, FSx for Lustre, or instance NVMe), pre-pull large images, install LWS from its release manifests, and front the leaders with a Gateway. Capacity reservations or Capacity Blocks for ML help guarantee the GPUs exist when you scale.

## Try it

Install the LWS controller from the project's official release manifests. Pick the latest version on the releases page (https://github.com/kubernetes-sigs/lws/releases) and follow the install guide (https://lws.sigs.k8s.io/docs/installation/):

```bash
VERSION=CHANGE_ME   # e.g. the latest tag from the releases page
kubectl apply --server-side -f https://github.com/kubernetes-sigs/lws/releases/download/$VERSION/manifests.yaml
kubectl -n lws-system get pods        # controller manager Running
kubectl get crd leaderworkersets.leaderworkerset.x-k8s.io
```

CPU-only demo on kind or minikube (no GPUs needed):

```bash
kubectl apply -f lws-demo-cpu.yaml
kubectl get pods -l leaderworkerset.sigs.k8s.io/name=demo -L leaderworkerset.sigs.k8s.io/group-index,leaderworkerset.sigs.k8s.io/worker-index
# 6 pods: demo-0, demo-0-1, demo-0-2, demo-1, demo-1-1, demo-1-2

kubectl logs demo-0        # leader: group size 3, worker index 0, its own address
kubectl logs demo-1-2      # worker 2 of group 1, resolving demo-1's address

# Group restart: delete one worker in group 1 and watch all three pods of group 1 get recreated
kubectl delete pod demo-1-2
kubectl get pods -l leaderworkerset.sigs.k8s.io/name=demo --watch
# demo-1, demo-1-1 and demo-1-2 all restart (new AGE); group 0 is untouched

# Scale in whole groups
kubectl scale leaderworkerset demo --replicas=3    # adds demo-2, demo-2-1, demo-2-2
kubectl delete -f lws-demo-cpu.yaml
```

The real `lws.yaml` needs GPU nodes (8 GPUs per pod here), a real model name in place of `CHANGE_ME/model-name`, and optionally a `hf-token` Secret for gated models. Once Ready, `kubectl port-forward svc/vllm-leader 8080` and `curl localhost:8080/v1/models`.

## Further reading

- LeaderWorkerSet documentation: https://lws.sigs.k8s.io/docs/
- LWS on GitHub (releases, examples): https://github.com/kubernetes-sigs/lws
- vLLM documentation (see the distributed / multi-node serving pages): https://docs.vllm.ai/en/latest/
- llm-d: https://llm-d.ai/
