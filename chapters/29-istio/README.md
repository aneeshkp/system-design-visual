# Istio service mesh

## In one minute

A service mesh puts a proxy in the path of every service-to-service call, so the platform, not each app, handles encryption, identity, traffic routing and telemetry. Istio is the most widely used mesh: its data plane is Envoy (a sidecar per pod, or in ambient mode a per-node ztunnel plus optional waypoint proxies), and its control plane, istiod, pushes configuration and short-lived certificates to those proxies. You get mutual TLS everywhere, "who may call whom" policies, canaries, retries and timeouts, and uniform metrics and traces without changing application code. The cost is operational complexity, extra latency and extra memory.

## How it works

These steps match the animation on the site.

1. Istio places an Envoy proxy next to each app container (injected by a webhook into labelled namespaces). Init containers or the Istio CNI plugin redirect the pod's traffic through it. The apps don't change.
2. istiod pushes routing config (via the xDS APIs) and a short-lived certificate to each proxy. The certificate's identity is a SPIFFE id derived from the pod's ServiceAccount: `spiffe://cluster.local/ns/shop/sa/cart`.
3. App A makes a plain HTTP call to `payments:8080`. Its own Envoy intercepts it and picks a destination using VirtualService and DestinationRule rules (for example 90% v1, 10% v2).
4. The two Envoys connect with mTLS: traffic is encrypted, and each side proves its identity with its certificate.
5. Envoy B checks the AuthorizationPolicy (may `sa/cart` call `POST /charge`?) and hands the request to App B; otherwise it returns 403 `RBAC: access denied`.
6. Because every call passes a proxy, retries, timeouts, traffic splits, metrics (request count, duration, by source and destination) and trace spans come from the mesh.

## Key terms

- **Data plane / control plane:** the proxies that carry traffic / istiod, which configures them and acts as the mesh certificate authority.
- **Sidecar mode:** an Envoy container in every pod. Full L7 features per pod, but extra CPU and memory per pod and a restart to inject or upgrade.
- **Ambient mode:** no sidecars. A per-node **ztunnel** handles L4: mTLS, identity, L4 authorization and telemetry (with HBONE tunnelling). Optional per-namespace or per-service **waypoint** proxies (Envoy) add L7 features (HTTP routing, retries, L7 authorization) only where needed. Ambient is GA and cheaper to run; some features still differ, so check the docs for your version.
- **PeerAuthentication:** inbound mTLS mode: `STRICT` (mTLS only), `PERMISSIVE` (accept both, for migration), `DISABLE`.
- **AuthorizationPolicy:** ALLOW, DENY, CUSTOM (external authorizer) or AUDIT rules on source (principals, namespaces, IP blocks, JWT claims) and operation (methods, paths, ports). DENY is evaluated before ALLOW; if any ALLOW policy selects a workload, everything not allowed is denied.
- **RequestAuthentication:** validates end-user JWTs against a JWKS; combine with AuthorizationPolicy on `requestPrincipals` to require them.
- **VirtualService:** how requests to a host are routed: matches, weights, retries, timeouts, fault injection, mirroring.
- **DestinationRule:** what happens after routing: subsets (versions), load-balancing algorithm, connection pools, outlier detection, client TLS.
- **Gateway (Istio) / Gateway API:** ingress and egress. Istio also implements the Kubernetes Gateway API (`Gateway`, `HTTPRoute`), which is the recommended API for new setups, including canary weights via `backendRefs`.
- **ServiceEntry:** adds external services to the mesh registry, for egress control.
- **SPIFFE identity:** `spiffe://<trust domain>/ns/<namespace>/sa/<serviceaccount>`.

## Sidecar vs. ambient

| | Sidecar | Ambient |
|---|---|---|
| Proxy placement | Envoy in every pod | ztunnel per node (L4) + optional waypoint Envoys (L7) |
| Resource cost | Per-pod CPU/memory, scales with pod count | Shared per node; L7 cost only where waypoints are deployed |
| Onboarding | Label namespace, **restart pods** to inject | Label namespace, no pod restarts |
| Upgrades | Restart every workload to upgrade the proxy | Upgrade ztunnel/waypoints independently of apps |
| L7 features | Everywhere by default | Only for traffic through a waypoint |
| Blast radius | A broken sidecar affects one pod | A broken ztunnel affects every meshed pod on that node |
| Maturity | Longest track record, every feature | GA; check feature parity for your needs |

## Trade-offs and pitfalls

- **Complexity:** istiod, CRDs, upgrade procedures (canary control plane upgrades with revisions), and a new layer to debug. Adopt it for a reason (zero-trust mTLS, traffic control, telemetry), not by default.
- **Latency and resources:** each sidecar hop adds a small amount of latency (typically low single-digit milliseconds at p99) and tens of MB of memory per pod. Ambient reduces this.
- **STRICT too early** breaks clients outside the mesh (health checks from load balancers, jobs in non-injected namespaces). Go PERMISSIVE, verify with telemetry that all traffic is mTLS, then STRICT.
- **Authorization needs identity:** principal-based rules only work over mTLS. Port names or `appProtocol` must be right for Istio to treat traffic as HTTP.
- **Startup ordering:** an app that makes calls before its sidecar is ready fails; use `holdApplicationUntilProxyStarts` or native sidecar containers. Jobs need the sidecar to exit when they finish (native sidecars solve this).
- **Retries stack:** mesh retries plus client-library retries multiply load. Pick one layer.
- **VirtualService host matching** is exact; a typo silently does nothing. Use `istioctl analyze`.
- **On EKS:** the AWS VPC CNI works with Istio; use the Istio CNI plugin to avoid privileged init containers, and the AWS Load Balancer Controller (NLB) in front of the ingress gateway. Since AWS discontinued App Mesh, Istio (or Linkerd, or VPC Lattice for cross-VPC service networking) is the usual mesh choice on EKS.

## Interview questions

**1. What problems does a service mesh solve, and when is it not worth it?**
It gives uniform mTLS with workload identity, fine-grained service-to-service authorization, traffic management (canaries, retries, timeouts, circuit breaking) and consistent golden-signal telemetry, without code changes in every language. It's not worth it for a handful of services where TLS and retries in a shared library suffice, or for teams without the capacity to operate it. Ambient mode lowers the cost, but the conceptual overhead remains.

**2. How does Istio implement mTLS and identity?**
istiod runs a CA (or plugs into an external one such as cert-manager via istio-csr or AWS Private CA). Each proxy generates a key and requests a certificate whose SAN is the SPIFFE id of the pod's ServiceAccount; certificates are short-lived (24 hours by default) and rotated automatically. Proxies present and verify certificates on every connection, and AuthorizationPolicy uses the verified principal, so identity is tied to the workload rather than its IP.

**3. How would you run a canary release with Istio?**
Deploy v2 alongside v1 with a `version` label, define subsets in a DestinationRule, and route by weight in a VirtualService (90/10), optionally sending internal testers to v2 by header. Watch v2's error rate and latency from Istio's metrics, then shift weights gradually; Argo Rollouts or Flagger can automate the analysis and rollback. Keep the two versions compatible on any shared data in the meantime.

**4. Payments must only be callable by cart. How do you enforce it?**
Enable `STRICT` PeerAuthentication so every caller presents a mesh certificate, then an ALLOW AuthorizationPolicy on the payments workload with `principals: ["cluster.local/ns/shop/sa/cart"]` and, if needed, the allowed methods and paths. Everything else gets 403. Pair it with a Kubernetes NetworkPolicy for defence in depth, since the mesh policy only applies to traffic that goes through the proxies.

**5. Sidecar or ambient for a new platform on EKS?**
I'd lean ambient for a new platform: no pod restarts to onboard, lower per-pod overhead, and independent proxy upgrades, with waypoints only for services that need L7 policy or routing. I'd choose sidecars if we need features not yet supported in ambient for our version, or want the per-pod isolation and the longest production track record. Either way, I'd validate with a load test, since the node-level ztunnel changes the failure domain.

## Try it

Install Istio on a kind or minikube cluster (download `istioctl` from the Istio releases as described in the getting-started guide):

```bash
istioctl install --set profile=demo -y
kubectl apply -f demo-apps.yaml
kubectl -n shop rollout status deploy/payments-v1 deploy/payments-v2 deploy/cart deploy/other
kubectl -n shop get pods            # 2/2 READY = app + sidecar

CART=$(kubectl -n shop get pod -l app=cart -o name)
OTHER=$(kubectl -n shop get pod -l app=other -o name)

# 1. Canary: about 9 of 10 answers should be v1
kubectl apply -f destinationrule.yaml -f virtualservice-canary.yaml
kubectl -n shop exec $CART -c curl -- sh -c \
  'for i in $(seq 1 20); do curl -s -X POST payments:8080/charge; done' | sort | uniq -c
kubectl -n shop exec $CART -c curl -- curl -s -H 'x-canary: true' payments:8080/charge   # always v2

# 2. mTLS: STRICT rejects plain-text clients outside the mesh
kubectl apply -f peerauthentication-strict.yaml
kubectl create namespace legacy
kubectl -n legacy run plain --image=curlimages/curl:8.10.1 --restart=Never --command -- sleep infinity
kubectl -n legacy wait --for=condition=Ready pod/plain
kubectl -n legacy exec plain -- curl -s -m 3 payments.shop:8080/charge || echo "rejected: no mTLS"

# 3. Authorization: only cart may call payments
kubectl apply -f authorizationpolicy.yaml
kubectl -n shop exec $CART  -c curl -- curl -s -X POST payments:8080/charge   # payments v1/v2
kubectl -n shop exec $OTHER -c curl -- curl -s -X POST payments:8080/charge   # RBAC: access denied
kubectl -n shop exec $CART  -c curl -- curl -s payments:8080/charge           # GET: denied too

# Inspect what the proxies were told
istioctl analyze -n shop
istioctl x describe pod $(kubectl -n shop get pod -l app=payments,version=v1 -o jsonpath='{.items[0].metadata.name}') -n shop
istioctl proxy-config routes deploy/cart -n shop
```

Ambient mode instead: `istioctl install --set profile=ambient -y`, label the namespace `istio.io/dataplane-mode=ambient` (not `istio-injection`), and add a waypoint (`istioctl waypoint apply -n shop --enroll-namespace`) so the L7 rules (weights, HTTP methods and paths) apply.

Clean up: `kubectl delete namespace shop legacy` and `istioctl uninstall --purge -y`.

## Further reading

- Istio documentation: https://istio.io/latest/docs/
- Ambient mode overview: https://istio.io/latest/docs/ambient/overview/
- Security concepts (identity, mTLS, authorization): https://istio.io/latest/docs/concepts/security/
- Traffic management concepts: https://istio.io/latest/docs/concepts/traffic-management/
