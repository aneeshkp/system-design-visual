# Pods, Deployments and Services

## In one minute

In Kubernetes you declare the state you want ("run three copies of web:v1") and controllers keep working to make it true. A **pod** is the smallest unit: one or more containers sharing a network namespace and volumes. A **Deployment** manages a **ReplicaSet**, which keeps the right number of identical pods running and replaces any that die. A **Service** gives those changing pods one stable name and virtual IP, finding them by label. Rolling updates swap pods gradually, and readiness probes make sure traffic only reaches pods that are ready.

## How it works

These steps match the animation on the site.

1. You apply a Deployment for 3 copies of `web:v1`. The Deployment controller creates a ReplicaSet, the ReplicaSet creates 3 pods, and the scheduler places each on a node with enough requested CPU and memory.
2. A Service selects pods by the label `app=web`. Ready pods are added to its EndpointSlices; kube-proxy (or the CNI's eBPF dataplane) routes the Service's ClusterIP to them.
3. A pod crashes or its node dies. The ReplicaSet sees 2 of 3 and creates a replacement.
4. You change the image to v2. The Deployment creates a new ReplicaSet and, with `maxSurge: 1, maxUnavailable: 0`, adds one v2 pod, waits until it's ready, removes one v1 pod, and repeats.
5. Traffic keeps flowing to ready pods throughout. If v2 misbehaves, `kubectl rollout undo` scales the old ReplicaSet back up.

## Key terms

- **Reconciliation / control loop:** observe actual state, compare with desired, act, repeat.
- **Pod:** containers that share an IP, localhost and volumes. Pods are disposable; their IPs change.
- **ReplicaSet:** keeps N pods matching a selector. You rarely create one directly.
- **Deployment:** manages ReplicaSets to give rollouts, history and rollback.
- **maxSurge / maxUnavailable:** how many extra pods may exist, and how many may be unavailable, during a rollout.
- **Labels and selectors:** how Services, ReplicaSets and NetworkPolicies find pods.
- **Service types:** ClusterIP (internal), NodePort (a port on every node), LoadBalancer (cloud load balancer, an NLB on EKS via the AWS Load Balancer Controller), ExternalName (DNS alias), headless (`clusterIP: None`, DNS returns pod IPs).
- **Probes:** readiness (gates traffic), liveness (restarts the container), startup (holds off liveness for slow starters).
- **Requests and limits:** requests are what the scheduler reserves and what HPA percentages use; limits cap usage (memory over limit = OOMKilled, CPU over limit = throttled).
- **QoS classes:** Guaranteed (requests = limits), Burstable, BestEffort (no requests; evicted first).
- **Ingress / Gateway API:** HTTP routing from outside the cluster to Services.

## Trade-offs and pitfalls

- **Liveness probes that check dependencies** (the database) cause restart storms during an outage. Liveness should only answer "is this process stuck?".
- **No readiness probe** means pods get traffic before they can serve, causing errors on every rollout and scale-up.
- **Zero-downtime needs more than a rolling update:** graceful shutdown on SIGTERM, a short `preStop` sleep so endpoint removal propagates, and a PodDisruptionBudget for node drains.
- **CPU limits** cause throttling and latency spikes even when the node is idle; many teams set CPU requests but no CPU limit. Always set a memory limit.
- **`latest` tags** make rollouts and rollbacks unpredictable. Pin versions or digests.
- **Selectors are immutable** on Deployments; changing them means recreating the Deployment.
- **Spread replicas** across nodes and zones with `topologySpreadConstraints` or anti-affinity, or three replicas can land on one node.
- **Rollback only covers the pod template.** ConfigMap changes, database migrations and other resources aren't rolled back by `rollout undo`.

## Interview questions

**1. What is reconciliation, and why does it matter?**
Kubernetes stores desired state in the API server, and controllers continuously compare it with actual state and act to remove differences. That makes the system self-healing (a dead pod is replaced without anyone acting) and declarative (you describe the end state, not the steps). It also means manual changes drift back, which is why GitOps tools apply the same idea to the manifests themselves.

**2. How do you get a genuinely zero-downtime rollout?**
Use a rolling update with `maxUnavailable: 0` and a correct readiness probe, so old pods only go away once new ones serve. Handle SIGTERM gracefully and add a short `preStop` sleep, because endpoint removal and load balancer deregistration are asynchronous. On EKS with the AWS Load Balancer Controller in IP mode, also use pod readiness gates and tune the target group deregistration delay, and keep schema changes backward compatible across the two versions running side by side.

**3. A pod is in CrashLoopBackOff. How do you debug it?**
`kubectl describe pod` for events and the last state (exit code, OOMKilled), then `kubectl logs <pod> --previous` for the crashed container's output. Check config: missing env vars, ConfigMaps or Secrets, wrong command. If the exit code is 137 with OOMKilled, raise the memory limit or fix the leak; if a liveness probe is killing it, check probe timing against startup time and consider a startup probe.

**4. Readiness vs. liveness vs. startup probes?**
Readiness decides whether the pod receives traffic, and failing it removes the pod from Service endpoints without restarting it. Liveness restarts the container when it fails, for deadlocks and stuck processes. Startup probes disable the other two until the app has started, so slow-starting apps (JVMs, model servers) aren't killed during boot.

**5. How does a request reach a pod from the internet on EKS?**
A typical path: Route 53 to an ALB created by the AWS Load Balancer Controller from an Ingress or Gateway resource; in IP target mode the ALB sends straight to pod IPs (the VPC CNI gives pods real VPC IPs); otherwise it goes to a NodePort and kube-proxy forwards it. Inside the cluster, Service ClusterIPs are virtual IPs that kube-proxy's iptables/IPVS rules translate to a ready endpoint.

## Try it

On kind (`kind create cluster`) or minikube (`minikube start`):

```bash
kubectl apply -f deployment.yaml -f service.yaml
kubectl get deploy,rs,pods -l app=web -o wide
kubectl get endpointslices -l kubernetes.io/service-name=web

# Self-healing: delete a pod and watch a replacement appear
kubectl delete $(kubectl get pod -l app=web -o name | head -1) --wait=false
kubectl get pods -l app=web --watch     # Ctrl+C when 3 are Running again

# Call the Service from inside the cluster
kubectl run curl --rm -it --image=curlimages/curl:8.10.1 --restart=Never -- curl -sI http://web

# Rolling update
kubectl set image deployment/web web=nginx:1.28
kubectl annotate deployment/web kubernetes.io/change-cause="nginx 1.27 -> 1.28"
kubectl rollout status deployment/web   # watch v2 pods replace v1 one at a time
kubectl get rs -l app=web               # old ReplicaSet scaled to 0, kept for rollback

# History and rollback
kubectl rollout history deployment/web
kubectl rollout history deployment/web --revision=2
kubectl rollout undo deployment/web                  # back to the previous revision
kubectl rollout undo deployment/web --to-revision=1  # or a specific one
kubectl rollout status deployment/web

# Pause/resume to batch several changes into one rollout
kubectl rollout pause deployment/web
kubectl set resources deployment/web -c web --requests=cpu=150m
kubectl rollout resume deployment/web

# A bad rollout: an image that doesn't exist. maxUnavailable: 0 keeps the old pods serving.
kubectl set image deployment/web web=nginx:does-not-exist
kubectl rollout status deployment/web --timeout=60s   # times out
kubectl get pods -l app=web                           # 3 old Running + 1 ImagePullBackOff
kubectl rollout undo deployment/web
```

Ingress (needs a controller, e.g. `minikube addons enable ingress`):

```bash
kubectl apply -f ingress.yaml
curl -H 'Host: web.example.com' http://$(minikube ip)/
```

Clean up: `kubectl delete -f ingress.yaml -f service.yaml -f deployment.yaml`.

## Further reading

- Deployments: https://kubernetes.io/docs/concepts/workloads/controllers/deployment/
- Services: https://kubernetes.io/docs/concepts/services-networking/service/
- Liveness, readiness and startup probes: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
- Ingress: https://kubernetes.io/docs/concepts/services-networking/ingress/
