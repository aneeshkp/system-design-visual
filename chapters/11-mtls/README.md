# TLS and mutual TLS (mTLS)

## In one minute

TLS encrypts a connection and proves the **server** is who it claims to be, using a certificate signed by a certificate authority (CA) the client trusts. Mutual TLS adds the reverse: the server also asks for a **client** certificate and checks it against a CA it trusts. That gives two services strong, password-free identities on every connection, which is the foundation of zero-trust networking between microservices. The hard part isn't the handshake; it's issuing and rotating thousands of short-lived certificates, which is why service meshes and cert-manager automate it.

## How it works

1. A CA signs a certificate for each service. Both services trust that CA.
2. Normal TLS: A says hello, B sends its certificate, and A checks it against the CA. Now A knows it's really B.
3. Mutual TLS: B asks for A's certificate too, and checks it. Now B knows it's really A.
4. They agree on session keys. Everything after that is encrypted, and both identities are proven.
5. A caller with no valid certificate can't finish the handshake.

`make-certs.sh` creates a throwaway CA, a server certificate, a client certificate with a SPIFFE-style identity, and a "rogue" CA and client for negative tests, all in `./certs` (gitignored). `mtls_server.py` requires client certificates; `mtls_client.py` runs five cases: success, authenticated-but-forbidden, no certificate, untrusted CA, and a client that refuses the server.

## Key terms

- **Certificate (X.509)**: a public key plus identity (subject, SAN), signed by a CA, with a validity period and allowed uses (EKU: serverAuth, clientAuth).
- **SAN (Subject Alternative Name)**: where identity really lives: DNS names, IPs, or a URI such as a SPIFFE ID `spiffe://cluster.local/ns/shop/sa/cart`.
- **Chain of trust**: leaf -> intermediate CA(s) -> root CA. Servers send leaf + intermediates; clients hold roots.
- **TLS 1.3 handshake**: one round trip; key exchange (ECDHE) gives forward secrecy; `CertificateRequest` makes it mutual.
- **SPIFFE / SPIRE**: a standard for workload identity and a system that issues it (SVIDs).
- **Istio**: istiod acts as a CA, issues short-lived certs per workload based on its ServiceAccount, and Envoy sidecars (or ztunnel in ambient mode) do mTLS transparently. `PeerAuthentication` sets PERMISSIVE or STRICT; `AuthorizationPolicy` decides who may call what.
- **cert-manager**: Kubernetes controller that issues and renews certificates (`Issuer`/`ClusterIssuer`, `Certificate`) from ACME/Let's Encrypt, a private CA, Vault or AWS Private CA, storing them in Secrets.
- **Revocation**: CRLs and OCSP exist but are clunky; short-lived certs (hours) make revocation mostly unnecessary.

## Trade-offs and pitfalls

- **Expiry outages** are the classic failure: automate renewal and alert well before `notAfter`. Short lifetimes force you to automate.
- mTLS proves **who** is calling, not **what they may do**. Pair it with authorization (Istio `AuthorizationPolicy`, app checks).
- Terminating TLS at an L7 proxy breaks end-to-end mTLS unless the proxy re-establishes it (which meshes do per hop).
- Moving to STRICT mTLS in a mesh breaks clients outside the mesh (health checkers, legacy services, jobs without sidecars). Migrate in PERMISSIVE mode, watch telemetry, then switch.
- CA private keys are crown jewels: keep the root offline or in an HSM/KMS (AWS Private CA), issue from intermediates.
- Python 3.13+ and modern TLS libraries are strict: certificates need correct basic constraints, key usage and key identifiers (the script sets them).
- Debugging is opaque: errors like `unknown ca` or `certificate required` come as alerts. `openssl s_client` and `curl -v` are your friends.

## Interview questions

1. **What does mTLS give you that a network firewall or VPC security group doesn't?**
   Security groups allow traffic by IP and port, but in Kubernetes IPs are shared and change constantly, and anything inside the allowed range is trusted. mTLS authenticates each connection cryptographically by workload identity, encrypts it, and works the same across clusters, clouds and networks. That's the core of zero trust: don't trust the network, verify every caller.

2. **How does Istio implement mTLS between pods, and how would you roll it out safely?**
   istiod runs a CA and issues each workload a short-lived certificate whose SAN is a SPIFFE ID derived from its namespace and ServiceAccount; the sidecar (or ztunnel) gets it over SDS and rotates it automatically. Roll out with `PeerAuthentication` in PERMISSIVE mode (accept both plaintext and mTLS), use telemetry to confirm all traffic is mTLS, then switch namespaces to STRICT and add `AuthorizationPolicy` rules based on principals.

3. **A certificate expired in production and took down a service. How do you prevent it from happening again?**
   Automate issuance and renewal (cert-manager, ACM for AWS-managed endpoints, mesh-issued certs), use short lifetimes so renewal is exercised constantly, and monitor expiry with alerts at 30/14/7 days (cert-manager exposes metrics; AWS Config/ACM sends events). Keep an inventory of certificates and owners, and test renewal paths in staging.

4. **Explain what happens in a TLS 1.3 handshake with client authentication.**
   The client sends ClientHello with key shares; the server replies with ServerHello and its key share, then (encrypted) its certificate, CertificateVerify proving it holds the private key, a CertificateRequest, and Finished. The client verifies the server chain, then sends its own Certificate, CertificateVerify and Finished. Both derive the same session keys via ECDHE, giving forward secrecy; the whole exchange is one round trip.

5. **How would you set up certificates for services on EKS that talk to each other and to an external partner over mTLS?**
   Inside the cluster, let the mesh (Istio/App Mesh successor/VPC Lattice) or cert-manager with an AWS Private CA issuer handle short-lived workload certs. For the partner, use a dedicated client certificate from AWS Private CA (or one the partner issues), stored as a Kubernetes Secret via cert-manager or External Secrets, mounted only into the egress component that calls them. If the partner calls you, API Gateway and ALB support mTLS with a trust store in S3.

## Try it

```bash
cd chapters/11-mtls
./make-certs.sh                    # creates ./certs (gitignored); safe to rerun
python3 mtls_client.py             # starts the server in-process, runs 5 cases, exits
python3 mtls_server.py             # same self-test, launched from the server side

# Interactive: terminal 1
python3 mtls_server.py --serve     # https://127.0.0.1:8443, Ctrl+C to stop
# terminal 2
curl --cacert certs/ca.crt --cert certs/client.crt --key certs/client.key https://localhost:8443/orders
curl --cacert certs/ca.crt https://localhost:8443/orders            # fails: no client cert
python3 mtls_client.py --port 8443

# Inspect certificates and the handshake
openssl x509 -in certs/client.crt -noout -text | grep -A1 'Subject Alternative Name'
openssl s_client -connect 127.0.0.1:8443 -CAfile certs/ca.crt \
  -cert certs/client.crt -key certs/client.key </dev/null 2>/dev/null | head -20

rm -rf certs                       # clean up
```

## Further reading

- RFC 8446, The Transport Layer Security (TLS) Protocol Version 1.3: https://www.rfc-editor.org/rfc/rfc8446
- SPIFFE overview: https://spiffe.io/docs/latest/spiffe-about/overview/
- Istio security concepts: https://istio.io/latest/docs/concepts/security/
- cert-manager documentation: https://cert-manager.io/docs/
