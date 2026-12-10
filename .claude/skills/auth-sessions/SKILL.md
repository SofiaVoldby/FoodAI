---
name: auth-sessions
description: "How FoodAI Netlify Functions authenticate and authorize (D7-D9): Supabase bearer access tokens, requireUser/requireRole in _lib/auth.ts, 401 vs 403, role re-read from public.profiles on every request, Origin check as defence in depth, XSS/localStorage risk. Use when touching any protected endpoint, _lib/auth.ts or the console's authorization."
---
# Authentication & sessions (function side)

Identity is Supabase Auth (D7); roles live only in `public.profiles` (D8); every protected function checks token and role on every request (D9). There is no password gate, no session cookie, no `SESSION_SECRET` and no `CONSOLE_PASSWORD_HASH` any more (removed by D7). Client calls, keys and settings: `supabase-auth` skill. Table, policy and triggers: `row-level-security` skill.

## `netlify/functions/_lib/auth.ts` (FoodAI design)
- `requireUser(req)` → `{ userId, role }` or a `Response`. `requireRole(req, 'super_admin')` calls `requireUser`, then checks the role. Call it as the **first line** of every protected function; return the `Response` unchanged if one comes back.
- Steps, in order:
  1. Read `Authorization: Bearer <access_token>`. Missing or malformed → **401**, no body detail. Cap token length (a JWT is a few KB).
  2. Verify the token. `auth.getUser(token)` asks the Auth server and is authoritative: use it for the state-changing console calls (chat, create job, approve, reject). `auth.getClaims(token)` is allowed for `/api/meals/*` only with asymmetric signing keys, where verification is local. ⚠️ Proposal P1 in docs/decisions.md (not yet accepted) would also allow `getClaims` on console GETs, because `getUser` may hit Supabase's per-IP Auth limit (https://supabase.com/docs/guides/auth/rate-limits) (https://supabase.com/docs/reference/javascript/auth-getclaims). Invalid, expired or tampered → **401**.
  3. Read the role: `select role from profiles where id = <user id>` through PostgREST with the **user's own token**, so RLS lets them see only their row. No row, or the wrong role → **403**.
  4. Never cache the role or the verified user across requests (a token stays valid until `exp`, https://supabase.com/docs/guides/auth/managing-user-data).
- Server client: `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false, autoRefreshToken: false } })`.
- Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are read. Never add a secret or `service_role` key: it "bypasses Row Level Security, so it must never leave your control" (https://supabase.com/docs/guides/getting-started/api-keys). No code path may write `profiles.role`.
- Never trust a role, flag or user id sent by the browser, in `user_metadata`, or in the request body. Take identity only from the verified token.

## 401 vs 403
| Status | Meaning | Client reaction |
|---|---|---|
| 401 | No valid token (missing, malformed, expired, bad signature) | Call `auth.refreshSession()` once and retry, else show sign-in |
| 403 | Valid user, wrong role or no profile row | Show "no access". Do not retry |
Both responses carry a generic body (`{ error: "unauthorized" }` / `{ error: "forbidden" }`) and `Cache-Control: no-store`. Details go to server logs only, never a token or key.

## Access matrix (D9, D11)
`/api/config` public · `/api/meals/*` any signed-in user (`requireUser`) · `/api/agents*`, `/api/jobs*`, `/api/proposals*` `super_admin` only (`requireRole`). Hiding the Agents page is UX only; the functions are the gate. Background functions get IDs only and re-check ownership from the stored job (the job records the `userId` that created it); `jobs-run` is invoked with `JOB_INVOKE_SECRET`, not a user token.

## Other rules that stay
- Console functions return `404` outside the production deploy context.
- Origin check on state-changing console requests: `Origin` must equal the site URL, else 403. Bearer tokens are not sent automatically by the browser, so classic CSRF mostly disappears; keep the check as defence in depth (FoodAI rule).
- XSS is now the main token-theft risk: supabase-js stores the session in `localStorage`, readable by any script on the page. Strict CSP, no `innerHTML` with data, vendored supabase-js, and agents may not edit auth or vendor paths (application-security skill).
- Rate limits: Netlify rules `meals` 60/60 s and `agent-chat` 10/60 s per IP; Supabase Auth limits its own sign-up/sign-in/reset endpoints (https://supabase.com/docs/guides/auth/rate-limits). Per-user Blobs counters use the verified `userId`.
- Sign-out only clears the browser: "There is no way to revoke a user's access token jwt until it expires" (https://supabase.com/docs/reference/javascript/auth-signout). Keep the access-token lifetime at the 1 h default or shorter.
- Tests: mock the Supabase client. Cases: no header 401, garbage token 401, expired 401, `user` on an admin route 403, `super_admin` 200, user without a profile row 403, role changed in the mock between two requests is honoured immediately.
