# Authentication vs authorization

## In one minute

Authentication (authn) answers "who are you?"; authorization (authz) answers "what may you do?". Logging in, checking a JWT or an mTLS certificate is authentication. Deciding whether user 42 may delete document 7 is authorization. Good systems deny by default, grant the least privilege needed, keep the decision logic in one place (a policy engine such as OPA or Cedar) and enforce it at every entry point, logging each decision for audit.

## How it works

1. Both users are signed in, so authentication is done. Now the question is what each may do.
2. Alice (viewer) tries `DELETE /doc/7`. The API asks the policy engine: may a viewer delete? The answer is deny.
3. She gets `403 Forbidden`: known, but not allowed.
4. Bob is an editor. Same check, different answer: allow, `204`.
5. ABAC adds conditions: editors may delete only their own team's docs. Change the policy once and every service follows.

`rbac_abac.py` runs these checks with RBAC, then ABAC (team, region, clearance, MFA), then a small ReBAC relationship graph. `policy.rego` and `policy.cedar` express the same ABAC rules in OPA and Cedar.

## Key terms

- **401 vs 403**: 401 Unauthorized really means unauthenticated (send credentials); 403 Forbidden means authenticated but not allowed. Some APIs return 404 to hide that a resource exists.
- **RBAC**: permissions attach to roles; users get roles. Simple, auditable, prone to "role explosion".
- **ABAC**: rules over attributes of the user, resource, action and context (team, region, time, MFA).
- **ReBAC**: access follows relationships between objects (Google Zanzibar; OpenFGA, SpiceDB). Great for sharing and hierarchies.
- **PDP / PEP**: policy decision point (the engine) vs policy enforcement point (gateway, service, sidecar, database).
- **Least privilege**, **deny by default**, **explicit deny overrides allow** (Cedar `forbid`, IAM explicit Deny).
- **AWS IAM**: identity-based policies (attached to users/roles), resource-based policies (on S3 buckets, KMS keys, SQS queues), permission boundaries, SCPs, session policies. **Amazon Verified Permissions**: managed Cedar for your own apps.
- **Kubernetes RBAC**: Role/ClusterRole + RoleBinding/ClusterRoleBinding granting verbs on resources to users, groups and ServiceAccounts.

## Trade-offs and pitfalls

- **Broken object-level authorization (IDOR)** is the top API vulnerability: checking "is logged in" but not "owns this object". Every handler that takes an id must check access to that specific object.
- Scattered `if user.role == "admin"` checks drift apart. Centralise the policy, but enforce at every entry point (gateway checks coarse rules; services check object-level rules).
- RBAC alone leads to role explosion (`editor-eu-payments`). Move conditions into attributes (ABAC) or relationships (ReBAC).
- Calling a remote PDP on every request adds latency and a dependency. Run the engine as a library or sidecar (OPA, Cedar), cache decisions carefully, and decide fail-closed behaviour.
- Tokens with embedded roles go stale until refresh. Sensitive decisions should read current data.
- Log decisions (who, what, which policy, allow/deny) for audit; test policies like code, with unit tests and review.

## Interview questions

1. **What's the difference between authentication and authorization, and which HTTP status codes map to each?**
   Authentication establishes identity (password, OIDC, JWT validation, mTLS); authorization decides what that identity may do. Failing authentication is 401 (with a `WWW-Authenticate` hint); passing it but lacking permission is 403. Returning 404 for objects the caller can't see is a valid choice to avoid leaking existence.

2. **Design authorization for a multi-tenant SaaS where users have roles per workspace and can share individual documents.**
   Tenant isolation first: every request carries a tenant id from the token, and every query is scoped by it (row-level security or partitioned keys). Roles per workspace are RBAC; per-document sharing and folder inheritance are relationships, so model them in a ReBAC system (OpenFGA/SpiceDB, or Cedar via Amazon Verified Permissions with entity hierarchies). The gateway enforces coarse checks, services ask the engine for object-level decisions, and every decision is logged.

3. **How does AWS IAM evaluate a request when there are identity and resource policies?**
   It starts from an implicit deny. Any explicit Deny in any applicable policy (SCPs, permission boundaries, session, identity, resource) wins. Otherwise it needs an Allow that isn't capped by SCPs, permission boundaries or session policies. Within one account an Allow in either the identity or the resource policy is enough; cross-account it needs both sides to allow.

4. **Where would you enforce authorization in a microservices system behind an API gateway?**
   In layers: the gateway rejects unauthenticated calls and enforces coarse scope/role rules, the mesh (Istio AuthorizationPolicy) restricts which service identities may call which services, and each service enforces object-level rules because only it knows ownership. The policy logic can be shared (an OPA bundle or Cedar policies) while enforcement stays distributed.

5. **Explain OPA vs Cedar.**
   OPA is a general-purpose policy engine with the Rego language, used for Kubernetes admission (Gatekeeper), API authz and infrastructure checks; flexible but Rego has a learning curve. Cedar is a purpose-built authorization language from AWS with permit/forbid, entity hierarchies and analysis tooling (it can prove properties about policies); Amazon Verified Permissions hosts it. Both decouple policy from code and run in-process for low latency.

## Try it

```bash
cd chapters/11-authorization
python3 rbac_abac.py

# OPA (https://www.openpolicyagent.org/docs/latest/#running-opa), if installed:
opa check policy.rego
opa eval -d policy.rego -i opa-input.json 'data.docs.authz' --format pretty
# -> allow: false, reasons: writes only on your own team's docs, data residency

# Cedar CLI (cargo install cedar-policy-cli), if installed:
cedar check-parse --policies policy.cedar

# Kubernetes RBAC: can this ServiceAccount read Secrets?
kubectl auth can-i get secrets -n shop --as=system:serviceaccount:shop:cart
```

## Further reading

- Open Policy Agent documentation: https://www.openpolicyagent.org/docs/latest/
- Cedar policy language: https://docs.cedarpolicy.com/
- Amazon Verified Permissions User Guide: https://docs.aws.amazon.com/verifiedpermissions/latest/userguide/what-is-avp.html
- OWASP Authorization Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
