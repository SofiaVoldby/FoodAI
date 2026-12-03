# OWASP: sessions, CSRF and password storage

**Sources**
- Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- Cross-Site Request Forgery Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- MDN `Set-Cookie` (cookie prefixes): https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie

Read 2026-12-03. Lines in quotes are verbatim; the rest is paraphrase.

## Session management

- **Entropy:** session identifiers need *"at least 64 bits of entropy"*; generate with a CSPRNG (`crypto.randomBytes`). FoodAI uses 128-bit `sid`.
- **Cookie attributes:** `Secure`, `HttpOnly`, `SameSite` (Strict for the console), no `Domain` attribute, `Path=/`. The `__Host-` prefix (MDN) forces Secure, no Domain, and Path=/ — so a sibling subdomain can't set or override it.
- **Timeouts (paraphrase):** OWASP gives idle timeouts of 2–5 minutes for high-value apps and 15–30 minutes for low-risk apps, and an absolute timeout of 4–8 hours for full-day use. FoodAI: 8 h absolute (`exp` in the signed payload). ⚠️ No idle timeout yet — acceptable for a small team console; revisit if the risk changes.
- **Renewal:** issue a new session ID after any privilege change (login). FoodAI mints a fresh `sid` on every login.
- **Logout/invalidation (paraphrase):** clear the cookie (empty value, past expiry) **and** invalidate server-side. With stateless signed cookies the only server-side kill switch is rotating `SESSION_SECRET` (logs everyone out). ⚠️ Consider a Blobs deny-list of `sid`s if per-session revoke is needed.
- **Storage (paraphrase):** don't keep session tokens in `localStorage`/`sessionStorage` (readable by any XSS); use HttpOnly cookies.

## CSRF

- Primary defences: synchronizer token or signed double-submit cookie. For APIs called with `fetch`, OWASP also accepts **custom request headers** (a cross-site form can't set them without a CORS preflight).
- **Fetch Metadata:** the `Sec-Fetch-Site` header tells the server whether the request is `same-origin`, `same-site`, `cross-site` or `none`. Reject `cross-site` on state-changing endpoints.
- **Origin/Referer verification:** compare the `Origin` header with the site's own origin.
- `SameSite` cookies are defence in depth, not the only control.
- *"IMPORTANT: Remember that Cross-Site Scripting (XSS) can defeat all CSRF mitigation techniques!"* — so CSP and output encoding matter as much as CSRF checks.

FoodAI rule for every console `POST`: `Sec-Fetch-Site` must be `same-origin` when present; `Origin` must equal the site origin; header `X-Requested-With: fetch` must be present; session cookie is `SameSite=Strict`.

## Password storage (OWASP's recommended parameters)

| Algorithm | Minimum parameters |
|---|---|
| Argon2id (preferred) | m = 19 MiB (19456 KiB), t = 2, p = 1 |
| scrypt | N = 2^17, r = 8, p = 1 |
| bcrypt (legacy) | work factor ≥ 10; 72-byte input limit |
| PBKDF2 (FIPS) | 600,000 iterations, HMAC-SHA-256 |

- Unique random salt per password (paraphrase); an optional pepper is a secret kept outside the database.
- Node has `crypto.scrypt` built in, so FoodAI uses scrypt N=2^17, r=8, p=1 (needs `maxmem` ≥ 128·N·r ≈ 128 MiB — set `maxmem: 256 * 1024 * 1024`).
- Compare hashes with `crypto.timingSafeEqual`.
- `CONSOLE_PASSWORD_HASH` stores `scrypt$N$r$p$saltB64$hashB64`; the plain password never reaches the repo or logs.
