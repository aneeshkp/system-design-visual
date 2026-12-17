# JWT (JSON Web Token)

## In one minute

A JWT is a signed note that says who you are, what you may do and when the note expires. It has three base64url parts, `header.payload.signature`. The issuer signs it once at login; after that any service holding the issuer's key can check it locally, with no database lookup and no call to the auth server, which is why JWTs scale so well. The catch: the payload is readable by anyone (signed, not encrypted), and a valid token stays valid until it expires, so revocation is hard.

## How it works

1. You sign in once. The auth server checks your password.
2. It builds a payload (`sub: 42`, `role`, `exp` in 15 minutes), signs `header.payload` with its private key, and returns the JWT.
3. Every API call carries it: `Authorization: Bearer <token>`.
4. The API verifies the signature with the public key, fetched once from the issuer's JWKS URL and cached, then checks `exp`, `iss` and `aud`. No database, no call to the auth server.
5. Someone edits the payload to `role=admin`. The signature no longer matches, so it's rejected.
6. Tokens expire. A short-lived access token plus a refresh token keeps a stolen token's useful window small.

`jwt_hs256.py` builds and verifies tokens by hand (standard library only) and shows every rejection case. `jwt_rs256.py` does the RS256 + JWKS version with PyJWT, including key rotation via `kid`.

## Key terms

- **Header**: `alg` (HS256, RS256, ES256, EdDSA), `typ`, `kid` (which key signed it).
- **Registered claims**: `iss` (issuer), `sub` (subject), `aud` (audience), `exp` (expiry), `nbf` (not before), `iat` (issued at), `jti` (unique id, useful for deny-lists).
- **HS256**: HMAC with one shared secret. Everyone who can verify can also mint tokens.
- **RS256 / ES256**: sign with a private key, verify with a public key. Verifiers can't mint tokens.
- **JWKS**: a JSON document of public keys at a well-known URL (`jwks_example.json` shows the shape with fake values).
- **JWS vs JWE**: signed (the usual "JWT") vs encrypted. Most JWTs are JWS.
- **Access token / refresh token**: short-lived bearer token for APIs / longer-lived token, kept server-side or in an HttpOnly cookie, used to get new access tokens.
- **Bearer token**: whoever holds it can use it. Protect it like a password in transit and at rest.

## Trade-offs and pitfalls

- **Revocation**: you can't un-issue a JWT. Keep access tokens short (5 to 15 minutes), revoke refresh tokens server-side, and use a `jti` deny-list only for emergencies.
- **Always pin the algorithm** in the verifier. Never accept `alg: none`; never let an RS256 verifier accept HS256 (the "algorithm confusion" attack where the public key is used as an HMAC secret).
- **Check `aud`** so a token minted for one service can't be replayed at another; check `iss` and `exp` with small clock-skew leeway.
- **Don't put secrets or PII in the payload**: it's base64, not encryption, and it ends up in logs.
- **Size**: every request carries the token. Big role lists bloat headers; reference groups instead of embedding everything.
- **Storage in browsers**: `localStorage` is readable by any XSS; an HttpOnly cookie avoids that but brings CSRF concerns. For first-party web apps, server-side sessions or a backend-for-frontend are often simpler.
- **Key rotation**: publish the new key in the JWKS before signing with it, keep the old one until its tokens expire. Verifiers should refetch the JWKS on an unknown `kid` (rate limited).

## Interview questions

1. **Why do JWTs scale better than server-side sessions, and what do you give up?**
   Verification is a local signature check with a cached public key, so any number of services can authenticate requests without a shared session store or a call to the auth server. You give up instant revocation and server control: a stolen token works until `exp`, and changes to roles only apply after refresh. Short expiry plus refresh tokens is the standard compromise.

2. **HS256 vs RS256: which would you use between microservices and why?**
   RS256 (or ES256). With HS256 every verifier holds the shared secret and can therefore forge tokens, so one compromised service compromises all. With asymmetric keys only the issuer holds the private key; services just fetch public keys from the JWKS, and rotation is a JWKS update.

3. **Walk through what an API must check when it receives a JWT.**
   Parse the header and choose the key by `kid` from a cached JWKS, with the algorithm pinned by configuration. Verify the signature, then `exp` and `nbf` with small leeway, `iss` equals the expected issuer, and `aud` includes this API. Only then use `sub` and scopes/roles for authorization, which is a separate decision from authentication.

4. **A user's account is compromised and you need to cut off access now. They hold a valid JWT. What do you do?**
   Revoke their refresh tokens/sessions so no new access tokens are issued, and, if the remaining window (up to the access token's lifetime) is unacceptable, push the token's `jti` or the user's id to a short-lived deny-list checked by the gateway. For the extreme case, rotate signing keys, which invalidates everyone's tokens. This is why access tokens should be short-lived.

5. **How do Kubernetes ServiceAccount tokens relate to JWTs, and how are they used on AWS?**
   Projected ServiceAccount tokens are JWTs signed by the API server, with an audience and expiry, and the cluster publishes its OIDC discovery and JWKS. With IRSA, AWS STS trusts the EKS cluster's OIDC issuer and exchanges the pod's token for temporary IAM credentials (`AssumeRoleWithWebIdentity`). EKS Pod Identity is the newer alternative that avoids per-cluster OIDC provider setup.

6. **Where should a browser app store its access token?**
   Prefer not to hold long-lived tokens in JavaScript at all: a backend-for-frontend keeps tokens server-side and gives the browser an HttpOnly, Secure, SameSite session cookie. If a SPA must hold tokens, keep the access token in memory only, make it short-lived, and use refresh-token rotation. `localStorage` is the most exposed choice because any XSS can read it.

## Try it

```bash
cd chapters/08-jwt
python3 jwt_hs256.py                 # standard library only

pip install -r requirements.txt      # PyJWT + cryptography
python3 jwt_rs256.py                 # RS256, JWKS, rotation

# Decode any JWT's payload yourself (no verification!). Paste a token you own
# (for example one printed by jwt_hs256.py) in place of the placeholder:
TOKEN='PASTE_A_TOKEN_HERE'
python3 -c "import base64,json,sys; p=sys.argv[1].split('.')[1]; print(json.dumps(json.loads(base64.urlsafe_b64decode(p+'='*(-len(p)%4))),indent=2))" "$TOKEN"
```

## Further reading

- RFC 7519, JSON Web Token (JWT): https://www.rfc-editor.org/rfc/rfc7519
- RFC 7517, JSON Web Key (JWK): https://www.rfc-editor.org/rfc/rfc7517
- RFC 8725, JSON Web Token Best Current Practices: https://www.rfc-editor.org/rfc/rfc8725
- PyJWT documentation: https://pyjwt.readthedocs.io/
