# cert-manager

## In one minute

cert-manager is a Kubernetes controller that gets TLS certificates for you and renews them before they expire. You declare an **Issuer** (where certificates come from: Let's Encrypt via ACME, a private CA, Vault, AWS Private CA) and a **Certificate** (which names you want and where to store the result). cert-manager creates the private key, proves domain control to the CA, stores the signed certificate and key in a Kubernetes Secret, and keeps it fresh. Gateways, Ingresses and apps just mount the Secret, and nobody has to remember an expiry date.

## How it works

These steps match the animation on the site.

1. You declare a Certificate for `shop.example.com` referencing a Let's Encrypt ClusterIssuer (or annotate a Gateway/Ingress and cert-manager creates the Certificate for you).
2. cert-manager generates a private key (stored in a temporary Secret), creates a CertificateRequest with a CSR, and for ACME issuers creates an **Order** with the ACME server.
3. The CA answers with a **Challenge**: prove you control the domain. For HTTP-01, cert-manager runs a small solver pod and a temporary HTTPRoute or Ingress serving the token at `http://shop.example.com/.well-known/acme-challenge/<token>`, and the CA fetches it. For DNS-01, it creates a TXT record at `_acme-challenge.shop.example.com`.
4. Proof accepted. The CA signs the certificate, cert-manager writes `tls.crt` and `tls.key` (and `ca.crt` for private CAs) into the Secret, and the Gateway uses it for TLS.
5. Around day 60 of a 90-day certificate (two thirds of its lifetime by default, or `renewBefore`), cert-manager repeats the process and updates the Secret in place. Gateways like Envoy and NGINX pick up the new Secret automatically.

## Key terms

- **Issuer / ClusterIssuer:** a namespaced or cluster-wide source of certificates. Types: `acme`, `ca`, `selfSigned`, `vault`, `venafi`, plus external issuers (AWS Private CA, Google CAS, step-ca).
- **Certificate:** desired state: `secretName`, `dnsNames`, `issuerRef`, `duration`, `renewBefore`, `privateKey`, `usages`.
- **CertificateRequest:** one signing request for one issuance; you rarely create it yourself.
- **Order / Challenge:** ACME-specific resources for one order and each domain's proof.
- **HTTP-01:** token served over plain HTTP on port 80. Simple, but the host must be publicly reachable and it can't issue wildcards.
- **DNS-01:** TXT record in DNS. Works for wildcards and private hosts; needs API access to your DNS provider (Route 53 with IRSA on EKS).
- **Let's Encrypt staging vs. production:** staging has relaxed rate limits and untrusted certificates; production has strict limits (for example, a weekly cap on certificates per registered domain and on duplicate certificates).
- **Renewal:** by default at two thirds of the certificate's lifetime; set `renewBefore` (or `renewBeforePercentage`) to change it.
- **trust-manager:** distributes CA bundles (for private CAs) to namespaces as ConfigMaps.
- **istio-csr:** lets cert-manager act as the CA for Istio's workload certificates.
- **csi-driver:** mounts per-pod certificates directly as files without a Secret.

## Renewal timing

| Certificate lifetime | Default renewal point (2/3) | Time to fix a broken renewal before expiry |
|---|---|---|
| 90 days (Let's Encrypt) | day 60 | 30 days |
| 90 days with `renewBefore: 720h` | day 60 (30 days before expiry) | 30 days |
| 24 hours (mesh workload certs) | hour 16 | 8 hours |

Let's Encrypt has been moving to shorter certificate lifetimes, which makes automated renewal (and monitoring it) even more important. Rule of thumb: alert when a certificate has less than a third of its life left and hasn't renewed, because that means renewal is failing.

## Trade-offs and pitfalls

- **Rate limits:** testing against Let's Encrypt production and deleting/recreating Certificates can exhaust the duplicate-certificate limit for days. Use staging until the flow works.
- **HTTP-01 needs a clear path on port 80:** HTTP-to-HTTPS redirects at a CDN or load balancer, WAF rules, IP allow-lists or a Gateway listener without port 80 all break the challenge.
- **DNS-01 propagation:** the CA may query an authoritative server that doesn't have the record yet. cert-manager checks propagation first; split-horizon DNS can fool that check (configure `--dns01-recursive-nameservers`).
- **Secret deletion:** deleting the Secret triggers re-issuance; deleting the Certificate leaves the Secret by default (`--enable-certificate-owner-ref` changes that).
- **Expired certs still cause outages** when renewal silently fails (expired IAM permissions for Route 53, a changed Gateway name). Monitor `certmanager_certificate_expiration_timestamp_seconds` and the `Ready` condition.
- **Private CA roots** must be distributed to every client; rotating a root is a planned migration (overlap old and new in trust bundles). Keep the root offline or use a managed private CA, and issue from an intermediate.
- **On AWS:** for public endpoints on ALB, NLB TLS listeners or CloudFront, AWS Certificate Manager issues and renews for free, and its standard certificates can't be exported to pods. cert-manager is for TLS terminated inside the cluster (Envoy gateways, Istio ingress, NGINX) and for internal mTLS; AWS Private CA has a cert-manager issuer for private PKI.

## Interview questions

**1. Walk through how cert-manager gets a Let's Encrypt certificate.**
A Certificate resource triggers a CertificateRequest with a fresh CSR; the ACME issuer creates an Order, and Let's Encrypt returns a Challenge per domain. cert-manager satisfies it (HTTP-01 token via a temporary route and solver pod, or a DNS-01 TXT record), tells the CA to validate, then finalizes the order with the CSR and stores the signed chain and key in the target Secret. It then schedules renewal at two thirds of the lifetime and repeats the flow.

**2. You need `*.example.com`. What changes?**
Wildcards require DNS-01, so the issuer needs a DNS solver with permission to create TXT records in the zone. On EKS I'd give cert-manager an IAM role via IRSA or EKS Pod Identity, scoped to `ChangeResourceRecordSets` on that hosted zone, rather than static keys. Wildcards are convenient but widen the blast radius of a leaked key, so I'd still prefer specific names for sensitive services.

**3. A certificate didn't renew and the site is about to expire. How do you debug it?**
Follow the chain of resources: `kubectl describe certificate` (Ready condition and events), then the latest `certificaterequest`, then `order` and `challenge`, whose status usually names the problem (DNS record not visible, HTTP 404 on the token, rate limited, permission denied from Route 53). Check the cert-manager controller logs. As a stopgap, `cmctl renew` forces a retry once the cause is fixed; long term, alert on expiry and the Ready condition.

**4. When would you use ACM instead of cert-manager on AWS?**
When TLS terminates at an AWS-managed endpoint (ALB, NLB TLS listener, CloudFront, API Gateway): ACM issues and renews automatically, at no charge, and the private key never leaves AWS. cert-manager fits when TLS terminates inside the cluster (an Envoy or Istio gateway, end-to-end TLS to pods) or for internal mTLS with a private CA, where standard ACM certificates can't be exported to pods (ACM's paid exportable certificates exist, but then you own getting them into the cluster and rotating them, which is cert-manager's job anyway). Many EKS setups use both.

**5. How would you provide mTLS certificates for internal services without a mesh?**
Create a private CA (ideally AWS Private CA via its cert-manager issuer, or a self-signed root with an intermediate CA issuer), issue a Certificate per service with `server auth` and `client auth` usages and short lifetimes, and mount the Secret (or use cert-manager's csi-driver for per-pod certs). Distribute the CA bundle with trust-manager so clients verify peers, and make the apps reload certificates on change. With Istio, istio-csr lets cert-manager be the mesh CA instead.

## Try it

Install cert-manager on kind or minikube from its official release manifest or Helm chart (see the installation docs; pick the current version):

```bash
VERSION=CHANGE_ME   # e.g. the latest release tag from https://github.com/cert-manager/cert-manager/releases
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/$VERSION/cert-manager.yaml
kubectl -n cert-manager rollout status deploy/cert-manager-webhook
```

Private CA chain (works fully offline on a local cluster):

```bash
kubectl create namespace shop
kubectl apply -f selfsigned-ca-issuer.yaml
kubectl get clusterissuers                       # selfsigned-bootstrap, internal-ca: READY True
kubectl -n cert-manager get certificate internal-root-ca
kubectl -n shop get certificate payments-mtls    # READY True
kubectl -n shop get secret payments-mtls -o jsonpath='{.data.tls\.crt}' | base64 -d | \
  openssl x509 -noout -subject -issuer -dates -ext subjectAltName
# Look for: issuer CN=internal-root-ca, the two DNS SANs, a 90-day validity

# Force a renewal and watch the Secret change (needs the cmctl CLI)
cmctl renew payments-mtls -n shop
kubectl -n shop describe certificate payments-mtls | tail -15
```

Let's Encrypt (needs a public cluster, a real domain pointing at your Gateway or Ingress, and a real email in place of `CHANGE_ME@example.com`):

```bash
kubectl apply -f clusterissuer-staging.yaml -f clusterissuer-prod.yaml
kubectl apply -f certificate.yaml                # uses letsencrypt-staging first
kubectl -n shop get certificate,certificaterequest,order,challenge
```

Debugging chain, top to bottom:

```bash
kubectl -n shop describe certificate shop-example-com        # Ready condition, events, next renewal time
kubectl -n shop get certificaterequest
kubectl -n shop describe certificaterequest <name>           # approved? issuer errors?
kubectl -n shop describe order <name>                        # ACME order state, failure reason
kubectl -n shop describe challenge <name>                    # "Waiting for HTTP-01 challenge propagation", DNS errors, 404s
kubectl -n cert-manager logs deploy/cert-manager | tail -50
cmctl status certificate shop-example-com -n shop            # all of the above in one view
# HTTP-01: can the world fetch the token?
curl -v http://shop.example.com/.well-known/acme-challenge/<token-from-challenge>
# DNS-01: is the TXT record visible?
dig +short TXT _acme-challenge.example.com @8.8.8.8
```

Clean up: `kubectl delete -f selfsigned-ca-issuer.yaml`, `kubectl -n cert-manager delete secret internal-root-ca` (Secrets outlive their Certificates by default), then `kubectl delete namespace shop`.

## Further reading

- cert-manager documentation: https://cert-manager.io/docs/
- Troubleshooting issuance: https://cert-manager.io/docs/troubleshooting/
- ACME DNS-01 with Route 53: https://cert-manager.io/docs/configuration/acme/dns01/route53/
- Let's Encrypt challenge types: https://letsencrypt.org/docs/challenge-types/
