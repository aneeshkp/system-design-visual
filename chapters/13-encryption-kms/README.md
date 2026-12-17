# Encryption and key management

## In one minute

Encrypting data is the easy part; keeping the keys safe is the real job. Use **TLS in transit** on every network hop and **encryption at rest** for disks, databases, snapshots and backups. At rest, the standard design is **envelope encryption**: a fresh **data key** encrypts the data inside your app, and a **KMS key** that never leaves the key management service encrypts (wraps) that data key. You store the wrapped key next to the data. To read, you send the small wrapped key to KMS, which checks that your role may use the key, logs the call and hands back the data key. Application secrets live in a secrets manager (AWS Secrets Manager, HashiCorp Vault), not in code or plain Kubernetes Secrets. And user passwords are never encrypted at all: you store a slow, salted **hash**.

## How it works

These steps match the animation on the site.

1. To store a file, the app calls **GenerateDataKey**. KMS returns a new data key twice: in plain form, and wrapped by a KMS key that stays inside KMS.
2. The app encrypts the file locally with AES-256-GCM, drops the plain data key from memory as soon as it can, and stores the ciphertext together with the wrapped key.
3. Someone copies the disk or a backup. To read it they need KMS to unwrap the data key, and their identity has no permission, so all they hold is ciphertext.
4. The app reads the file and sends only the wrapped key to KMS (**Decrypt**). The key policy allows this role, KMS records the call in the audit log (CloudTrail on AWS) and returns the data key, and the app decrypts locally.
5. **Rotation** adds new key material to the same KMS key. New data keys are wrapped with the new version, and old wrapped keys still decrypt because KMS keeps the old versions. No data has to be re-encrypted.
6. Passwords are different. Store a slow salted hash (argon2id, bcrypt or scrypt), never an encrypted copy. At login, hash the attempt with the stored salt and compare.

`envelope.py` runs all of this with real AES-256-GCM (from the `cryptography` package when it is installed; without it the script falls back to a toy cipher that is clearly labelled as not real crypto). The KMS is a small pretend class with a key policy, encryption context, rotation, re-encryption, key deletion (crypto-shredding) and an audit log. It also shows that base64 is not encryption, and hashes passwords with the standard library's scrypt.

`kms-key-policy.json` is an example AWS KMS key policy with least privilege: admins can manage the key but not use it, the orders service can create and unwrap data keys only for its own encryption context, and reporting can only decrypt. `vault-transit-policy.hcl` is the same idea for HashiCorp Vault's transit engine. For Kubernetes `EncryptionConfiguration` and `ExternalSecret` examples, see chapter 32, ConfigMaps and Secrets.

## Key terms

- **Encryption in transit**: TLS (or mTLS) protecting data while it moves between machines.
- **Encryption at rest**: data encrypted where it is stored: disks (EBS), object stores (S3), databases, snapshots, backups.
- **Symmetric encryption**: one key encrypts and decrypts. AES-256-GCM is the usual choice; GCM also detects tampering.
- **KMS (key management service)**: a service that stores keys in hardware security modules, never exports them, enforces who may use each key and logs every use. AWS KMS, Google Cloud KMS, Azure Key Vault, Vault transit.
- **KMS key (key encryption key, KEK)**: the long-lived key inside KMS. You never see it.
- **Data key (data encryption key, DEK)**: a short-lived key that encrypts your data. You keep only its wrapped form.
- **Envelope encryption**: data encrypted by a DEK, DEK encrypted by a KEK. AWS KMS's direct Encrypt call only takes up to 4 KB, so anything larger uses this pattern.
- **Encryption context / AAD**: non-secret labels (service, object name, tenant) bound into the ciphertext. Decrypting with different labels fails, and the labels appear in the audit log.
- **Key policy**: the resource policy on a KMS key that says which principals may do what with it.
- **Key rotation**: new key material for the same key id. Old versions stay available to decrypt. AWS KMS rotates customer-managed keys yearly by default when automatic rotation is on, and the period can be changed.
- **Re-encrypt / rewrap**: unwrap and wrap a data key again under the newest version, inside KMS, without touching the data.
- **Crypto-shredding**: deleting the key so every copy of data under it, backups included, becomes unreadable.
- **Secrets manager**: a store for passwords, API tokens and certificates with access control, audit and rotation (AWS Secrets Manager, Vault, GCP Secret Manager).
- **Kubernetes Secret**: values stored base64-encoded in etcd. Protection comes from etcd encryption at rest (a KMS provider), RBAC and limiting who can create pods.
- **Password hashing**: a deliberately slow, salted, one-way function. argon2id is the first choice; bcrypt and scrypt are acceptable. Fast hashes like SHA-256 alone are not.
- **Salt**: random bytes stored with each hash so identical passwords get different hashes and precomputed tables don't work.

## Trade-offs and pitfalls

- **Encryption at rest protects against stolen disks and backups, not against your own app.** Anyone who can call your API, or who has the app's role, reads plaintext. Access control and least privilege on key use matter as much as the encryption.
- **One key for everything means one mistake exposes everything.** Use separate keys per service, environment or tenant, so a leaked role or a deleted key has a limited blast radius.
- **Least privilege on keys.** Separate who manages a key from who uses it. Grant `GenerateDataKey` only to writers and `Decrypt` only to readers, and pin them to an encryption context. Watch the audit log for unusual Decrypt calls.
- **KMS is on the hot path.** Each object read can mean a Decrypt call, and KMS has request quotas and latency. Cache plain data keys briefly in memory for many small objects (the AWS Encryption SDK has a data key cache), and accept that this weakens the "every use is logged" property a little.
- **Deleting a key is permanent.** AWS KMS makes you schedule deletion with a waiting period (7 to 30 days) for this reason. Prefer disabling a key first and watching for failures.
- **Secrets in the wrong place leak.** Not in git, container images, environment dumps or logs. Pull them at runtime from a secrets manager, give each workload its own identity (IRSA or EKS Pod Identity on AWS, Kubernetes ServiceAccounts with Vault), and rotate them.
- **base64 is not encryption.** A Kubernetes Secret is readable by anyone with etcd access, a backup of etcd, `get` on Secrets, or the right to create a pod that mounts it. Turn on encryption at rest with a KMS provider and tighten RBAC.
- **Never encrypt passwords.** Anything encrypted can be decrypted by whoever gets the key. Hash with argon2id, bcrypt or scrypt using current recommended settings, and compare in constant time.
- **Don't invent crypto.** Use AES-GCM or ChaCha20-Poly1305 from a well-known library, never reuse a nonce with the same key, and let KMS or a vetted SDK handle key wrapping.

## Interview questions

1. **Explain envelope encryption and why it is used.**
   A fresh data key encrypts the data locally, and a KMS key that never leaves KMS encrypts the data key. The wrapped data key is stored with the data. Only small keys travel to KMS, so large data never crosses the network to it; access is controlled and logged per key; rotating the KMS key doesn't require re-encrypting the data; and deleting or disabling one key cuts off everything under it.

2. **Walk through the calls to write and read an encrypted object with AWS KMS.**
   Write: call GenerateDataKey with the key id and an encryption context; get Plaintext and CiphertextBlob; encrypt the object with AES-GCM using Plaintext; store the ciphertext and CiphertextBlob; discard Plaintext. Read: load both, call Decrypt with CiphertextBlob and the same context; KMS checks the key policy and IAM, logs to CloudTrail and returns the plaintext key; decrypt locally. S3 and most AWS services do exactly this for you with SSE-KMS.

3. **How do you keep database passwords and API keys out of your code on Kubernetes?**
   Store them in AWS Secrets Manager or Vault. Give each workload its own identity (IRSA or EKS Pod Identity, or a Vault Kubernetes auth role) that can read only its own secrets. Sync them in with External Secrets Operator or mount them with the Secrets Store CSI driver. Turn on etcd encryption at rest, restrict RBAC on Secrets, and rotate the secrets on a schedule.

4. **Are Kubernetes Secrets encrypted?**
   Not by default: they are base64-encoded in etcd, which anyone can decode. You enable encryption at rest in the API server's EncryptionConfiguration, ideally with a KMS provider so etcd holds only data wrapped by a key outside the cluster. Managed services like EKS integrate this with a KMS key. You still need RBAC, because anyone who can read the Secret through the API gets plaintext.

5. **How should a service store user passwords?**
   As a hash from a slow, salted password hashing function: argon2id first, otherwise bcrypt or scrypt, with current recommended cost settings. Each password gets its own random salt. At login, hash the attempt with the stored salt and parameters and compare in constant time. Never encrypt passwords, and never use a fast hash like SHA-256 alone.

6. **A developer's laptop with a copy of production data was stolen. What limits the damage?**
   Disk encryption on the laptop; data that was encrypted with KMS keys the laptop's credentials can no longer use (revoke them now); audit logs showing which keys and objects that identity touched; per-tenant or per-dataset keys limiting the scope; and a policy that production data isn't copied to laptops in the first place.

## Try it

```bash
cd chapters/13-encryption-kms
python3 envelope.py

# With the AWS CLI and your own test key (example only; replace CHANGE_ME):
# aws kms generate-data-key --key-id alias/CHANGE_ME --key-spec AES_256 \
#     --encryption-context service=orders
# aws kms decrypt --ciphertext-blob fileb://wrapped.bin --encryption-context service=orders
# aws kms put-key-policy --key-id CHANGE_ME --policy-name default --policy file://kms-key-policy.json

# With a local Vault dev server you already run (example only):
# vault secrets enable transit
# vault write -f transit/keys/orders type=aes256-gcm96
# vault write -f transit/datakey/wrapped/orders      # returns only the wrapped data key
# vault write -f transit/keys/orders/rotate
```

## Further reading

- AWS KMS concepts, including envelope encryption and encryption context: https://docs.aws.amazon.com/kms/latest/developerguide/concepts.html
- AWS KMS, Rotating keys: https://docs.aws.amazon.com/kms/latest/developerguide/rotate-keys.html
- AWS Secrets Manager: https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html
- HashiCorp Vault, Transit secrets engine: https://developer.hashicorp.com/vault/docs/secrets/transit
- Kubernetes, Encrypting confidential data at rest: https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/
- Kubernetes, Using a KMS provider for data encryption: https://kubernetes.io/docs/tasks/administer-cluster/kms-provider/
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
