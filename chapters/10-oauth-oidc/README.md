# OAuth 2.0 and OpenID Connect

## In one minute

OAuth 2.0 is a way for an app to get limited access to an API on your behalf without ever seeing your password: you log in at the identity provider, and the app receives an **access token** with specific scopes. OpenID Connect (OIDC) is a thin layer on top that adds an **ID token**, a signed JWT that tells the app who you are, plus standard discovery and user-info endpoints. "Sign in with Google" is OIDC; "let this app read your Google Photos" is OAuth. For web and mobile apps the right flow is the authorization code flow with PKCE; for service-to-service calls it's client credentials.

## How it works

1. You tap "Sign in with Google". The app sends you to the identity provider with a PKCE challenge.
2. You log in and consent on the provider's own page. The app never sees your password.
3. The provider sends you back to the app with a short-lived authorization code.
4. The app's backend swaps the code, plus the PKCE verifier, for tokens over a direct back channel.
5. The ID token tells the app who you are. The access token goes to the API to prove what the app may do.

`pkce.py` generates a real verifier/challenge pair, builds the authorize URL, and simulates the token endpoint rejecting a stolen code and a replayed code. `flow.md` walks through every step with a sequence diagram and an example discovery document.

## Key terms

- **Resource owner** (user), **client** (app), **authorization server / OpenID provider** (IdP), **resource server** (API).
- **Authorization code + PKCE**: the standard flow for all clients, public and confidential.
- **PKCE**: `code_verifier` (secret) and `code_challenge = SHA256(verifier)`; proves the party redeeming the code started the flow.
- **Client credentials**: machine-to-machine, no user.
- **Scopes**: what the access token allows (`orders:read`). **Claims**: facts inside a token (`sub`, `email`).
- **ID token** (for the app, audience = client id) vs **access token** (for the API, audience = API) vs **refresh token** (for the token endpoint only).
- **state** (CSRF on the callback), **nonce** (binds the ID token to the request), **redirect_uri** (must exactly match a registered value).
- **Discovery**: `/.well-known/openid-configuration`; keys at `jwks_uri`.
- **Confidential vs public client**: can or cannot keep a client secret (a SPA or mobile app cannot).

## Trade-offs and pitfalls

- Don't use the ID token to call APIs, and don't accept an access token as proof of login in the app. Each has its own audience.
- Validate everything: ID token signature, `iss`, `aud`, `exp`, `nonce`; on the callback, `state`; exact `redirect_uri` matching (no wildcards) to stop open-redirect token theft.
- The implicit flow and password grant are deprecated. Mobile apps should use the system browser (not an embedded web view) plus PKCE.
- Refresh tokens are powerful and long-lived. Keep them server-side, rotate on use, bind them to the client, revoke on logout.
- OAuth is delegated authorization, not a full authorization model. Scopes are coarse; fine-grained permissions still belong in your own authorization layer.
- Multi-tenant IdPs: check the issuer and tenant claim, or any tenant's users could sign in.
- Logout across apps is hard (front-channel and back-channel logout exist but aren't universally supported). Short sessions help.

## Interview questions

1. **What's the difference between OAuth 2.0 and OpenID Connect?**
   OAuth 2.0 is delegated authorization: it issues access tokens that let a client call an API with certain scopes, and says nothing standard about who the user is. OIDC adds authentication on top: an ID token (a JWT with `sub`, `iss`, `aud`, `nonce`), the `openid` scope, a userinfo endpoint and discovery. If you need "log the user in", you need OIDC.

2. **Why does the authorization code flow exchange the code on a back channel instead of returning tokens in the redirect?**
   Redirect URLs end up in browser history, logs and Referer headers, and can be intercepted by malicious apps on mobile. A short-lived, single-use code is low value; the tokens are only released over a direct TLS call from the client to the token endpoint, together with client authentication and/or the PKCE verifier. That keeps tokens out of the front channel entirely.

3. **What attack does PKCE prevent, and why is it now recommended for confidential clients too?**
   It stops authorization code interception: an attacker who steals the code (a malicious app registered for the same custom URL scheme, a leaked log) can't redeem it without the verifier, which never left the legitimate client. For confidential clients it also defends against code injection, where an attacker plants a stolen code into the victim's session. RFC 9700 recommends PKCE for all clients.

4. **How would you authenticate a backend batch job calling an internal API on AWS?**
   Use the client credentials flow against Cognito (a resource server with custom scopes and an app client with a secret held in Secrets Manager), or better, avoid static secrets: let the job use its IAM role and call the API through API Gateway with IAM (SigV4) auth. Inside EKS, a projected ServiceAccount token with IRSA/Pod Identity or a mesh identity (mTLS) can replace client secrets entirely.

5. **How would you add "Sign in with Google and corporate SSO" to a SaaS product?**
   Put a broker IdP in front (Cognito user pools, Auth0, Okta, Keycloak) that federates to Google via OIDC and to each customer's IdP via SAML or OIDC, and have your app speak one protocol (OIDC code + PKCE) to the broker. Map external identities to internal users by stable subject plus issuer, not by email alone, and handle per-tenant domain routing (home realm discovery).

6. **An access token leaked in logs. What limits the damage, and what do you change?**
   Short lifetime and narrow scopes and audience limit what it can do and for how long; revoke the associated refresh token/session. Then stop logging Authorization headers (scrub at the proxy and in log pipelines), and consider sender-constrained tokens (DPoP or mTLS-bound tokens) so a stolen token can't be used from another client.

## Try it

```bash
cd chapters/10-oauth-oidc
python3 pkce.py

# Fetch a real discovery document (needs network)
curl -s https://accounts.google.com/.well-known/openid-configuration | python3 -m json.tool | head -30

# Amazon Cognito discovery URL pattern (placeholders):
# https://cognito-idp.<region>.amazonaws.com/<user-pool-id>/.well-known/openid-configuration
```

## Further reading

- RFC 6749, The OAuth 2.0 Authorization Framework: https://www.rfc-editor.org/rfc/rfc6749
- RFC 7636, Proof Key for Code Exchange (PKCE): https://www.rfc-editor.org/rfc/rfc7636
- RFC 9700, Best Current Practice for OAuth 2.0 Security: https://www.rfc-editor.org/rfc/rfc9700
- OpenID Connect Core 1.0: https://openid.net/specs/openid-connect-core-1_0.html
