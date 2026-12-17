# ServiceAccounts and RBAC

## In one minute

A ServiceAccount is a pod's identity inside the cluster, the way a user account is a person's. The pod proves who it is with a short-lived, signed token (a JWT) that the kubelet mounts and rotates. The API server **authenticates** the token ("this is `system:serviceaccount:team:reporter`") and then **authorizes** each request against RBAC rules ("may reporter list pods in team?"). On EKS, the same kind of token can be exchanged for temporary AWS credentials through IRSA or EKS Pod Identity, so pods never hold static AWS keys.

## How it works

These steps match the animation on the site.

1. Every pod runs as a ServiceAccount; if you don't set one, it's the namespace's `default`. This pod runs as `reporter`.
2. The kubelet requests a token for that account from the API server (TokenRequest API) and mounts it as a projected volume: a JWT bound to the pod, with an audience and an expiry (1 hour here), refreshed before it expires.
3. The app calls the API server with `Authorization: Bearer <token>`. Authentication verifies the signature and claims: it is `system:serviceaccount:team:reporter`, in groups `system:serviceaccounts` and `system:serviceaccounts:team`.
4. Authorization: a RoleBinding grants reporter the Role `pod-reader` (get, list pods) in `team`, so the request is allowed.
5. It tries to read Secrets. No rule allows that, so the answer is 403 Forbidden. RBAC is deny-by-default and only additive.
6. On EKS with IRSA, the AWS SDK sends a token with audience `sts.amazonaws.com` to STS `AssumeRoleWithWebIdentity`; IAM trusts the cluster's OIDC issuer and returns temporary credentials for the annotated role.

## Key terms

- **ServiceAccount:** a namespaced identity for workloads. Username format `system:serviceaccount:<namespace>:<name>`.
- **Projected token:** a short-lived, audience-bound JWT from the TokenRequest API, mounted by the kubelet. Since 1.24 no long-lived token Secret is created automatically.
- **Audience (`aud`):** who the token is for. The API server only accepts its own audiences; STS only accepts `sts.amazonaws.com`.
- **automountServiceAccountToken:** set `false` when a pod doesn't call the API, so a compromised container has no token to steal.
- **Role / ClusterRole:** a list of rules: API groups, resources, verbs (get, list, watch, create, update, patch, delete, plus special ones like `escalate`, `bind`, `impersonate`).
- **RoleBinding / ClusterRoleBinding:** grant a Role or ClusterRole to subjects (users, groups, ServiceAccounts). A RoleBinding can reference a ClusterRole to grant it in one namespace only.
- **Aggregated ClusterRoles:** `view`, `edit`, `admin` combine rules from labelled ClusterRoles.
- **IRSA:** IAM Roles for Service Accounts, using the cluster's OIDC provider and a role trust policy that names the namespace and ServiceAccount.
- **EKS Pod Identity:** the newer alternative: an agent on each node and a pod identity association set via the EKS API, no OIDC provider or per-cluster trust policy edits.
- **EKS access entries:** map IAM principals to Kubernetes permissions (replacing the `aws-auth` ConfigMap).

## Trade-offs and pitfalls

- **The default ServiceAccount** in every namespace is shared by every pod that doesn't name one. Give each workload its own account and grant nothing to `default`.
- **Dangerous permissions:** `list`/`watch` on Secrets reveal values; `create pods` lets you mount any Secret or run as any ServiceAccount in the namespace; `escalate`, `bind` and `impersonate` allow privilege escalation; `nodes/proxy` reaches the kubelet API. Wildcards (`*`) grant future resources too.
- **ClusterRoleBinding to a ServiceAccount** makes it cluster-wide, often by accident. Prefer namespaced RoleBindings.
- **Legacy token Secrets** (`kubernetes.io/service-account-token`) never expire. Find and remove old ones.
- **IRSA trust policies** must pin both `sub` (namespace and name) and `aud`; a trust on `system:serviceaccount:*` lets any pod assume the role.
- **IMDS access:** if pods can reach the node's instance metadata service, they can use the node role's credentials. Use IMDSv2 with a hop limit of 1 or block it, so pods use IRSA or Pod Identity.
- **RBAC can't express "only this pod name" or "only these fields."** For finer rules use admission policies (ValidatingAdmissionPolicy, Kyverno, Gatekeeper).

## Interview questions

**1. Walk through what happens when a pod calls the Kubernetes API.**
The kubelet has mounted a projected JWT for the pod's ServiceAccount. The client sends it as a bearer token; the API server's authenticator verifies the signature, audience, expiry and that the bound pod still exists, yielding the user `system:serviceaccount:ns:name` and its groups. The RBAC authorizer then checks for any Role or ClusterRole bound to that identity that allows the verb on the resource in that namespace; then admission controllers run for writes.

**2. How do EKS pods get AWS permissions without static keys?**
With IRSA, the pod's ServiceAccount is annotated with a role ARN; a webhook injects env vars and a projected token with audience `sts.amazonaws.com`, and the SDK calls `AssumeRoleWithWebIdentity`, which IAM allows because the role trusts the cluster's OIDC issuer for that exact namespace and ServiceAccount. EKS Pod Identity achieves the same through an association in the EKS API and a node agent, which is simpler to manage across many clusters. Either way credentials are temporary and scoped per workload.

**3. Someone can create pods in a namespace but has no RBAC on Secrets. Can they read Secrets?**
Yes. They can create a pod that mounts any Secret in that namespace as a volume or env var and read it from inside, or run a pod as a more privileged ServiceAccount there. That's why pod creation is treated as a sensitive permission, namespaces should match trust boundaries, and admission policy (Pod Security Admission, Kyverno) should restrict what pods may do.

**4. Role vs. ClusterRole, and RoleBinding vs. ClusterRoleBinding?**
Roles are namespaced; ClusterRoles are cluster-scoped and can cover cluster-wide resources (nodes, namespaces) or be reused across namespaces. A RoleBinding grants either kind within one namespace; a ClusterRoleBinding grants a ClusterRole across all namespaces. The common pattern is a reusable ClusterRole like `view` granted per namespace via RoleBindings.

**5. How would you audit who can read Secrets in a cluster?**
`kubectl auth can-i --list --as=...` per identity, `kubectl get rolebindings,clusterrolebindings -A -o wide` filtered for roles with secrets access, or tools like `rbac-tool` or `kubectl-who-can` (`kubectl who-can get secrets -n prod`). Combine that with API server audit logs (on EKS, control plane audit logs in CloudWatch) to see who actually did read them.

## Try it

On kind or minikube:

```bash
kubectl apply -f serviceaccount.yaml      # creates the namespace and ServiceAccount first
kubectl apply -f role.yaml -f rolebinding.yaml -f pod.yaml

# Ask the authorizer directly, impersonating the ServiceAccount
kubectl auth can-i list pods   -n team --as=system:serviceaccount:team:reporter   # yes
kubectl auth can-i get pods    -n team --as=system:serviceaccount:team:reporter   # yes
kubectl auth can-i delete pods -n team --as=system:serviceaccount:team:reporter   # no
kubectl auth can-i get secrets -n team --as=system:serviceaccount:team:reporter   # no
kubectl auth can-i list pods   -n default --as=system:serviceaccount:team:reporter # no: Role is namespaced
kubectl auth can-i --list -n team --as=system:serviceaccount:team:reporter

# The pod itself makes the calls with its projected token
kubectl -n team wait --for=condition=Ready pod/reporter --timeout=60s
kubectl -n team logs reporter     # pod list, then a 403 Forbidden for secrets

# Inspect the token's claims (header.payload.signature; decode the payload)
kubectl -n team exec reporter -- cat /var/run/secrets/tokens/api-token | cut -d. -f2 | \
  tr '_-' '/+' | base64 -d 2>/dev/null; echo
# Look for: "aud", "exp" (1h from "iat"), "sub": "system:serviceaccount:team:reporter",
# and the "kubernetes.io" claim binding it to this pod.

# Mint a short-lived token yourself (TokenRequest API)
kubectl -n team create token reporter --duration=10m --audience=https://kubernetes.default.svc.cluster.local
```

If the pod's first call returns 401, your API server uses a different audience: check the issuer with `kubectl get --raw /.well-known/openid-configuration` and set `audience` in `pod.yaml` to match (kind and kubeadm use `https://kubernetes.default.svc.cluster.local`).

The IRSA annotation only does something on EKS with an IAM OIDC provider and a matching role; on kind it is ignored.

Clean up: `kubectl delete namespace team`.

## Further reading

- Service accounts: https://kubernetes.io/docs/concepts/security/service-accounts/
- Using RBAC authorization: https://kubernetes.io/docs/reference/access-authn-authz/rbac/
- RBAC good practices: https://kubernetes.io/docs/concepts/security/rbac-good-practices/
- IAM roles for service accounts (EKS): https://docs.aws.amazon.com/eks/latest/userguide/iam-roles-for-service-accounts.html
