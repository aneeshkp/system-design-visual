# API gateways and Kubernetes Gateway API

## In one minute

An API gateway is the front door for your services. It terminates TLS, routes each request to the right backend, authenticates callers, rate limits them and can split traffic between versions. In Kubernetes, the **Gateway API** is the standard, vendor-neutral way to configure that front door and is the successor to Ingress. It splits the job into roles: the platform picks a **GatewayClass** (which controller), operators run a **Gateway** (listeners, ports, TLS), and app teams own their **HTTPRoutes**.

## How it works

1. The platform team installs a controller and a `GatewayClass`, then creates a `Gateway`: the real listener on `:443` with its TLS certificate (`gatewayclass.yaml`, `gateway.yaml`).
2. App teams attach `HTTPRoute`s to that Gateway from their own namespaces. They change their routing without touching the shared Gateway.
3. A request for `/shop` matches a route rule and goes to the shop Service.
4. A rule can split by weight: 90% of `/api` to v1, 10% to the v2 canary (`httproute-canary.yaml`).
5. v2 looks healthy, so the weights move to 0 / 100. Nothing is redeployed; only the route changes.

`httproute-headers.yaml` adds header and method matching, a header modifier and traffic mirroring. `referencegrant.yaml` shows how a route in one namespace may safely send traffic to a Service in another.

## Ingress vs Gateway API

| | Ingress | Gateway API |
|---|---|---|
| Resources | one `Ingress` (+ `IngressClass`) | `GatewayClass`, `Gateway`, `HTTPRoute`, `GRPCRoute`, `TLSRoute`, `TCPRoute`, `UDPRoute`, `ReferenceGrant` |
| Ownership | one object mixes infra (TLS, LB) and app routing | split by role: infra provider, cluster operator, app developer |
| Features | host and path only; everything else is vendor annotations | header/method/query matching, weights, mirroring, redirects, rewrites, header changes, timeouts in the spec |
| Protocols | HTTP(S) | HTTP, gRPC, TLS passthrough, TCP, UDP |
| Cross-namespace | not really | explicit, with `allowedRoutes` on the Gateway and `ReferenceGrant` on the target |
| Portability | annotations differ per controller | the same YAML works across conformant implementations |

Ingress still works and is not going away soon, but new features land in Gateway API. Common implementations: Envoy Gateway, Istio, Cilium, Kong, NGINX Gateway Fabric, Traefik, GKE Gateway, and the AWS Gateway API Controller (backed by VPC Lattice).

### Gateway API Inference Extension

For LLM serving, round robin is a poor fit: requests vary hugely in cost and model servers hold KV caches. The **Gateway API Inference Extension** adds an `InferencePool` resource (a group of model-server pods, used as a `backendRef` instead of a Service) and an endpoint picker that chooses a pod using live signals such as queue depth, KV-cache use and loaded LoRA adapters. Projects like llm-d build on it. The routing still starts at an ordinary Gateway and HTTPRoute.

## Key terms

- **GatewayClass**: cluster-scoped; names the controller (`controllerName`).
- **Gateway**: listeners (protocol, port, hostname, TLS) and which namespaces may attach routes (`allowedRoutes`).
- **HTTPRoute / GRPCRoute**: matches (path, headers, method, query), filters (redirect, rewrite, header modifier, mirror) and `backendRefs` with weights.
- **parentRefs**: how a route attaches to a Gateway (optionally to one listener via `sectionName`).
- **ReferenceGrant**: lives in the target namespace and allows references from another namespace.
- **Policy attachment**: implementation-specific policies (rate limit, auth, retries, backend TLS) attached to Gateways or routes.
- **API gateway (product sense)**: AWS API Gateway, Kong, Apigee: auth, API keys, usage plans, request transforms, developer portals.

## Trade-offs and pitfalls

- The gateway is a shared choke point: run several replicas across zones, set resource limits and watch its latency.
- Route status matters: a route that isn't `Accepted` or has unresolved refs silently does nothing. Always check `kubectl get httproute -o yaml` status conditions.
- Extended and implementation-specific features (mirroring, some filters, policies) aren't supported everywhere; check your controller's conformance report.
- Weighted canaries split by request, not by user. If a user must stay on one version, add header or cookie matching.
- Doing too much in the gateway (business logic, heavy transforms) makes it a fragile monolith. Keep it to cross-cutting concerns.
- Auth at the gateway is a first line, not the only one: services should still check authorization (defence in depth).

## Interview questions

1. **Why did Kubernetes introduce Gateway API when Ingress already existed?**
   Ingress only covered host and path routing, so every controller added features through incompatible annotations, and one object mixed infrastructure and app concerns. Gateway API makes advanced routing (weights, headers, mirroring, gRPC, TCP) part of the spec and splits resources by role, so a platform team runs shared Gateways while app teams safely own their routes. It's also portable across implementations.

2. **How would you run a canary release for a service using Gateway API?**
   Deploy v2 alongside v1 as a separate Service, then add both as `backendRefs` in the HTTPRoute with weights like 90/10. Watch error rate and latency for v2 (per-backend metrics from the gateway), and step the weights up to 100. Optionally add a header match so testers can force v2, and automate the steps with Argo Rollouts or Flagger.

3. **A team wants to route `/checkout` to a Service in the `payments` namespace. What's needed?**
   The HTTPRoute in `shop` lists the backend with `namespace: payments`, and the payments team creates a `ReferenceGrant` in `payments` allowing HTTPRoutes from `shop` to reference that Service. The Gateway must also allow routes from the `shop` namespace via `allowedRoutes`. Both owners opt in, which prevents one team hijacking another's traffic.

4. **What does an API gateway do that a plain load balancer doesn't? How would you build one on AWS?**
   Beyond spreading load, it authenticates (JWT, API keys, OIDC), authorizes, rate limits and applies quotas, transforms requests, versions APIs and emits per-route metrics. On AWS: Amazon API Gateway (REST/HTTP APIs with Lambda or VPC Link to private ALB/NLB, usage plans, Cognito or JWT authorizers), or an ALB plus an in-cluster gateway (Envoy Gateway/Istio) when traffic lands on EKS.

5. **How would you route LLM inference traffic across a pool of GPU model servers?**
   Plain round robin ignores how busy each server's queue and KV cache are, so tail latency suffers. Use the Gateway API Inference Extension: an HTTPRoute sends traffic to an `InferencePool`, and its endpoint picker chooses a pod by queue length, KV-cache utilisation and prefix-cache affinity, with priorities for critical vs batch traffic. Combine with autoscaling on queue depth rather than CPU.

## Try it

You need a cluster with the Gateway API CRDs and a controller (kind or minikube works).

```bash
cd chapters/05-gateway-api

# Install the standard Gateway API CRDs (pick the current release from the docs site)
kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.2.1/standard-install.yaml

# Install a controller, e.g. Envoy Gateway (see its docs for the current command), then:
kubectl create namespace infra
kubectl create namespace shop
kubectl create namespace payments
kubectl label namespace shop gateway-access=public

# Validate the manifests without a controller
kubectl apply --dry-run=server -f gatewayclass.yaml -f gateway.yaml
kubectl apply --dry-run=client -f httproute-canary.yaml -f httproute-headers.yaml -f referencegrant.yaml

# Apply for real and inspect status conditions
kubectl apply -f gatewayclass.yaml -f gateway.yaml -f httproute-canary.yaml
kubectl get gateway -n infra public-gw
kubectl get httproute -n shop cart -o jsonpath='{.status.parents[*].conditions}'

# Test routing (replace with your gateway's address)
curl -H 'Host: shop.example.com' https://203.0.113.50/api/cart -k
curl -H 'Host: shop.example.com' -H 'x-canary: true' https://203.0.113.50/api/cart -k
```

## Further reading

- Kubernetes Gateway API: https://gateway-api.sigs.k8s.io/
- Kubernetes docs, Gateway API concept page: https://kubernetes.io/docs/concepts/services-networking/gateway/
- Gateway API Inference Extension: https://gateway-api-inference-extension.sigs.k8s.io/
- Amazon API Gateway Developer Guide: https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html
