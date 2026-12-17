# Sessions and cookies

## In one minute

With server-side sessions, the server remembers who you are in a session store, and your browser only holds a long random id in a cookie. On every request the server looks that id up. Because the store is shared (Redis, ElastiCache, DynamoDB), any app server can handle any request, and logging out deletes the record so the session dies everywhere at once. The cookie must carry no user data and must be locked down with `HttpOnly`, `Secure` and `SameSite`.

## How it works

1. You log in. App 1 checks the password and saves a session record: id `9f2c...` belongs to user 42.
2. The browser receives only the random id, in an `HttpOnly; Secure; SameSite=Lax` cookie.
3. The next request lands on App 2. It looks the id up in the shared store, so it doesn't matter which server you hit.
4. Logging out deletes the record. The session is dead everywhere, instantly.
5. An old copy of the cookie now gets `401`.

`session_server.py` runs exactly these steps with two app servers sharing one in-memory store (standing in for Redis), plus a wrong-password check and a session-fixation check.

## Key terms

- **Session id**: an opaque, unguessable token (128+ bits from a CSPRNG). Not a user id, not a JWT.
- **Session store**: shared key-value store with TTL. Redis/ElastiCache is typical; DynamoDB with TTL works too.
- **Cookie flags**: `HttpOnly` (no JavaScript access, limits XSS damage), `Secure` (HTTPS only), `SameSite=Lax|Strict|None` (cross-site sending; `None` requires `Secure`), `Path`, `Domain`, `Max-Age`/`Expires`.
- **`__Host-` prefix**: a cookie named `__Host-sid` must be Secure, have `Path=/` and no Domain, which stops subdomains from overwriting it.
- **Idle vs absolute timeout**: expire after inactivity (sliding) and also after a hard maximum.
- **Session fixation**: attacker plants a known id before login; defence is issuing a new id at login (and privilege changes).
- **CSRF**: another site makes the browser send your cookie. Defences: `SameSite`, CSRF tokens, checking `Origin`.
- **Sticky sessions**: the load balancer pins a user to one server that keeps the session in memory. Simpler, but the session dies with the server.

## Trade-offs and pitfalls

- **Sessions vs JWTs**: sessions give instant revocation, small cookies and server-controlled data, at the cost of a store lookup per request and a stateful dependency. JWTs avoid the lookup but are hard to revoke. A common hybrid: short-lived JWT access tokens plus a server-side refresh session.
- The store is now critical: make it highly available (Redis replication/Multi-AZ) and keep lookups fast; cache the session in the request scope.
- Storing big objects in the session bloats memory and network. Keep it small; load the rest from the database.
- Never put the session id in URLs (leaks via logs and Referer).
- Cookies are per domain; for APIs used by mobile apps or third parties, bearer tokens are usually a better fit.
- Remember to clear sessions on password change and "log out of all devices" (index sessions by user id).

## Interview questions

1. **Sessions or JWTs for a web app's login? Justify.**
   For a first-party web app, server-side sessions in an HttpOnly cookie are simple and secure: instant logout, nothing sensitive in the browser, easy to invalidate on password change. JWTs shine when many independent services or third parties must verify identity without calling a central store. Many systems combine them: the browser holds a session cookie, and the backend-for-frontend exchanges it for short-lived JWTs to call internal APIs.

2. **How would you scale sessions for an app running on 50 instances across 3 AZs on AWS?**
   Keep app instances stateless and move sessions to ElastiCache for Redis (cluster mode with replicas across AZs) or DynamoDB with a TTL attribute. Set sensible idle and absolute timeouts, and keep session payloads small. Avoid ALB sticky sessions except as a temporary crutch, since they cause uneven load and lose sessions when an instance is replaced.

3. **Explain the cookie flags you'd set and the attack each one blocks.**
   `HttpOnly` blocks JavaScript from reading the cookie, so XSS can't simply steal it. `Secure` stops it leaking over plain HTTP. `SameSite=Lax` (or `Strict`) stops most cross-site requests from carrying it, which blocks CSRF for state-changing requests. The `__Host-` prefix prevents a compromised subdomain from setting or overriding the cookie.

4. **What is session fixation and how do you prevent it?**
   The attacker gets a victim to use a session id the attacker already knows (via a URL or a planted cookie), waits for the victim to log in, then uses the same id. Prevent it by always issuing a fresh session id on login and privilege change, never accepting ids from URLs, and ignoring ids the server didn't create.

5. **A user changes their password. What should happen to their sessions?**
   Invalidate all other sessions for that user (keep or reissue the current one). That requires indexing sessions by user id (a Redis set of session ids per user) or storing a per-user "sessions valid after" timestamp that every lookup checks. Do the same for "log out everywhere" and when an admin disables an account.

## Try it

```bash
cd chapters/08-sessions
python3 session_server.py               # self-test: runs the whole flow and exits

# Interactive: run a server on 127.0.0.1:8081 in one terminal (Ctrl+C to stop)
python3 session_server.py --serve
# ...and use curl with a cookie jar in another
curl -s -c jar.txt -H 'Content-Type: application/json' \
     -d '{"username":"alice","password":"CHANGE_ME"}' http://127.0.0.1:8081/login
curl -s -b jar.txt http://127.0.0.1:8081/me
curl -s -b jar.txt -c jar.txt -X POST http://127.0.0.1:8081/logout
curl -s -b jar.txt http://127.0.0.1:8081/me     # -> 401
rm jar.txt
```

## Further reading

- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- RFC 6265, HTTP State Management Mechanism (cookies): https://www.rfc-editor.org/rfc/rfc6265
- MDN, Using HTTP cookies: https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies
