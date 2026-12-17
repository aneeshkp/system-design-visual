# Forward and reverse proxies

## In one minute

A proxy is a middleman for network requests. The only real question is who it works for. A **forward proxy** acts for clients: a company's laptops send outbound traffic through it so it can filter, log and cache, and websites see the proxy's IP instead of the laptop's. A **reverse proxy** acts for servers: clients only ever see the proxy, which ends TLS, picks a backend, and can cache, compress and rate limit. Load balancers, API gateways and service-mesh sidecars are all specialised reverse proxies.

## How it works

1. Your laptop's request leaves through the company's forward proxy, which checks it against policy and logs it.
2. The outside world sees the request as coming from the forward proxy's IP.
3. At the destination, a reverse proxy receives it, ends TLS and picks a backend (App 1). Clients never learn App 1's address.
4. The reply travels back through both proxies.
5. The next request may go to App 2. The reverse proxy adds `X-Forwarded-For` so the app still knows the original client.

`reverse_proxy.py` builds step 3 to 5 for real on `127.0.0.1`: two backends, round robin, forwarded headers, and what happens when backends die.

## Key terms

- **Forward proxy**: client-side; egress filtering, caching, anonymity. Explicit (`HTTPS_PROXY`) or transparent.
- **Reverse proxy**: server-side; TLS termination, routing, load balancing, caching, compression, WAF, rate limiting.
- **TLS termination / passthrough / re-encryption**: decrypt at the proxy, forward encrypted bytes untouched (layer 4), or decrypt and re-encrypt to the backend.
- **X-Forwarded-For / X-Forwarded-Proto / Forwarded (RFC 7239)**: headers carrying the original client IP and scheme.
- **PROXY protocol**: a layer 4 way to pass the client address (used with NLB, HAProxy).
- **CONNECT**: the HTTP method a forward proxy uses to tunnel HTTPS without seeing inside.
- **Sidecar proxy**: one proxy per pod (Envoy in Istio) handling both outbound and inbound traffic.
- **Common software**: nginx, Envoy, HAProxy, Traefik; managed: AWS ALB/NLB, CloudFront, API Gateway.

## Trade-offs and pitfalls

- Every proxy is an extra hop: a little latency and one more thing that can fail. Run more than one and health-check them.
- **Trusting X-Forwarded-For blindly** lets clients spoof their IP (for rate limits, allowlists, audit logs). Trust only entries added by proxies you control, counting from the right.
- Terminating TLS at the edge means traffic behind it is plain text unless you re-encrypt or use mTLS. Zero-trust setups re-encrypt.
- Timeouts must line up: the proxy's read timeout should be longer than the backend's own timeout, and idle timeouts on keepalive connections must be shorter on the backend side than on the proxy, or you get random 502s.
- Retries at the proxy can duplicate non-idempotent requests (POST). Limit them to connection errors or idempotent methods.
- Large uploads, WebSockets and server-sent events need specific settings (body size, `Upgrade` headers, buffering off).

## Interview questions

1. **What is the difference between a forward and a reverse proxy? Give an example of each.**
   A forward proxy represents clients to the outside world: a corporate egress proxy like Squid or Zscaler that filters and logs outbound traffic. A reverse proxy represents servers to clients: nginx or an ALB in front of app servers, ending TLS and choosing a backend. Same mechanics, opposite side of the conversation.

2. **Your app logs show every request coming from 10.0.x.x. Why, and how do you fix it?**
   The app sees the TCP connection from the load balancer or proxy, not the client. Read the client IP from `X-Forwarded-For` (ALB adds it) or enable the PROXY protocol on an NLB, and configure your framework to trust only your proxy's hops (for example a trusted-proxies setting). Make sure logs and rate limits use that derived IP.

3. **Where would you terminate TLS in an AWS architecture, and why?**
   Usually at the edge (CloudFront or the ALB, with ACM certificates) so certificates are managed in one place and the proxy can route on HTTP content. For compliance or zero-trust, re-encrypt from the ALB to targets, or use mTLS between services with a mesh. Use NLB TLS passthrough when the backend must hold the key or speak a non-HTTP protocol.

4. **Users see intermittent 502 errors through nginx/ALB. What do you check?**
   Backend keepalive idle timeout shorter than the proxy's (the backend closes a connection the proxy is about to reuse), backend crashes or slow starts failing health checks, request sizes over limits, and timeouts mismatched between layers. Check the proxy's error log or ALB target response codes to see whether the backend reset the connection or timed out.

5. **Why is a sidecar proxy useful in a service mesh?**
   It gives every pod the same networking features (mTLS, retries, timeouts, metrics, traffic splitting) without changing application code or language libraries. The cost is extra CPU and memory per pod and an extra hop; ambient mode in Istio moves some of this to a per-node proxy to cut that cost.

## Try it

```bash
cd chapters/03-proxy
python3 reverse_proxy.py

# Check the nginx config syntax if you have nginx installed (needs the placeholder
# cert paths replaced with real files first, or comment out the 443 server):
sudo cp nginx-reverse-proxy.conf /etc/nginx/conf.d/app.conf && sudo nginx -t

# Use a forward proxy from the command line (placeholder address)
curl -x http://203.0.113.10:3128 https://example.com/ -I
```

## Further reading

- nginx, ngx_http_proxy_module: https://nginx.org/en/docs/http/ngx_http_proxy_module.html
- RFC 7239, Forwarded HTTP Extension: https://www.rfc-editor.org/rfc/rfc7239
- Envoy proxy documentation: https://www.envoyproxy.io/docs
