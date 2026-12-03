# FoodAI security review checklist

Derived from the OWASP and GitHub notes in this folder and `docs/04-agent-console.md` §4.5. Use it on every function, config or console change.

## Every console endpoint (`/api/agents*`, `/api/jobs*`, `/api/proposals*`)
- [ ] Calls `requireSession()` first; 401 otherwise (no client-side-only checks).
- [ ] State-changing methods pass the CSRF guard (Sec-Fetch-Site, Origin, `X-Requested-With`).
- [ ] Inputs validated with explicit size limits.
- [ ] Errors are generic codes; no upstream bodies, stack traces or env values.
- [ ] Counted by the per-session and daily Blobs limits.

## Login
- [ ] scrypt N=2^17,r=8,p=1 + `timingSafeEqual`.
- [ ] Netlify `rateLimit` 5/min/IP + Blobs lockout after 10 failures.
- [ ] Fresh `sid` per login, `__Host-` cookie, `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`.

## Agent changes
- [ ] Allow/deny list enforced in `propose_change` and again in approve.
- [ ] Diff computed server-side from the base commit.
- [ ] Stale proposals refused; ref update uses `force: false`.

## Browser
- [ ] CSP: `default-src 'self'; connect-src 'self'; img-src 'self' https://www.themealdb.com; frame-ancestors 'none'` (set by Netlify headers for static files, by the function itself for function responses — Netlify custom headers don't apply to functions).
- [ ] No `innerHTML` with API or model text; use `textContent`.

## Secrets
- [ ] Names only in code/docs; leak-scan test passes; Netlify secret scanning on.
