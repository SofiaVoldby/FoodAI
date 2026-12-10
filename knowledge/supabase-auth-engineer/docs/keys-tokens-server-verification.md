# Keys, tokens and server-side verification (D9)

**Sources**
- API keys: https://supabase.com/docs/guides/getting-started/api-keys
- User sessions: https://supabase.com/docs/guides/auth/sessions
- JWTs: https://supabase.com/docs/guides/auth/jwts
- JWT signing keys: https://supabase.com/docs/guides/auth/signing-keys
- supabase-js `getUser`, `getClaims`, `getSession`: https://supabase.com/docs/reference/javascript/auth-getuser , https://supabase.com/docs/reference/javascript/auth-getclaims , https://supabase.com/docs/reference/javascript/auth-getsession
- User management (metadata, deleting users): https://supabase.com/docs/guides/auth/managing-user-data
- Auth rate limits: https://supabase.com/docs/guides/auth/rate-limits

Read 2026-12-10. *Italics* = verbatim; the rest is paraphrase or a **FoodAI rule**. ⚠️ = not verified. "Observed" = seen in `examples/02-require-role.mjs` with `@supabase/supabase-js` 2.120.0 (auth-js source read for `getClaims`).

## Keys: FoodAI uses the publishable key only
| Key | Format | Supabase says | FoodAI |
|---|---|---|---|
| Publishable | `sb_publishable_…` | *"Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code."* | `SUPABASE_PUBLISHABLE_KEY` in Netlify env (all contexts), served to the browser by `GET /api/config`. |
| Secret | `sb_secret_…` | *"It bypasses Row Level Security, so it must never leave your control"*; *"Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute."* | **Never created for, stored in or used by FoodAI.** Not in Netlify, the repo, CI or tests. |
| Legacy `anon` / `service_role` (JWTs) | `eyJ…` | *"Supabase is deprecating the `anon` and `service_role` keys in early 2027."* | Not used. |
- Also from the API-keys page: *"A secret key doesn't work in a browser. Supabase matches on the `User-Agent` header and returns HTTP 401 Unauthorized."* — a mitigation, not a control: *"an attacker can still use the key from other tools."*
- **Why no secret key at all (FoodAI rule):** a secret key is the one thing that could change `profiles.role` or `app_metadata` from code. Without it, no function, agent or leaked env var can promote anyone (D10). Everything FoodAI needs from Supabase (verify a token, read the caller's own role) works with the publishable key + the user's token under RLS.
- Guard in code: `assertSafeConfig(env)` in `examples/02` refuses to run if any env var name matches `SERVICE_ROLE|SUPABASE_SECRET|SB_SECRET`, any value starts with `sb_secret_`, or `SUPABASE_PUBLISHABLE_KEY` isn't `sb_publishable_…`. Error messages name the variable, never the value. QA adds the same patterns to the secret-leak scan.

## Access tokens
- *"A session is represented by the Supabase Auth access token in the form of a JWT, and a refresh token which is a unique string."* Access tokens are *"usually between 5 minutes and 1 hour"*; *"Most applications should use the default expiration time of 1 hour."* (sessions)
- Claims used by FoodAI: `sub` (*"the unique ID of the user represented by the token"*) and `exp` (jwts). The token's `role` claim is the **Postgres** role (`authenticated`), not FoodAI's app role.
- Tokens are bearer credentials until `exp`: *"There is no way to revoke a user's access token jwt until it expires."* (signOut reference). Deleting a user *"does not automatically sign out a user"* and the JWT *"will remain "valid" until it has expired"* (managing-user-data). FoodAI keeps the 1 h default ⚠️ (lead may shorten; below 5 min is discouraged by the sessions guide).
- Browser → function: `Authorization: Bearer <access_token>` on every protected call. Get the token from the current session (`supabase.auth.getSession()` in the browser is fine for *sending*; the server never trusts what the browser says about the user).

## Verifying on the server: getUser vs getClaims
| | `auth.getUser(token)` | `auth.getClaims(token)` |
|---|---|---|
| What it does | *"performs a network request to the Supabase Auth server, so the returned value is authentic and can be used to base authorization rules on."* | Verifies the JWT *"against the server's JSON Web Key Set endpoint `/.well-known/jwks.json` which is often cached"* |
| With asymmetric signing keys | still one Auth call per request | *"the verification is done locally usually without a network request using the WebCrypto API"* |
| With the legacy symmetric secret | same | *"it always sends a request similar to `getUser()` to validate the JWT at the server"* |
| Observed request | `GET /auth/v1/user` with `Authorization: Bearer <token>` and `apikey: <publishable>` | `GET /auth/v1/.well-known/jwks.json` (once), then no `/user` call; signature + `exp` checked locally |
| FoodAI use | console routes `/api/agents*`, `/api/jobs*`, `/api/proposals*` | `/api/meals/*` only, and only once asymmetric keys are on |
- Signing keys page: asymmetric keys mean *"JWT validation is fast and does not involve Auth server"*; the legacy secret is *"**No longer recommended.**"* ES256 (P-256) is the recommended algorithm (*"We recommend using the P-256 elliptic curve instead."* of RSA). **Lead action:** enable an asymmetric signing key in the Dashboard.
- Observed in auth-js 2.120.0 source: `getClaims` checks signature (by `kid` from JWKS) and `exp`; it does **not** check `iss`/`aud`; an `HS*` or `kid`-less token falls back to `getUser`. A valid token for a signed-out session still passes `getClaims` until `exp` (local check can't know). ⚠️ Whether `getUser` rejects tokens of a signed-out session (session row gone) was not verified; the managing-user-data page suggests checking `session_id` against `auth.sessions` for sensitive operations, which FoodAI can't do without a secret key — accepted risk, bounded by the 1 h expiry.
- **Never** for authorization: `getSession()` — *"`getSession` is insecure on the server."* and *"the user object returned by this function **must not be trusted**"* (reference). Never `user_metadata`: *"Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access."* (managing-user-data). Never a role/user id from the request body, query or a custom header.
- ⚠️ Rate limit: the rate-limits page lists `/auth/v1/user` in the per-IP *"Sign-ups and sign-ins"* bucket (*"30 requests per 5 minutes, with bursts up to 30 requests"*) without naming methods. If `GET` counts, `getUser` from Netlify's shared egress IPs could get 429s under load. Mitigation path: switch the console to `getClaims` too (asymmetric keys) and keep the per-request role read. Map Auth 5xx/network failures to **503**, not 401 (example 02), so users aren't bounced to sign-in by an outage.

## requireUser / requireRole (design for `netlify/functions/_lib/auth.ts`)
```
requireUser(req, env, opts?)  -> { ok: true, userId, role } | { ok: false, response }
requireRole(req, role, env, opts?) = requireUser, then role must equal `role`
```
1. `assertSafeConfig(env)` (no secret keys; publishable key really is one).
2. Header must match `Bearer <header>.<payload>.<signature>` (base64url parts) and be ≤ 8 KB → else **401** `{"error":"unauthorized"}` + `WWW-Authenticate: Bearer`.
3. Per-request client (no shared state): `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })`.
4. Verify: `getUser(token)` (or `getClaims(token)` for meals) → error / no id → **401**; Auth 5xx / network → **503** `{"error":"unavailable"}`.
5. Role: `from('profiles').select('role').eq('id', userId).maybeSingle()` with the user's token. Observed request: `GET /rest/v1/profiles?select=role&id=eq.<id>`. RLS returns only the caller's row. No row / unknown role → **403** `{"error":"forbidden"}`. PostgREST error → **503**.
6. Nothing cached between requests: a demotion in the SQL editor applies to the very next request (proved in example 02 by counting profile reads).
- All denials: `Cache-Control: no-store`; body never contains the token, the key, or the reason. Log the reason server-side without the token.
- Call it as the first line of each protected handler and return `response` unchanged. The Origin check on state-changing console requests stays (security-expert's guard) as defence in depth.
- Access matrix (D9/D11): `/api/config` public · `/api/meals/*` `requireUser` (any role) · `/api/agents*`, `/api/jobs*`, `/api/proposals*` `requireRole('super_admin')`. Background job runner is invoked with `JOB_INVOKE_SECRET`, not a user token.

## Tests that must exist (owner: Iris + Quinn)
No header 401 · not-Bearer 401 · malformed 401 · oversized 401 · tampered signature 401 · expired 401 · forged `sub` 401 · `user` on admin route 403 even with `user_metadata.role = 'super_admin'` · `super_admin` 200 · no profile row 403 · demote between two calls → second 403 · Auth outage 503 · secret-key env present → refuses to start · responses never echo the token. All in `examples/02-require-role.mjs`.
