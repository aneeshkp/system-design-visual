#!/usr/bin/env python3
"""Build, sign and verify a JWT by hand (HS256), standard library only.

Shows that a JWT is just base64url(header).base64url(payload).signature,
that anyone can read the payload, that tampering breaks the signature, and
the checks a verifier must make (alg, exp, nbf, iss, aud).

The HMAC secret is generated fresh at runtime; nothing is written to disk.

Run: python3 jwt_hs256.py
"""
import base64
import hashlib
import hmac
import json
import secrets
import time

ISSUER = "https://auth.example.com"
AUDIENCE = "orders-api"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64url_decode(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def sign(payload: dict, key: bytes, kid="k1") -> str:
    header = {"alg": "HS256", "typ": "JWT", "kid": kid}
    h = b64url(json.dumps(header, separators=(",", ":")).encode())
    p = b64url(json.dumps(payload, separators=(",", ":")).encode())
    sig = hmac.new(key, f"{h}.{p}".encode(), hashlib.sha256).digest()
    return f"{h}.{p}.{b64url(sig)}"


class InvalidToken(Exception):
    pass


def verify(token: str, keys: dict, now=None, leeway=30) -> dict:
    now = time.time() if now is None else now
    try:
        h, p, s = token.split(".")
        header = json.loads(b64url_decode(h))
        payload = json.loads(b64url_decode(p))
    except ValueError as exc:
        raise InvalidToken(f"malformed: {exc}")

    # 1. Pin the algorithm. Never let the token choose (alg "none" attacks,
    #    RS256/HS256 confusion).
    if header.get("alg") != "HS256":
        raise InvalidToken(f"unexpected alg {header.get('alg')!r}")
    # 2. Pick the key by kid (supports rotation).
    key = keys.get(header.get("kid"))
    if key is None:
        raise InvalidToken("unknown kid")
    # 3. Signature, compared in constant time.
    expected = hmac.new(key, f"{h}.{p}".encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(expected, b64url_decode(s)):
        raise InvalidToken("bad signature")
    # 4. Registered claims.
    if payload.get("exp", 0) + leeway < now:
        raise InvalidToken("expired")
    if payload.get("nbf", 0) - leeway > now:
        raise InvalidToken("not yet valid")
    if payload.get("iss") != ISSUER:
        raise InvalidToken("wrong issuer")
    aud = payload.get("aud")
    if AUDIENCE not in (aud if isinstance(aud, list) else [aud]):
        raise InvalidToken("wrong audience")
    return payload


def attempt(label, token, keys, now=None):
    try:
        claims = verify(token, keys, now)
        print(f"  ACCEPT  {label}: sub={claims['sub']} role={claims['role']}")
    except InvalidToken as exc:
        print(f"  REJECT  {label}: {exc}")


def main():
    key = secrets.token_bytes(32)  # throwaway secret, lives only in memory
    keys = {"k1": key}
    now = int(time.time())
    claims = {
        "iss": ISSUER, "sub": "42", "aud": AUDIENCE, "role": "viewer",
        "iat": now, "nbf": now, "exp": now + 15 * 60, "jti": secrets.token_hex(8),
    }
    token = sign(claims, key)
    h, p, s = token.split(".")
    print("A signed JWT (header.payload.signature):")
    print(f"  {h}\n  .{p}\n  .{s}\n")
    print("Anyone can decode the payload; it is signed, not encrypted:")
    print("  header :", json.loads(b64url_decode(h)))
    print("  payload:", json.loads(b64url_decode(p)), "\n")

    print("Verification results:")
    attempt("original token", token, keys)

    forged_payload = dict(claims, role="admin")
    forged = f"{h}.{b64url(json.dumps(forged_payload, separators=(',', ':')).encode())}.{s}"
    attempt("payload edited to role=admin, old signature", forged, keys)

    none_header = b64url(json.dumps({"alg": "none", "typ": "JWT"}).encode())
    attempt("alg 'none' with signature removed", f"{none_header}.{p}.", keys)

    attacker_key = secrets.token_bytes(32)
    attempt("re-signed with the attacker's own key", sign(forged_payload, attacker_key), keys)

    attempt("same token, 20 minutes later", token, keys, now=now + 20 * 60)

    other_aud = sign(dict(claims, aud="billing-api"), key)
    attempt("valid token meant for billing-api", other_aud, keys)

    print("\nKey rotation with kid: add k2, sign new tokens with it, keep k1 until")
    print("old tokens expire, then remove k1.")
    k2 = secrets.token_bytes(32)
    keys["k2"] = k2
    attempt("new token signed with k2", sign(claims, k2, kid="k2"), keys)
    attempt("old token signed with k1 (still trusted)", token, keys)
    del keys["k1"]
    attempt("old k1 token after k1 is retired", token, keys)


if __name__ == "__main__":
    main()
