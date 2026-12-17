# Authorization code flow with PKCE, step by step

Actors: **User** (in a browser), **App** (the OAuth client; here a web app with a backend), **IdP** (authorization server / OpenID provider such as Amazon Cognito, Okta, Entra ID, Google), **API** (resource server).

```
User/Browser            App (client)                   IdP                         API
     |  click "Sign in"     |                             |                          |
     |--------------------->|                             |                          |
     |                      | make verifier, challenge,   |                          |
     |                      | state, nonce                |                          |
     |  302 to /authorize   |                             |                          |
     |<---------------------|                             |                          |
     |  GET /authorize?response_type=code&code_challenge=...&state=...&nonce=...     |
     |--------------------------------------------------->|                          |
     |        login page, MFA, consent (on the IdP's own domain)                     |
     |<-------------------------------------------------->|                          |
     |  302 to redirect_uri?code=...&state=...            |                          |
     |<---------------------------------------------------|                          |
     |  GET /callback?code&state                          |                          |
     |--------------------->|                             |                          |
     |                      | check state                 |                          |
     |                      | POST /token (back channel)  |                          |
     |                      | code + code_verifier        |                          |
     |                      |---------------------------->|                          |
     |                      |  id_token, access_token,    | check verifier hashes    |
     |                      |  refresh_token              | to the stored challenge  |
     |                      |<----------------------------|                          |
     |                      | validate id_token (JWKS,    |                          |
     |                      | iss, aud, exp, nonce)       |                          |
     |  session cookie      |                             |                          |
     |<---------------------|                             |                          |
     |                      | Authorization: Bearer access_token                     |
     |                      |------------------------------------------------------->|
     |                      |                             |   validate (JWKS, aud,   |
     |                      |                  200 data   |   scope)                 |
     |                      |<-------------------------------------------------------|
```

## The steps

1. **Start.** The user clicks "Sign in". The app creates:
   - `code_verifier`: 43 to 128 random characters, kept secret in the app's session.
   - `code_challenge = BASE64URL(SHA256(code_verifier))`.
   - `state`: random value to tie the callback to this browser (CSRF protection).
   - `nonce`: random value the IdP copies into the ID token (replay protection).
2. **Redirect to the IdP.** The browser goes to the authorization endpoint with `response_type=code`, `client_id`, `redirect_uri`, `scope=openid profile email` (plus API scopes), `state`, `nonce`, `code_challenge` and `code_challenge_method=S256`.
3. **Login and consent.** The user authenticates on the IdP's own page (password, passkey, MFA, federated login). The app never sees the password.
4. **Callback with a code.** The IdP redirects to the registered `redirect_uri` with a short-lived, single-use `code` and the same `state`. The app rejects the callback if `state` doesn't match.
5. **Code exchange on the back channel.** The app's backend POSTs to the token endpoint with `grant_type=authorization_code`, the `code`, the `redirect_uri` and the `code_verifier` (plus client authentication if it's a confidential client). The IdP hashes the verifier and compares it with the stored challenge. Tokens travel server to server, never through the browser's URL bar or history.
6. **Tokens.** The response holds:
   - `id_token` (OIDC): a JWT about the user, for the app. Validate signature (JWKS), `iss`, `aud == client_id`, `exp` and `nonce`.
   - `access_token`: for APIs; carries scopes; often a JWT, sometimes opaque.
   - `refresh_token`: to get new access tokens without another login. Store it server-side; rotate it on use.
7. **Session.** The app usually creates its own session for the browser (HttpOnly cookie) rather than handing raw tokens to JavaScript.
8. **Call APIs.** The app sends `Authorization: Bearer <access_token>`. The API validates the token (signature, `iss`, `aud` = the API, `exp`, scopes) and then makes its own authorization decision.
9. **Refresh.** Before the access token expires, the app calls the token endpoint with `grant_type=refresh_token`. If refresh-token rotation detects reuse of an old refresh token, the IdP revokes the whole chain.
10. **Logout.** Clear the app session, revoke the refresh token, and optionally call the IdP's end-session endpoint (RP-initiated logout) so the IdP session ends too.

## Other flows

- **Client credentials**: a service authenticates as itself (client secret, private key JWT, or mTLS) and gets an access token. No user, no refresh token.
- **Device authorization grant** (RFC 8628): TVs and CLIs show a code that the user enters on another device.
- **Token exchange** (RFC 8693): swap one token for another, for example to act on behalf of a user in a downstream service with a narrower audience.
- **Avoid**: the implicit flow (tokens in the URL fragment) and the resource owner password grant (the app handles the password). The OAuth 2.0 Security BCP (RFC 9700) deprecates both.

## Example discovery document

Fetched from `https://auth.example.com/.well-known/openid-configuration`. Fields shown are standard; values are placeholders.

```json
{
  "issuer": "https://auth.example.com",
  "authorization_endpoint": "https://auth.example.com/oauth2/authorize",
  "token_endpoint": "https://auth.example.com/oauth2/token",
  "userinfo_endpoint": "https://auth.example.com/oauth2/userinfo",
  "jwks_uri": "https://auth.example.com/.well-known/jwks.json",
  "end_session_endpoint": "https://auth.example.com/logout",
  "revocation_endpoint": "https://auth.example.com/oauth2/revoke",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token", "client_credentials"],
  "subject_types_supported": ["public"],
  "id_token_signing_alg_values_supported": ["RS256"],
  "scopes_supported": ["openid", "profile", "email", "offline_access"],
  "token_endpoint_auth_methods_supported": ["client_secret_basic", "private_key_jwt"],
  "code_challenge_methods_supported": ["S256"],
  "claims_supported": ["sub", "iss", "aud", "exp", "iat", "email", "email_verified", "name"]
}
```

A client library only needs the issuer URL; everything else (endpoints, keys, supported algorithms) comes from this document.
