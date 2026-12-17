# ConfigMaps and Secrets

## In one minute

Configuration lives outside the container image, so the same image runs in dev, staging and production. A **ConfigMap** holds plain settings; a **Secret** holds sensitive values such as passwords and API keys. Both reach a pod as environment variables or as mounted files. The catch: Secrets are only base64-encoded, not encrypted, so real protection comes from encryption at rest with a KMS key, tight RBAC, and keeping the real value in an external store like AWS Secrets Manager or Vault and syncing it in.

## How it works

These steps match the animation on the site.

1. A ConfigMap holds plain settings (`LOG_LEVEL=info`) and reaches the pod as an environment variable via `envFrom` or `valueFrom`.
2. A Secret is stored in etcd base64-encoded, which anyone with etcd or backup access can decode, unless you enable encryption at rest. With a KMS provider, the API server encrypts each Secret with a data key wrapped by a KMS key.
3. The pod mounts the Secret as files. When the Secret changes, the kubelet updates the files (eventually, about a minute); env vars only change on restart.
4. RBAC limits who can `get`/`list`/`watch` Secrets. Anyone who can create pods in a namespace can mount any Secret there, so guard that permission too.
5. Many teams keep the real value in AWS Secrets Manager or Vault, and External Secrets Operator (or the Secrets Store CSI driver) syncs it in, so git only holds a pointer.

## Key terms

- **ConfigMap:** non-sensitive key/value data or whole files, up to 1 MiB.
- **Secret:** same shape, for sensitive data. Types include `Opaque`, `kubernetes.io/tls`, `kubernetes.io/dockerconfigjson`.
- **`data` vs `stringData`:** `data` takes base64 values; `stringData` takes plain text and is converted on write.
- **envFrom / valueFrom:** inject all keys, or one key, as environment variables.
- **Volume mount:** each key becomes a file. `subPath` mounts do **not** receive updates.
- **Immutable ConfigMaps/Secrets:** `immutable: true` prevents edits and reduces API server watch load; roll out changes by creating a new name.
- **Encryption at rest:** `EncryptionConfiguration` on the API server; providers `kms` (v2), `aescbc`, `aesgcm`, `secretbox`, `identity` (none). The first provider encrypts; all are tried for decrypting.
- **Envelope encryption:** data encrypted with a data encryption key (DEK), and the DEK encrypted with a key-encryption key in KMS that never leaves KMS.
- **External Secrets Operator (ESO):** syncs from AWS Secrets Manager, SSM Parameter Store, Vault, GCP and others into Kubernetes Secrets.
- **Secrets Store CSI Driver:** mounts external secrets directly as files, optionally also syncing to a Secret.
- **Sealed Secrets / SOPS:** encrypt Secret manifests so the ciphertext can live in git.

## Trade-offs and pitfalls

- **"base64 is not encryption."** Committing a Secret manifest with real values leaks it permanently in git history. Rotate anything that was ever committed.
- **Env vars leak more easily** than files: crash dumps, `/proc/<pid>/environ`, child processes, debug endpoints that print the environment, and logs. Prefer files for real secrets.
- **Config changes don't restart pods.** Env vars are fixed at start; mounted files update but the app must re-read them. A common pattern is a checksum annotation on the pod template (Helm does this with `sha256sum`) or a reloader controller.
- **`list` on Secrets is as powerful as `get`:** it returns all values in the namespace. So is `watch`.
- **Pod creation is a path to Secrets:** a user allowed to create pods can mount any Secret in that namespace. Separate namespaces by trust boundary.
- **The `identity` provider must stay** in the list until all old data is rewritten, or old Secrets become unreadable; and removing the KMS key (or losing access to it) makes encrypted Secrets unrecoverable.
- **ESO caches values in a Kubernetes Secret,** so etcd encryption and RBAC still matter. The CSI driver can avoid a Secret object entirely, at the cost of the pod depending on the external store at start.
- **The ESO API version** is `external-secrets.io/v1` in current releases; older installs used `v1beta1`.

## Interview questions

**1. Are Kubernetes Secrets secure?**
Not by default: they're base64-encoded in etcd, readable by anyone with etcd access, backup access, or `get`/`list` RBAC on Secrets, and by anyone who can create pods in the namespace. You make them reasonably secure by enabling KMS envelope encryption at rest (on EKS, envelope encryption with an AWS KMS key), tightening RBAC, isolating namespaces, preferring file mounts, and sourcing values from a secrets manager with rotation and audit logs.

**2. How would you manage secrets for a GitOps workflow on EKS?**
Keep only references in git: an ExternalSecret pointing at AWS Secrets Manager, with External Secrets Operator authenticating via IRSA or EKS Pod Identity so no static AWS keys exist. Secrets Manager handles rotation (for RDS, natively), and ESO's refresh interval picks up new values. Alternatives are Sealed Secrets or SOPS with KMS when the team prefers ciphertext in git.

**3. You updated a ConfigMap and nothing changed. Why?**
If the app reads it as env vars, they're only set at container start, so pods must restart. If it's a mounted volume, the kubelet updates files after a sync delay, but the app has to re-read them, and `subPath` mounts never update. The usual fix is a rollout triggered by a config checksum annotation, or a controller like Reloader.

**4. How does KMS envelope encryption work for etcd?**
The API server generates a data encryption key, encrypts the Secret with it, then asks the KMS plugin to encrypt the DEK with a key that lives in KMS; it stores the ciphertext and the wrapped DEK together. On read, the wrapped DEK goes to KMS for decryption (KMS v2 caches DEKs to avoid a KMS call per read). Stealing etcd or a backup is then useless without KMS access, and KMS logs every use in CloudTrail.

**5. How do you rotate a database password without downtime?**
Use a two-credential pattern: create the new credential alongside the old, update the secret store, let the new value propagate (ESO refresh, then pods re-read files or roll), confirm all clients use the new one, then revoke the old. Secrets Manager's rotation for RDS uses alternating users for exactly this reason.

## Try it

On kind or minikube:

```bash
kubectl apply -f configmap.yaml -f secret.yaml -f pod-using-both.yaml
kubectl wait --for=condition=Ready pod/config-demo --timeout=60s
kubectl logs config-demo

# See that a Secret is only base64
kubectl get secret app-secret -o jsonpath='{.data.DB_PASSWORD}' | base64 -d; echo

# Mounted files update, env vars don't
kubectl patch secret app-secret --type merge -p '{"stringData":{"DB_PASSWORD":"CHANGE_ME_2"}}'
sleep 70
kubectl exec config-demo -- cat /etc/creds/db-password; echo    # new value
kubectl patch configmap app-config --type merge -p '{"data":{"LOG_LEVEL":"debug"}}'
kubectl exec config-demo -- sh -c 'echo $LOG_LEVEL'               # still "info" until restart

# Who can read Secrets?
kubectl auth can-i get secrets --as=system:serviceaccount:default:default
kubectl auth can-i list secrets -n default --as=jane
```

`encryption-config.yaml` is for self-managed API servers (kubeadm, kind with extra config) and needs a running KMS plugin; on EKS use envelope encryption with a KMS key instead. To check that a Secret is encrypted in etcd on a self-managed cluster, read it directly with `etcdctl get /registry/secrets/default/app-secret | hexdump -C`: it should start with `k8s:enc:kms:v2:`.

`external-secret.yaml` needs External Secrets Operator, a real Secrets Manager secret and an IAM role; replace the `CHANGE_ME` values before applying. Then `kubectl get externalsecret app-secret` should show `SecretSynced`.

Clean up: `kubectl delete -f pod-using-both.yaml -f secret.yaml -f configmap.yaml`.

## Further reading

- Secrets: https://kubernetes.io/docs/concepts/configuration/secret/
- Good practices for Kubernetes Secrets: https://kubernetes.io/docs/concepts/security/secrets-good-practices/
- Encrypting confidential data at rest: https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/
- External Secrets Operator, AWS Secrets Manager provider: https://external-secrets.io/latest/provider/aws-secrets-manager/
