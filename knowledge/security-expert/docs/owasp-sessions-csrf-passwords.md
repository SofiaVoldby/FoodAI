# OWASP: sessions, CSRF and password storage

**Sources**
- Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- Cross-Site Request Forgery Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- MDN `Set-Cookie` (cookie prefixes): https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie
- Supabase user sessions: https://supabase.com/docs/guides/auth/sessions (for the 2026-12-10 note below)

Read 2026-12-03. The note at the end was added 2026-12-10. Lines in quotes are verbatim; the rest is paraphrase.

> **Status (D7, 2026-12-10):** FoodAI no longer has its own password gate or session cookie. Supabase Auth issues bearer tokens, and supabase-js keeps them in `localStorage`. The OWASP facts below are kept as reference. See [What still applies with Supabase bearer tokens](#what-still-applies-with-supabase-bearer-tokens) for how they map now. Security reference: `docs/07-authentication-and-roles.md`.

## Session management

- **Entropy:** session identifiers need *"at least 64 bits of entropy"*; generate with a CSPRNG.
- **Cookie attributes:** `Secure`, `HttpOnly`, `SameSite`, no `Domain` attribute, `Path=/`. The `__Host-` prefix (MDN) forces Secure, no Domain, and Path=/, so a sibling subdomain can't set or override it.
- **Timeouts (paraphrase):** OWASP gives idle timeouts of 2–5 minutes for high-value apps and 15–30 minutes for low-risk apps, and an absolute timeout of 4–8 hours for full-day use.
- **Renewal:** issue a new session ID after any privilege change (login).
- **Logout/invalidation (paraphrase):** clear the client-side token **and** invalidate it server-side.
- **Storage (paraphrase):** don't keep session tokens in `localStorage`/`sessionStorage` (readable by any XSS); use HttpOnly cookies.

## CSRF

- Primary defences: synchronizer token or signed double-submit cookie. For APIs called with `fetch`, OWASP also accepts **custom request headers** (a cross-site form can't set them without a CORS preflight).
- **Fetch Metadata:** the `Sec-Fetch-Site` header tells the server whether the request is `same-origin`, `same-site`, `cross-site` or `none`. Reject `cross-site` on state-changing endpoints.
- **Origin/Referer verification:** compare the `Origin` header with the site's own origin.
- `SameSite` cookies are defence in depth, not the only control.
- *"IMPORTANT: Remember that Cross-Site Scripting (XSS) can defeat all CSRF mitigation techniques!"* So CSP and output encoding matter as much as CSRF checks.

FoodAI rule for every state-changing console request: `Sec-Fetch-Site` must be `same-origin` when present, `Origin` must equal the site origin, and the header `X-Requested-With: fetch` must be present (`examples/02-csrf-origin-guard.mjs`).

## Password storage (OWASP's recommended parameters)

| Algorithm | Minimum parameters |
|---|---|
| Argon2id (preferred) | m = 19 MiB (19456 KiB), t = 2, p = 1 |
| scrypt | N = 2^17, r = 8, p = 1 |
| bcrypt (legacy) | work factor ≥ 10; 72-byte input limit |
| PBKDF2 (FIPS) | 600,000 iterations, HMAC-SHA-256 |

- Unique random salt per password (paraphrase). An optional pepper is a secret kept outside the database.
- Compare hashes in constant time.

## What still applies with Supabase bearer tokens

| OWASP point | Still applies? | FoodAI now |
|---|---|---|
| Entropy, CSPRNG | Supabase's job | Access tokens are signed JWTs. Refresh tokens are opaque strings managed by Supabase Auth. We generate no session IDs |
| Cookie flags, `__Host-` | **No longer used** for auth | The browser sends `Authorization: Bearer <access_token>`. No auth cookie exists |
| **Storage: no tokens in `localStorage`** | **Yes. This is now the main gap** | supabase-js stores the session in `localStorage`. Supabase says HTTP-only cookies are *"not feasible"* for apps with client-side JavaScript (sessions page). Compensate with a strict CSP, no `innerHTML`, vendored libraries and the deny list. Same-origin, agent-writable JS stays a risk (docs/07 F5) |
| Absolute/idle timeouts | Partly | Access token 1 h (default). Refresh tokens *"never expire but can only be used once"*. Time-box and inactivity timeout are *"only available on Pro Plans and up"* (sessions page), so not on Free. **Mitigation:** the role is re-read on every request, so demotion is the kill switch |
| Renewal after privilege change | Different shape | Roles aren't in the token. A role change takes effect on the next request without a new token |
| Logout + server invalidation | Yes | `signOut({ scope: 'local' })` for the button. `'global'` revokes refresh tokens on all devices (incident response). Issued access tokens stay valid until `exp`: *"There is no way to revoke a user's access token jwt until it expires."* (supabase-js reference, signOut) |
| CSRF | Mostly gone for bearer tokens | Browsers don't attach the `Authorization` header automatically, so a cross-site form can't send it. We keep the Origin guard as defence in depth. **XSS defeats it anyway**, as OWASP warns |
| Password storage parameters | Supabase's job | Supabase stores and hashes passwords. FoodAI never sees a hash. ⚠️ Supabase's algorithm and parameters weren't checked. Set password length and strength rules in the Dashboard (docs/07 §7.9.1) |
| Brute force | Yes | Supabase Auth per-IP rate limits (docs/07 §7.9.1). CAPTCHA is a follow-up ⚠️. Our own Blobs lockout is gone with `auth-login` |
