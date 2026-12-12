# FoodAI security review checklist

Derived from the OWASP, GitHub and Supabase notes in this folder, `docs/04-agent-console.md` §4.5 and `docs/07-authentication-and-roles.md` (D7–D11). Use it on every function, config, migration or console change. Updated 2026-12-12. The console password gate, the session cookie and the login lockout are gone (D7).

## Every protected function (`netlify/functions/**`)
- [ ] Console routes (`/api/agents*`, `/api/jobs*`, `/api/proposals*`) return `404` outside the production deploy context, **before** any other check.
- [ ] Bearer token required. Missing, malformed, invalid, expired or anonymous → `401` with a generic body.
- [ ] Verification: `auth.getUser(token)` on state-changing console calls. `auth.getClaims(token)` only on `/api/meals/*`, plus the console GETs if proposed P1 is accepted. **Never** `getSession()` on the server.
- [ ] Role read from `public.profiles` **with the user's own token** on **every** request. No row or wrong role → `403`. Supabase error → `503`, never `200`. No role cache across requests.
- [ ] No authorization from `user_metadata`, `app_metadata`, JWT custom claims, or request headers, bodies or query naming a role. The JWT `role` claim is the Postgres role, not ours.
- [ ] Supabase client is created per request, with the publishable key, `persistSession: false`, `autoRefreshToken: false`.
- [ ] Approve re-checks the role with the **approver's** token. Nothing is trusted from when the job was created.
- [ ] State-changing console methods pass the Origin guard (Sec-Fetch-Site, Origin, `X-Requested-With`).
- [ ] Inputs validated with explicit size limits.
- [ ] Errors are generic codes. No upstream bodies, stack traces, env values, tokens or emails (log the user id).
- [ ] Counted by the per-user and daily Blobs limits. `agent-chat` has the Netlify `rateLimit` rule.

## Database (`supabase/migrations/**`, Iris owns, Argus reviews)
- [ ] `node knowledge/security-expert/examples/01-role-escalation-checklist.mjs <migrations…>` reports nothing blocking.
- [ ] `profiles`: RLS on. `revoke all` from `anon`, `authenticated`, `service_role`. Only `grant select` to `authenticated`.
- [ ] Exactly one policy: `for select to authenticated using ((select auth.uid()) = id)`. No insert/update/delete/all policies, no `using (true)`, no `auth.uid() is null` branch.
- [ ] Signup trigger inserts the literal `'user'` and never reads `raw_user_meta_data`/`raw_app_meta_data`. It is `security definer set search_path = ''`, with execute revoked from client roles.
- [ ] Guard trigger: `before insert or update`, **`security invoker`**. It blocks `anon`/`authenticated`/`service_role` role changes and `id` changes, and stamps `role_updated_at`.
- [ ] No role promotion in any migration (D10 is Dashboard-only). No `bypassrls`. No `security definer` function in an exposed schema with execute left to client roles.
- [ ] No `security definer` function other than `handle_new_user` writes `profiles` (the guard sees the owner as `current_user` inside one and fails open, docs/07 §7.6.3 W3; checker rule `DEFINER_WRITES_PROFILES`).
- [ ] The source of truth is `supabase/migrations/20261210120000_profiles_roles.sql`. `MIGRATION=<that file> bash knowledge/supabase-auth-engineer/examples/01-check-rls.sh` passes, and docs/07 §7.6 still matches it (checker self-test).
- [ ] pgTAP tests cover the attack table in docs/07 §7.6.3 and pass under `supabase start`.

## Supabase project and accounts (lead, docs/07 §7.9)
- [ ] Site URL = production. Redirect URLs exact (`/auth/callback`, `/auth/reset`), plus `localhost:8888/**` for dev only. **No `netlify.app` wildcard.**
- [ ] Confirm email on. Secure email change on. Anonymous sign-ins off. OTP/link expiry ≤ 3600 s.
- [ ] Asymmetric JWT signing keys in use. Legacy JWT secret revoked.
- [ ] Settings → API Keys: **no secret keys**, legacy `anon`/`service_role` disabled.
- [ ] Exposed schemas: `public` only (plus `graphql_public` if used). `profiles` not in the Realtime publication. GitHub auto-deploy of migrations off.
- [ ] Google: Web client. Redirect URI = `https://<ref>.supabase.co/auth/v1/callback`. Client secret only in the Supabase Dashboard. Scopes `openid email profile`.
- [ ] MFA on the lead's Supabase, GitHub, Google and email accounts. App-level `aal2` for super_admin is a follow-up ⚠️.
- [ ] Monthly: super_admin list matches the ops log. API Keys page clean. Security Advisor clean.

## Agent changes
- [ ] Allow/deny list enforced in `propose_change` and again in approve. Every deny regex has the `i` flag (S4). The deny list includes the D7 additions: `supabase/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**`.
- [ ] Re-review 2026-12-12 additions are present: `**/_headers`, `**/_redirects` (F4 closed), `public/manifest.webmanifest`, `public/js/matching.js`, `public/js/ui.js`, `public/js/app-shell.js`, `public/css/**` (B1: loaded by auth and console pages), `tests/helpers/**`, `vitest.config.*` (S2), and `public/*.{js,mjs,cjs}` at the root (a root script can become a service worker for scope `/`).
- [ ] B1 check: grep `<script`, `<link`, `import`, `@import` in `public/auth/**`, `public/console/**`, `public/js/auth/**`, `public/js/console/**` and follow every import. Each loaded file must be deny-listed (icons shown via `<img>`/`<link rel=icon>` excepted).
- [ ] Risk flags next to the diff cover storage, Cache Storage, console APIs, navigation, script tags, dynamic code, external URLs, HTML sinks, service worker, bidi and zero-width characters (S3).
- [ ] ⚠️ Open: same-origin JS can reach the admin session and Cache Storage (F5). `/sw.js` serves the console's scripts cache-first.
- [ ] Diff computed server-side from the base commit.
- [ ] Stale proposals refused. Ref update uses `force: false`.
- [ ] Role SQL is never copied from agent output (docs/07 E16).

## Browser
- [ ] supabase-js vendored and pinned in `public/vendor/`, `flowType: 'pkce'`. No CDN at runtime.
- [ ] CSP: `default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; img-src 'self' https://www.themealdb.com data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. Set by Netlify headers for static files and by the function itself for function responses, because Netlify custom headers don't apply to functions.
- [ ] No `innerHTML` with API, model or user text. Use `textContent`.
- [ ] The Agents page hides for non-admins (UX only). The functions are the gate.
- [ ] Sign out button uses `signOut({ scope: 'local' })`. `'global'` is for incident response.

## Secrets
- [ ] Names only in code and docs. `node knowledge/security-expert/examples/03-secret-leak-scan.mjs <dirs>` is clean (no `sb_secret_` keys, `service_role` JWTs, tokens or forbidden env names in code). Netlify secret scanning on.
- [ ] Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as Supabase env names. `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` removed.
