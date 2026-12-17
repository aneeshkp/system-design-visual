# DNS

## In one minute

DNS is the internet's phone book: it turns a name like `shop.example.com` into an IP address like `203.0.113.7`. Your machine asks a recursive resolver, which walks a chain of servers from the root, to the `.com` servers, to the name servers that own `example.com`. Every answer carries a TTL (time to live), and everyone along the way caches the answer for that long. The TTL is the dial between "changes spread fast" and "few queries, low latency".

## How it works

1. You type `shop.example.com`. The browser and OS caches are empty, so the OS asks a recursive resolver (your ISP's, `1.1.1.1`, or the VPC resolver on AWS).
2. The resolver asks a root server. Root does not know the IP but refers it to the `.com` TLD servers.
3. The `.com` servers refer it to the authoritative name servers for `example.com` (`ns1.example.com`).
4. The authoritative server answers: `A 203.0.113.7, TTL 300`.
5. The resolver caches the answer (and the referrals) and returns it. Lookups in the next 300 seconds are answered from cache without touching any of the servers above.

`dns_lookup.py` runs exactly this walk on a fake set of servers with a fake clock, so you can watch the cache hits, the cached referrals and the TTL expiry.

## Key terms

- **A / AAAA**: name to IPv4 / IPv6 address.
- **CNAME**: an alias from one name to another name. Not allowed at the zone apex (`example.com` itself); Route 53 offers ALIAS records for that.
- **NS**: which servers are authoritative for a zone. **SOA**: zone metadata, including the negative-caching TTL.
- **MX** (mail), **TXT** (verification, SPF/DKIM), **SRV** (service and port), **CAA** (which CAs may issue certificates).
- **Recursive resolver** vs **authoritative server**: the first asks around on your behalf; the second owns the answer.
- **TTL**: seconds an answer may be cached. **Negative caching**: "no such name" answers are cached too.
- **Routing policies** (Route 53): simple, weighted, latency-based, geolocation, geoproximity, failover, multivalue.
- **CoreDNS**: the in-cluster DNS server in Kubernetes. Services resolve as `my-svc.my-ns.svc.cluster.local`.

## Trade-offs and pitfalls

- **Low TTL** means quick failover and migrations but more queries (cost, latency). **High TTL** is cheap but slow to change. Lower TTLs days before a planned change, since the old high TTL must run out first.
- Some clients ignore TTLs (old JVMs cached forever by default; check `networkaddress.cache.ttl`). DNS failover is only as fast as the slowest cache.
- DNS-based load balancing is coarse: clients pick one IP and stick with it, and the DNS server cannot see server load.
- Negative caching bites when you query a name before creating it: the "does not exist" answer is cached for the SOA minimum TTL.
- In Kubernetes, `ndots:5` in `resolv.conf` makes short names try several search domains first. External lookups can multiply; use fully qualified names with a trailing dot for hot paths.
- DNS is a common outage root cause: an expired domain, a bad delegation or a deleted record takes everything down at once. Monitor it.

## Interview questions

1. **Walk me through what happens when I type a URL and press enter, up to the TCP connection.**
   Browser cache, OS cache, then the recursive resolver, which walks root, TLD and authoritative servers and caches each step by TTL. With the IP in hand the browser opens TCP (and TLS) to that address, often a CDN edge or load balancer rather than the origin. Mention that the resolver caches referrals too, so most lookups skip the root entirely.

2. **You are migrating an app to a new load balancer. How do you plan the DNS change?**
   Days before, lower the record's TTL (for example from 86400 to 60) and wait at least one old TTL for caches to drain. Switch the record, keep the old endpoint running until traffic on it drops to near zero, then raise the TTL again. On AWS, prefer a Route 53 ALIAS to the new ALB/NLB, and consider a weighted record to shift traffic gradually.

3. **How would you build active-passive failover across two AWS regions with DNS?**
   Route 53 failover records: primary points at region A, secondary at region B, with a Route 53 health check on the primary's endpoint. When the check fails, Route 53 answers with the secondary. Failover time is health-check interval times failure threshold plus the TTL, so keep the TTL short (60 seconds or less) and remember data replication between regions is a separate problem.

4. **What is the difference between a CNAME and a Route 53 ALIAS record?**
   A CNAME is a standard alias to another name, costs an extra resolution step and is not allowed at the zone apex. An ALIAS is a Route 53 extension that resolves the target (ALB, CloudFront, S3 website, another record) inside Route 53 and returns A/AAAA records directly, works at the apex and is free to query for AWS targets.

5. **A pod in Kubernetes can't reach `api.partner.example`. How do you debug DNS?**
   Exec into the pod (or a debug pod) and run `nslookup` or `dig` against the cluster DNS service IP, check `/etc/resolv.conf` for search domains and `ndots`, then check CoreDNS pods' logs and its Corefile forwarding rules. Also check NetworkPolicies allowing UDP/TCP 53 to `kube-dns`, and whether the VPC resolver can reach the name (private hosted zones, Route 53 Resolver rules for hybrid DNS).

6. **Why not use DNS round robin as your only load balancer?**
   Clients and resolvers cache one answer and stick to it, so load is uneven, and DNS cannot see whether a server is overloaded. Removing a dead server only takes effect after TTLs expire. DNS is good for coarse, global steering (region, latency); a real load balancer does fine-grained distribution and health checking.

## Try it

```bash
cd chapters/01-dns
python3 dns_lookup.py

# Real queries (needs network and dig, from the dnsutils / bind-utils package)
dig example.com A +short              # just the answer
dig example.com A                     # full answer with TTL in the second column
dig +trace example.com                # walk root -> .com -> authoritative yourself
dig example.com NS +short             # who is authoritative
dig example.com MX +short
dig @1.1.1.1 example.com A            # ask a specific resolver
dig -x 1.1.1.1 +short                 # reverse lookup (PTR)

# Inside a Kubernetes pod
kubectl run -it --rm dnsdebug --image=busybox:1.36 --restart=Never -- nslookup kubernetes.default.svc.cluster.local
```

## Further reading

- RFC 1034, Domain Names: Concepts and Facilities: https://www.rfc-editor.org/rfc/rfc1034
- RFC 1035, Domain Names: Implementation and Specification: https://www.rfc-editor.org/rfc/rfc1035
- Amazon Route 53 Developer Guide: https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html
- Kubernetes, DNS for Services and Pods: https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/
