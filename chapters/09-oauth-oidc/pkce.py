#!/usr/bin/env python3
"""PKCE (RFC 7636) and the authorization code flow, simulated end to end.

1. Generates a code_verifier and its S256 code_challenge, exactly as a real
   client would, and prints the /authorize URL it would open.
2. Simulates an authorization server that stores the challenge with the code
   and checks the verifier at the token endpoint, showing why a stolen code
   is useless without the verifier.

Nothing touches the network. All values are generated at runtime.

Run: python3 pkce.py
"""
import base64
import hashlib
import secrets
from urllib.parse import urlencode

AUTHORIZE_ENDPOINT = "https://auth.example.com/oauth2/authorize"
CLIENT_ID = "CHANGE_ME_CLIENT_ID"
REDIRECT_URI = "https://app.example.com/callback"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def make_verifier() -> str:
    # 32 random bytes -> 43 base64url chars (RFC 7636 allows 43 to 128).
    return b64url(secrets.token_bytes(32))


def s256(verifier: str) -> str:
    return b64url(hashlib.sha256(verifier.encode("ascii")).digest())


class AuthorizationServer:
    def __init__(self):
        self.codes = {}

    def authorize(self, client_id, redirect_uri, code_challenge, method, state, nonce):
        assert method == "S256", "plain is allowed by the RFC but should not be used"
        code = secrets.token_urlsafe(24)
        self.codes[code] = {"client_id": client_id, "redirect_uri": redirect_uri,
                            "challenge": code_challenge, "nonce": nonce, "used": False}
        return f"{redirect_uri}?{urlencode({'code': code, 'state': state})}", code

    def token(self, code, code_verifier, client_id, redirect_uri):
        rec = self.codes.get(code)
        if not rec:
            return 400, {"error": "invalid_grant", "error_description": "unknown code"}
        if rec["used"]:
            return 400, {"error": "invalid_grant", "error_description": "code already used"}
        if rec["client_id"] != client_id or rec["redirect_uri"] != redirect_uri:
            return 400, {"error": "invalid_grant", "error_description": "client/redirect mismatch"}
        if s256(code_verifier) != rec["challenge"]:
            return 400, {"error": "invalid_grant", "error_description": "PKCE verification failed"}
        rec["used"] = True  # codes are single use
        return 200, {"access_token": "<opaque or JWT>", "id_token": "<JWT with nonce>",
                     "refresh_token": "<opaque>", "token_type": "Bearer", "expires_in": 900}


def main():
    verifier = make_verifier()
    challenge = s256(verifier)
    state = secrets.token_urlsafe(16)   # CSRF protection for the redirect
    nonce = secrets.token_urlsafe(16)   # binds the ID token to this login
    print("Client generates, and keeps secret in its own session:")
    print(f"  code_verifier  = {verifier}  ({len(verifier)} chars)")
    print("Client sends only the hash:")
    print(f"  code_challenge = BASE64URL(SHA256(verifier)) = {challenge}\n")

    params = {"response_type": "code", "client_id": CLIENT_ID, "redirect_uri": REDIRECT_URI,
              "scope": "openid profile email", "state": state, "nonce": nonce,
              "code_challenge": challenge, "code_challenge_method": "S256"}
    print("Step 1: browser is redirected to")
    print(f"  {AUTHORIZE_ENDPOINT}?{urlencode(params)}\n")

    asrv = AuthorizationServer()
    callback, code = asrv.authorize(CLIENT_ID, REDIRECT_URI, challenge, "S256", state, nonce)
    print("Step 2-3: user logs in and consents at the IdP, which redirects back to")
    print(f"  {callback}")
    print("  Client checks that state matches what it sent: "
          f"{'OK' if f'state={state}' in callback else 'MISMATCH'}\n")

    print("Attack: malware on the device intercepts the redirect and steals the code.")
    st, body = asrv.token(code, make_verifier(), CLIENT_ID, REDIRECT_URI)
    print(f"  attacker POST /token with a guessed verifier -> {st} {body}\n")

    print("Step 4: the real client redeems the code with its verifier (back channel):")
    st, body = asrv.token(code, verifier, CLIENT_ID, REDIRECT_URI)
    print(f"  -> {st} {body}\n")

    print("Replay: the same code again")
    st, body = asrv.token(code, verifier, CLIENT_ID, REDIRECT_URI)
    print(f"  -> {st} {body}\n")
    print("Next: validate the ID token (signature via JWKS, iss, aud == client_id,")
    print("exp, and nonce == the nonce you sent), then call APIs with the access token.")


if __name__ == "__main__":
    main()
