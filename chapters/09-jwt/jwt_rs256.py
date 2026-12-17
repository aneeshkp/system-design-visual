#!/usr/bin/env python3
"""RS256 JWTs with a JWKS, using PyJWT and cryptography.

  pip install -r requirements.txt
  python3 jwt_rs256.py

The "auth server" generates a throwaway RSA key pair in memory at startup
(nothing is written to disk), signs tokens with the private key and
publishes only the public key as a JWKS. The "API" verifies tokens using the
JWKS alone: it never sees the private key and never calls the auth server
per request.
"""
import hashlib
import hmac
import json
import time
import uuid

try:
    import jwt
    from jwt import PyJWKSet
    from cryptography.hazmat.primitives.asymmetric import rsa
except ImportError:
    raise SystemExit("Needs PyJWT and cryptography: pip install -r requirements.txt")

ISSUER = "https://auth.example.com"
AUDIENCE = "orders-api"


class AuthServer:
    def __init__(self):
        self.keys = {}  # kid -> private key (in memory only)
        self.active_kid = None
        self.rotate()

    def rotate(self):
        kid = f"key-{uuid.uuid4().hex[:8]}"
        self.keys[kid] = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.active_kid = kid
        return kid

    def retire(self, kid):
        self.keys.pop(kid, None)

    def issue(self, sub, role, ttl=900, now=None):
        now = int(time.time() if now is None else now)
        claims = {"iss": ISSUER, "aud": AUDIENCE, "sub": sub, "role": role,
                  "iat": now, "exp": now + ttl}
        return jwt.encode(claims, self.keys[self.active_kid], algorithm="RS256",
                          headers={"kid": self.active_kid})

    def jwks(self):
        """What /.well-known/jwks.json would return: public keys only."""
        out = []
        for kid, priv in self.keys.items():
            jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
            jwk.update({"kid": kid, "use": "sig", "alg": "RS256"})
            out.append(jwk)
        return {"keys": out}


class Api:
    def __init__(self, fetch_jwks):
        self.fetch_jwks = fetch_jwks
        self.cache = None
        self.fetches = 0

    def _key_for(self, kid):
        for attempt in range(2):
            if self.cache is None or attempt == 1:  # refetch once on unknown kid
                self.cache = PyJWKSet.from_dict(self.fetch_jwks())
                self.fetches += 1
            for k in self.cache.keys:
                if k.key_id == kid:
                    return k.key
        raise jwt.InvalidTokenError(f"unknown kid {kid}")

    def handle(self, token, now=None):
        try:
            kid = jwt.get_unverified_header(token).get("kid")
            claims = jwt.decode(
                token, self._key_for(kid),
                algorithms=["RS256"],            # pinned: never trust the header's alg
                audience=AUDIENCE, issuer=ISSUER,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
                leeway=30,
            )
            return f"200 hello user {claims['sub']} ({claims['role']})"
        except jwt.InvalidTokenError as exc:
            return f"401 {type(exc).__name__}: {exc}"


def main():
    auth = AuthServer()
    api = Api(auth.jwks)

    token = auth.issue("42", "viewer")
    print("Token header :", jwt.get_unverified_header(token))
    print("Token payload:", jwt.decode(token, options={"verify_signature": False}))
    pub = auth.jwks()["keys"][0]
    print(f"JWKS entry   : kty={pub['kty']} kid={pub['kid']} n={pub['n'][:20]}... e={pub['e']}\n")

    print("1) Valid token:            ", api.handle(token))
    print("2) Same token again:       ", api.handle(token), f"(JWKS fetched {api.fetches}x, then cached)")

    h, p, s = token.split(".")
    forged_payload = jwt.utils.base64url_encode(json.dumps(
        {**jwt.decode(token, options={"verify_signature": False}), "role": "admin"}).encode()).decode()
    print("3) Payload edited to admin:", api.handle(f"{h}.{forged_payload}.{s}"))

    # Algorithm-confusion attempt: sign HS256 using the PUBLIC key as the HMAC
    # secret. A verifier that trusted the header's alg could accept this.
    # Pinning algorithms=["RS256"] rejects it before any key is used.
    hs_header = jwt.utils.base64url_encode(json.dumps(
        {"alg": "HS256", "typ": "JWT", "kid": auth.active_kid}).encode()).decode()
    fake_secret = json.dumps(pub).encode()
    fake_sig = jwt.utils.base64url_encode(
        hmac.new(fake_secret, f"{hs_header}.{p}".encode(), hashlib.sha256).digest()).decode()
    print("4) HS256 w/ public key:    ", api.handle(f"{hs_header}.{p}.{fake_sig}"))

    print("5) Expired (20 min later): ", api.handle(auth.issue("42", "viewer", now=time.time() - 1200)))

    old_kid = auth.active_kid
    new_kid = auth.rotate()
    new_token = auth.issue("7", "editor")
    print(f"\nRotated keys: {old_kid} -> {new_kid}. JWKS now publishes both.")
    print("6) New-kid token:          ", api.handle(new_token), f"(unknown kid -> refetch, fetches={api.fetches})")
    print("7) Old-kid token:          ", api.handle(token))
    auth.retire(old_kid)
    api.cache = None  # pretend the cache TTL elapsed
    print(f"Retired {old_kid} once all its tokens had expired.")
    print("8) Old-kid token now:      ", api.handle(token))


if __name__ == "__main__":
    main()
