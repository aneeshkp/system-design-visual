# Load balancing

## In one minute

A load balancer puts many servers behind one address and spreads requests across them. It health-checks each server and stops sending traffic to ones that fail, so a single crash doesn't take the service down. Layer 4 balancers (like AWS NLB) move TCP/UDP connections without reading them; layer 7 balancers (like AWS ALB) read HTTP and can route by path, host or header. The algorithm (round robin, least connections, consistent hashing) decides who gets the next request.

## How it works

1. Requests arrive at one address. Round robin hands them out in turn: server 1, 2, 3.
2. Health checks run every few seconds. Server 2 stops answering.
3. After a threshold of failed checks it is taken out of rotation; traffic goes only to healthy servers.
4. When requests vary in cost, least connections sends new work to whichever server has the fewest open requests.
5. Server 2 passes its checks again and rejoins.

`lb_sim.py` runs all three algorithms on the same traffic, crashes a server, and prints load, peak connections, errors during the detection window and how often users get bounced between servers.

## Key terms

- **L4 vs L7**: connection-level (fast, protocol-agnostic, TLS passthrough) vs request-level (path/host/header routing, retries, WAF, auth).
- **Round robin / weighted round robin**: take turns, optionally in proportion to capacity.
- **Least connections / least outstanding requests**: send to the least busy server. ALB calls it "least outstanding requests".
- **Consistent hashing / ring hash / Maglev**: same key goes to the same server; adding/removing a server moves only about 1/N of keys.
- **Power of two choices**: pick two random servers, send to the less loaded. Cheap and very effective.
- **Health check**: active (LB probes `/healthz`) or passive (outlier detection on real traffic errors).
- **Connection draining / deregistration delay**: let in-flight requests finish before a server leaves.
- **Sticky sessions**: pin a client to a server with a cookie. A crutch for stateful servers.
- **Cross-zone load balancing**: spread evenly across AZs regardless of how many targets each AZ has.

## Trade-offs and pitfalls

- There is always a detection window between a crash and removal (interval x threshold). Clients still need timeouts and retries with backoff.
- Least connections can **black-hole** traffic onto a broken server that fails fast: zero open connections looks "least busy". Outlier detection and slow start help.
- Health checks that check too much (database, downstream) can fail every server at once when a shared dependency blips, taking down the whole fleet. Keep liveness shallow; use readiness for dependencies carefully.
- Sticky sessions cause uneven load and lose sessions on failure. Prefer stateless servers with a shared session store.
- Long-lived connections (gRPC, HTTP/2, WebSockets) defeat per-connection balancing at L4: one connection carries everything. Use an L7 balancer that balances per request.
- The load balancer itself must be redundant (managed LBs are; self-run ones need a pair with VRRP/keepalived or DNS in front).

## Interview questions

1. **ALB or NLB: how do you choose?**
   ALB for HTTP/HTTPS/gRPC when you need path or host routing, header rules, OIDC/Cognito auth, WAF or per-request balancing. NLB for raw TCP/UDP, extreme throughput and low latency, static IPs/Elastic IPs per AZ, TLS passthrough or preserving the client IP at layer 4. It's common to put an NLB in front for static IPs and PrivateLink, and an ALB or ingress behind it.

2. **What happens to in-flight requests when you deploy and a server leaves the pool?**
   The target is deregistered and enters connection draining (deregistration delay on AWS, default 300 seconds): no new requests, existing ones may finish. The app should handle SIGTERM by failing readiness, finishing current work and exiting. In Kubernetes, add a short preStop sleep so endpoints update before the process stops accepting connections.

3. **Why would you use consistent hashing in a load balancer?**
   When the same key should hit the same backend: cache servers, sharded in-memory state, or LLM servers holding a prefix/KV cache for a session. Consistent hashing keeps that affinity and moves only about 1/N of keys when a server is added or removed, instead of reshuffling almost everything as `hash % N` would.

4. **Your gRPC service behind a Kubernetes Service is unevenly loaded: one pod is hot. Why?**
   gRPC uses long-lived HTTP/2 connections, and kube-proxy balances per connection (L4), so each client sticks to one pod. Fix with L7 balancing per request: a service mesh (Envoy/Istio), a Gateway API GRPCRoute through an L7 gateway, or client-side balancing with a headless Service. Setting a max connection age on the server also forces periodic rebalancing.

5. **How do you design health checks that don't cause outages?**
   Separate liveness (is this process stuck?) from readiness (can it take traffic now?). Keep the LB check cheap and local; don't make every server's health depend on the same database, or a database blip removes the whole fleet. Use thresholds to avoid flapping, and know that ALB "fails open" (routes to all targets) if every target is unhealthy.

6. **How do you balance across multiple AWS regions?**
   DNS-level: Route 53 latency-based or geolocation routing with health checks, or AWS Global Accelerator for anycast IPs and fast failover without DNS TTL delays. Within a region, an ALB/NLB per region spreads across AZs. Data replication and where writes go are the real design work.

## Try it

```bash
cd chapters/04-load-balancing
python3 lb_sim.py

# Watch round robin in a real setup: run the proxy example
python3 ../03-proxy/reverse_proxy.py
```

## Further reading

- Elastic Load Balancing User Guide: https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html
- nginx, ngx_http_upstream_module (algorithms, health parameters): https://nginx.org/en/docs/http/ngx_http_upstream_module.html
- Envoy, load balancing overview: https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/overview
