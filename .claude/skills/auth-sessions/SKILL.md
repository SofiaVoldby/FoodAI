---
name: auth-sessions
description: "Agent Console password gate and session handling: scrypt check, HMAC-signed __Host- cookie, requireSession on every console function, CSRF and brute-force protection. Use when touching login, logout or any console endpoint's authorization."
---
# Authentication & sessions

- Login `POST /api/auth/login {password}`: `scrypt(password, salt)` vs `CONSOLE_PASSWORD_HASH`, compared with `crypto.timingSafeEqual`. Give a generic error on failure.
- Cookie via `context.cookies.set`: `__Host-fc_session=<b64(payload)>.<HMAC-SHA256(SESSION_SECRET)>` with `HttpOnly; Secure; SameSite=Strict; Path=/`, no `Domain`, `Max-Age=28800`. Payload `{sid, iat, exp}`.
- `requireSession(req, context)` is the **first line of every console function**: verify the HMAC (timing-safe), check `exp`, else return `401` with no data.
- CSRF on every POST: `Origin` must equal the site URL, and the `X-Requested-With: fetch` header must be present. Otherwise `403`.
- Brute force: Netlify `rateLimit` 5/min/IP on login (one of the 2 Free-plan rules) + Blobs lockout (10 failures → 15 min, keyed by hashed IP).
- Logout clears the cookie. Rotating `SESSION_SECRET` + redeploying revokes all sessions.
- Console functions return `404` outside the production deploy context.
- Hiding `console.html` is not authorization. Only the server checks count.
