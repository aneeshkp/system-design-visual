#!/usr/bin/env python3
"""Envelope encryption with a pretend KMS, key rotation, crypto-shredding,
base64 vs encryption, and password hashing.

The KMS here is a small in-process class that behaves like AWS KMS or Vault
transit (key policy, encryption context, audit log, rotation). It is a
teaching model: a real KMS keeps its keys inside hardware security modules,
and you call it over the network with signed requests.

The encryption itself is real AES-256-GCM from the `cryptography` package
when it is installed. If it isn't, the script falls back to a toy cipher
built from HMAC-SHA256 that is clearly labelled and is NOT real crypto.

Run: python3 envelope.py
"""
import base64
import hashlib
import hmac
import os
import time

try:
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    REAL = True
except ImportError:  # pragma: no cover - only without the package
    REAL = False

    class InvalidTag(Exception):
        pass

    class AESGCM:
        """TOY STAND-IN, NOT REAL CRYPTO. An HMAC-SHA256 keystream plus an HMAC
        tag, only so the demo runs without the cryptography package."""

        def __init__(self, key):
            self.key = key

        def _stream(self, nonce, n):
            out, counter = b"", 0
            while len(out) < n:
                out += hmac.new(self.key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
                counter += 1
            return out[:n]

        def encrypt(self, nonce, data, aad):
            ct = bytes(a ^ b for a, b in zip(data, self._stream(nonce, len(data))))
            tag = hmac.new(self.key, b"tag" + nonce + (aad or b"") + ct, hashlib.sha256).digest()[:16]
            return ct + tag

        def decrypt(self, nonce, blob, aad):
            ct, tag = blob[:-16], blob[-16:]
            good = hmac.new(self.key, b"tag" + nonce + (aad or b"") + ct, hashlib.sha256).digest()[:16]
            if not hmac.compare_digest(tag, good):
                raise InvalidTag()
            return bytes(a ^ b for a, b in zip(ct, self._stream(nonce, len(ct))))


class AccessDenied(Exception):
    pass


def ctx_bytes(context):
    """Encryption context: non-secret key/value pairs bound to the ciphertext."""
    return "&".join(f"{k}={v}" for k, v in sorted(context.items())).encode()


class PretendKMS:
    """Holds key material that never leaves this object. Callers get data keys
    and send wrapped data keys back; they never see the KMS key itself."""

    def __init__(self):
        self._keys = {}      # key_id -> list of 32-byte versions (last is current)
        self.policy = {}     # key_id -> {principal: set(actions)}
        self.audit = []      # (time, principal, action, key_id, allowed, context)

    def create_key(self, key_id, policy):
        self._keys[key_id] = [AESGCM.generate_key(256) if REAL else os.urandom(32)]
        self.policy[key_id] = policy

    def _check(self, principal, action, key_id, context):
        allowed = action in self.policy.get(key_id, {}).get(principal, set())
        self.audit.append((time.strftime("%H:%M:%S"), principal, action, key_id, allowed, context))
        if not allowed:
            raise AccessDenied(f"{principal} may not {action} with {key_id}")

    def generate_data_key(self, principal, key_id, context):
        self._check(principal, "GenerateDataKey", key_id, context)
        data_key = os.urandom(32)
        return data_key, self._wrap(key_id, data_key, context)

    def _wrap(self, key_id, data_key, context):
        version = len(self._keys[key_id]) - 1
        nonce = os.urandom(12)
        ct = AESGCM(self._keys[key_id][version]).encrypt(nonce, data_key, ctx_bytes(context))
        # The wrapped blob records which key and version made it, like a real KMS does.
        return {"key_id": key_id, "version": version, "nonce": nonce, "ct": ct}

    def decrypt(self, principal, wrapped, context):
        key_id = wrapped["key_id"]
        self._check(principal, "Decrypt", key_id, context)
        if key_id not in self._keys:
            raise AccessDenied(f"{key_id} has been deleted")
        material = self._keys[key_id][wrapped["version"]]
        return AESGCM(material).decrypt(wrapped["nonce"], wrapped["ct"], ctx_bytes(context))

    def rotate(self, key_id):
        self._keys[key_id].append(os.urandom(32))
        return len(self._keys[key_id]) - 1

    def re_encrypt(self, principal, wrapped, context):
        """Unwrap and wrap again under the current version, inside KMS."""
        data_key = self.decrypt(principal, wrapped, context)
        return self._wrap(wrapped["key_id"], data_key, context)

    def schedule_deletion(self, key_id):
        del self._keys[key_id]


def encrypt_object(kms, principal, key_id, name, data):
    context = {"service": "orders", "object": name}
    data_key, wrapped = kms.generate_data_key(principal, key_id, context)
    nonce = os.urandom(12)
    ct = AESGCM(data_key).encrypt(nonce, data, name.encode())
    del data_key  # Python can't truly wipe memory; real code keeps the key's lifetime short
    return {"name": name, "nonce": nonce, "ct": ct, "wrapped": wrapped, "context": context}


def decrypt_object(kms, principal, obj):
    data_key = kms.decrypt(principal, obj["wrapped"], obj["context"])
    return AESGCM(data_key).decrypt(obj["nonce"], obj["ct"], obj["name"].encode())


def envelope_demo():
    print("Envelope encryption" + ("" if REAL else "  (TOY CIPHER, NOT REAL CRYPTO: install 'cryptography' for AES-GCM)"))
    print(f"  cipher: {'AES-256-GCM from the cryptography package' if REAL else 'HMAC-SHA256 toy stand-in'}")
    kms = PretendKMS()
    kms.create_key("orders-key", {
        "role/orders": {"GenerateDataKey", "Decrypt"},
        "role/reporting": {"Decrypt"},
    })
    doc = b'{"order": 1042, "card_last4": "4242", "total": "59.90"}'

    obj = encrypt_object(kms, "role/orders", "orders-key", "orders/1042.json", doc)
    print(f"  1. GenerateDataKey -> 32-byte data key + wrapped copy (key version {obj['wrapped']['version']})")
    print(f"  2. encrypted {len(doc)} bytes locally -> stored ciphertext {obj['ct'][:12].hex()}... and the wrapped key")

    for who in ["role/thief", "role/reporting"]:
        try:
            plain = decrypt_object(kms, who, obj)
            print(f"  3. {who} calls Decrypt: allowed, reads {plain[:20]!r}...")
        except AccessDenied as e:
            print(f"  3. {who} calls Decrypt: DENIED ({e}); a disk copy alone is useless")

    tampered = dict(obj, ct=bytes([obj["ct"][0] ^ 1]) + obj["ct"][1:])
    try:
        decrypt_object(kms, "role/orders", tampered)
    except InvalidTag:
        print("  4. one flipped bit in the ciphertext -> authentication tag check fails, nothing returned")

    swapped = dict(obj, context={"service": "orders", "object": "orders/9999.json"})
    try:
        decrypt_object(kms, "role/orders", swapped)
    except InvalidTag:
        print("  5. wrapped key presented with another object's context -> refused (context is bound in)")

    v = kms.rotate("orders-key")
    obj2 = encrypt_object(kms, "role/orders", "orders-key", "orders/1043.json", b'{"order": 1043}')
    print(f"  6. rotate: key now has versions 0..{v}; new object uses version {obj2['wrapped']['version']},"
          f" old object still decrypts: {decrypt_object(kms, 'role/orders', obj) == doc}")
    obj["wrapped"] = kms.re_encrypt("role/orders", obj["wrapped"], obj["context"])
    print(f"  7. re-encrypt the old wrapped key inside KMS -> now version {obj['wrapped']['version']};"
          " the large ciphertext was not touched")

    kms.schedule_deletion("orders-key")
    try:
        decrypt_object(kms, "role/orders", obj)
    except AccessDenied:
        print("  8. delete the KMS key -> every object under it is unreadable forever (crypto-shredding)")

    print("\n  Audit log (every key use is recorded, allowed or not):")
    for t, who, action, key, ok, ctx in kms.audit:
        print(f"    {t}  {who:15s} {action:15s} {key:11s} {'ALLOW' if ok else 'DENY ':5s} object={ctx.get('object')}")
    print()


def base64_demo():
    print("base64 is encoding, not encryption")
    secret = b"db-password-CHANGE_ME"
    encoded = base64.b64encode(secret).decode()
    print(f"  a Kubernetes Secret stores data as base64: {encoded}")
    print(f"  anyone who can read it decodes it in one step: {base64.b64decode(encoded).decode()}")
    print("  Protect Secrets with etcd encryption at rest (a KMS provider), RBAC, and an external store.\n")


SCRYPT = dict(n=2 ** 17, r=8, p=1, maxmem=256 * 1024 * 1024, dklen=32)  # OWASP's minimum for scrypt


def hash_password(password):
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **SCRYPT)
    return salt, digest


def verify_password(password, salt, digest):
    attempt = hashlib.scrypt(password.encode(), salt=salt, **SCRYPT)
    return hmac.compare_digest(attempt, digest)


def password_demo():
    print("Passwords: store a slow salted hash, never an encrypted copy")
    t0 = time.perf_counter()
    salt1, h1 = hash_password("correct horse battery staple")
    took = time.perf_counter() - t0
    salt2, h2 = hash_password("correct horse battery staple")
    print(f"  scrypt (N=2^17, r=8, p=1) took {took * 1000:.0f} ms and about 128 MB of memory for one hash")
    print(f"  same password, two random salts -> different hashes: {h1.hex()[:16]}... vs {h2.hex()[:16]}...")
    print(f"  login with the right password: {verify_password('correct horse battery staple', salt1, h1)}")
    print(f"  login with a wrong password:   {verify_password('Tr0ub4dor&3', salt1, h1)}")
    fast = hashlib.sha256(b"correct horse battery staple").hexdigest()[:16]
    print(f"  plain SHA-256 ({fast}...) is fast, unsalted and the same for everyone: easy to crack in bulk")
    print("  argon2id is the first choice where a library is available (argon2-cffi); bcrypt and scrypt are fine too.")
    print("  An encrypted password can be decrypted by anyone who gets the key; a hash can only be checked.\n")


if __name__ == "__main__":
    envelope_demo()
    base64_demo()
    password_demo()
    print("Done.")
