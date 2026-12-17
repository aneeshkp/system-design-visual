# Autoscaling with HPA

## In one minute

The Horizontal Pod Autoscaler (HPA) is a control loop that watches a metric, usually average CPU, and changes a Deployment's replica count to keep that metric near a target. CPU percent is measured against each pod's CPU *request*, so pods without requests can't be autoscaled on CPU. For signals like queue depth or requests per second you add KEDA or a Prometheus adapter. HPA only adds pods; if they don't fit on any node, Karpenter or Cluster Autoscaler adds nodes.

## How it works

These steps match the animation on the site.

1. The metrics server scrapes each pod's CPU usage (from the kubelet) about every 15 seconds; the HPA controller reads it through the metrics API.
2. Traffic rises and the pods' average CPU climbs to 90% of their request.
3. HPA computes `desired = ceil(current × metric / target)`: `ceil(2 × 90 / 50) = 4`, and sets `replicas: 4` on the Deployment.
4. The new pods start, pass their readiness probe, join the Service endpoints, and the load spreads out.
5. Traffic falls. HPA waits out the scale-down stabilization window (300 seconds by default) before removing pods, so it doesn't flap.

## Key terms

- **Target utilization:** `averageUtilization: 50` means 50% of the CPU request, averaged over ready pods.
- **Tolerance:** HPA does nothing if the ratio is within 10% of the target.
- **minReplicas / maxReplicas:** the clamp. Keep `minReplicas >= 2` for availability.
- **behavior:** per-direction policies: stabilization windows, max pods or percent per period.
- **Resource, Pods, Object, External metrics:** the four metric types in `autoscaling/v2`.
- **metrics-server:** supplies CPU/memory for `Resource` metrics. Custom metrics need an adapter (Prometheus Adapter, KEDA, CloudWatch adapter).
- **KEDA:** event-driven autoscaler that creates and drives an HPA from queues, streams, Prometheus queries and more, and can scale to zero.
- **VPA:** Vertical Pod Autoscaler, which changes requests instead of replica count. Don't run VPA and HPA on the same CPU metric.
- **Karpenter / Cluster Autoscaler:** add nodes when pods are Pending; remove underused nodes.

## Trade-offs and pitfalls

- **No requests, no CPU scaling.** The HPA shows `<unknown>` targets. Set CPU requests that reflect real usage.
- **CPU is a lagging signal** for I/O-bound services. Requests per second, in-flight requests or queue depth often track load better.
- **Cold starts add up:** image pull, JVM warm-up, model load, then node provisioning if pods are Pending. A spike can be over before capacity arrives. Keep headroom, use a lower target, or pre-scale for known events.
- **GPU inference:** CPU tells you nothing. Scale on queue depth, pending requests, or KV-cache utilization, and keep warm replicas because model load is slow.
- **Don't fight the HPA:** if your GitOps tool also sets `replicas`, every sync resets it. Remove `replicas` from the managed manifest or have Argo CD ignore that field.
- **Scale-down disruption:** use a PodDisruptionBudget, graceful shutdown (`preStop`, `terminationGracePeriodSeconds`), and connection draining.
- **Downstream limits** don't autoscale: 10x pods may mean 10x database connections.

## Interview questions

**1. Two pods at 90% CPU with a 50% target. What does HPA do, and what can go wrong next?**
It computes `ceil(2 × 90 / 50) = 4` and sets four replicas. If the nodes have no spare capacity, the two new pods go Pending; Karpenter (on EKS) or Cluster Autoscaler sees unschedulable pods and launches nodes, which takes a minute or two plus image pull time. Meanwhile the existing pods stay overloaded, so you want headroom, a sensible target and fast-starting images.

**2. Why does the HPA wait five minutes before scaling down?**
The scale-down stabilization window takes the highest recommendation seen in the last 300 seconds. Traffic is noisy, and removing pods during a brief dip means scrambling to add them back (and paying cold-start costs) a minute later. Scale-up defaults to no window so it reacts quickly.

**3. How would you autoscale a worker that reads from SQS?**
CPU is a poor proxy, so I'd use KEDA's SQS scaler with a target messages-per-replica, authenticated through IRSA or EKS Pod Identity rather than static keys. KEDA can also scale to zero when the queue is empty. I'd make the worker idempotent and set the visibility timeout above the processing time so scale-in doesn't duplicate work badly.

**4. How would you autoscale an LLM inference service on GPUs?**
Not on CPU or even raw GPU utilization, which sits high during decoding regardless of queueing. Scale on request queue length, waiting requests, or KV-cache utilization exported by the server (for example vLLM's Prometheus metrics) through KEDA or a Prometheus adapter. GPU nodes and model loading are slow, so keep a minimum of warm replicas and use an inference-aware gateway to route around busy replicas.

**5. HPA shows `<unknown>/50%`. How do you debug it?**
Check that metrics-server is running (`kubectl top pods` works), that every container in the pod has a CPU request, and that the pods are ready. `kubectl describe hpa` shows events like `FailedGetResourceMetric`. For custom metrics, check the adapter's APIService with `kubectl get apiservice`.

## Try it

Needs a kind or minikube cluster with metrics-server (`minikube addons enable metrics-server`, or install it from the kubernetes-sigs/metrics-server release manifest; on kind you usually add the `--kubelet-insecure-tls` argument).

```bash
kubectl apply -f deployment.yaml -f service.yaml -f hpa.yaml
kubectl get hpa php-apache --watch          # leave running in one terminal

# In a second terminal: generate load
kubectl run load-generator --rm -it --image=busybox:1.36 --restart=Never -- \
  /bin/sh -c "while sleep 0.01; do wget -q -O- http://php-apache; done"

# In a third terminal
kubectl get pods -l app=php-apache --watch
kubectl describe hpa php-apache             # events show each rescale and why
```

What to look for: TARGETS climbs above 50%, REPLICAS goes 2, 4, then higher (up to 10). Stop the load generator (Ctrl+C) and watch replicas stay put for about five minutes, then fall back to 2.

Formula practice, no cluster needed:

```bash
python3 hpa_math.py
```

`keda-scaledobject.yaml` is illustrative: it needs KEDA installed, a real queue URL and IAM permissions. Don't apply it as-is.

Clean up: `kubectl delete -f hpa.yaml -f service.yaml -f deployment.yaml`.

## Further reading

- Horizontal Pod Autoscaling: https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
- HPA walkthrough: https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale-walkthrough/
- KEDA documentation: https://keda.sh/docs/
- Karpenter: https://karpenter.sh/docs/
