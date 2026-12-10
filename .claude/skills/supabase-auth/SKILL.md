---
name: supabase-auth
description: "Supabase Auth in FoodAI (D7-D9): supabase-js v2 client with PKCE, email+password and Google sign-in calls, redirect URL rules, server-side token verification (getUser vs getClaims), publishable-key-only rule and the access matrix. Use when building or reviewing login, signup, password reset, Google sign-in, token checks or Supabase project settings."
---
# Supabase Auth (FoodAI)

Decisions: D7 (identity = Supabase Auth), D8 (roles only in `public.profiles`), D9 (every protected function checks token and role). Roles and RLS: `row-level-security` skill. Function-side checks: `auth-sessions` skill.
Facts below are from the official docs linked per line. "FoodAI rule" = our design, not a Supabase statement. ⚠️ = not verified.

## Keys: publishable only
- Publishable key (`sb_publishable_…`): "Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code." Secret key: "It bypasses Row Level Security, so it must never leave your control" — https://supabase.com/docs/guides/getting-started/api-keys
- "Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute." Same page.
- Legacy `anon`/`service_role` keys are being deprecated "in early 2027". Same page.
- FoodAI rule: only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` exist, in Netlify env. **No secret or `service_role` key is created, stored or used anywhere**, including tests. The browser gets both values from `GET /api/config`.

## Client setup (browser)
```js
const supabase = createClient(supabaseUrl, publishableKey, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
})
```
- `flowType: 'pkce'` and `detectSessionInUrl: true` as in https://supabase.com/docs/guides/auth/sessions/pkce-flow . The auth code is valid 5 minutes and can be exchanged once, and only in the browser that started the flow (same page).
- `exchangeCodeForSession(code)` is for PKCE; with `detectSessionInUrl` the client does it for you — https://supabase.com/docs/reference/javascript/auth-exchangecodeforsession
- The client auto-refreshes the session (`autoRefreshToken` defaults to `true`). Access tokens are "usually between 5 minutes and 1 hour"; default 1 h — https://supabase.com/docs/guides/auth/sessions
- supabase-js is a pinned, vendored ES module in `public/vendor/` (FoodAI rule, no CDN at runtime).

## Calls (https://supabase.com/docs/reference/javascript)
| Flow | Call | Notes |
|---|---|---|
| Sign up | `auth.signUp({ email, password, options: { emailRedirectTo } })` | With **Confirm email** on, `user` is returned and `session` is null. For an existing confirmed user an obfuscated user or `User already registered` is returned: show one neutral message. |
| Sign in | `auth.signInWithPassword({ email, password })` | The error does not distinguish "no account", "wrong password" and "social-only account": show one generic message. |
| Sign in with Google | `auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })` | Redirects the browser to Google, then back to `redirectTo`. |
| Sign out | `auth.signOut({ scope: 'local' })` | The default scope is `'global'` (all devices); the Sign out button uses `'local'`. Clears local storage and fires `SIGNED_OUT`. "There is no way to revoke a user's access token jwt until it expires." |
| Forgot password | `auth.resetPasswordForEmail(email, { redirectTo })` | Only sends the link. A `PASSWORD_RECOVERY` event fires on return (`onAuthStateChange`). |
| Set new password | `auth.updateUser({ password })` | User must be signed in (the recovery link signs them in). |
- Password sign-up and sign-in guide: https://supabase.com/docs/guides/auth/passwords (⚠️ password strength settings not checked here; set them in the Dashboard).
- Never put a role in `signUp` `options.data`; the signup trigger ignores metadata (D8).

## Redirect URL rules (https://supabase.com/docs/guides/auth/redirect-urls)
- `redirectTo` "should match the Redirect URLs list". Site URL is the default when none is given. Change it from `http://localhost:3000` to the production URL.
- Wildcards: `*` does not cross `.` or `/`; `**` matches any characters. Docs: "we recommend setting the exact redirect URL path for your site URL in production."
- FoodAI settings: Site URL = production URL. Redirect URLs = exact `https://<prod-site>/auth/callback` and `https://<prod-site>/auth/reset`, plus `http://localhost:8888/**` for `netlify dev`. **No `*.netlify.app` wildcard**: the docs' Netlify preview example `https://**--my_org.netlify.app/**` would let a Deploy Preview receive tokens (FoodAI rule).
- Failed auth still redirects to the redirect URL, with error details in the URL fragment (`error_code`, `error_description`). Parse them and show a generic message.

## Google sign-in (https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
1. Google Cloud: create an OAuth client ID of type **Web application**. Authorized JavaScript origins = the app URL.
2. Authorized redirect URI = the project callback `https://<project-ref>.supabase.co/auth/v1/callback` (shown on the Dashboard Google provider page). Local: `http://127.0.0.1:54321/auth/v1/callback`.
3. Enter Client ID and **Client Secret only in the Supabase Dashboard** (Auth → Providers → Google). FoodAI rule: never in Netlify env, the repo or chat.
4. Button wording and logo follow Google's rules: https://developers.google.com/identity/branding-guidelines

## Server-side verification (Netlify Functions)
- `auth.getUser(token)`: "performs a network request to the Supabase Auth server, so the returned value is authentic and can be used to base authorization rules on." Use for the console. https://supabase.com/docs/reference/javascript/auth-getuser
- `auth.getClaims(token)`: verifies the JWT against the project JWKS. With asymmetric signing keys the check is local, "usually without a network request". With a symmetric secret it "always sends a request similar to `getUser()`". https://supabase.com/docs/reference/javascript/auth-getclaims
- FoodAI rule: `/api/meals/*` may use `getClaims`; state-changing console calls use `getUser`. ⚠️ Console GETs: see proposal P1 in docs/decisions.md (not accepted yet). Enable asymmetric JWT signing keys (https://supabase.com/docs/guides/auth/signing-keys).
- "`getSession` is insecure on the server" (reference: getUser). Never use it for authorization.
- Docs: deleting a user "does not automatically sign out a user"; the JWT "will remain valid until it has expired" (paraphrase, https://supabase.com/docs/guides/auth/managing-user-data). FoodAI rule: a role change has the same lag if cached, so the role is re-read from `public.profiles` on **every** request.
- Server client: `createClient(url, publishableKey, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false, autoRefreshToken: false } })`.

## Access matrix (FoodAI rule, D9/D11)
| Route | Who |
|---|---|
| `GET /api/config` | public (returns `supabaseUrl`, `supabasePublishableKey` from env) |
| `/api/meals/*` | any signed-in user (`user` or `super_admin`), one `requireUser` call so D11 can be relaxed in one place |
| `/api/agents*`, `/api/jobs*`, `/api/proposals*` | `super_admin` only (`requireRole`) |
Hiding the Agents page for non-admins is UX only; the functions are the gate.

## Project settings checklist (lead sets these in the Dashboard)
- Confirm email on; asymmetric JWT signing keys on; Site URL and Redirect URLs as above; MFA on the lead's Supabase and GitHub accounts (FoodAI rule, D10).
- Auth limits (per IP: sign-ups and sign-ins 30 per 5 min, token 150 per 5 min; password reset 1 per 60 s per user): https://supabase.com/docs/guides/auth/rate-limits . The built-in email sender allows only "2 emails per hour"; production needs custom SMTP: https://supabase.com/docs/guides/deployment/going-into-prod
- Browser storage: supabase-js keeps the session in `localStorage`, so an XSS bug can steal tokens. Keep CSP strict (`connect-src 'self' https://<project-ref>.supabase.co`) and never `innerHTML` data.
- ⚠️ Whether the lead wants CAPTCHA on sign-up/reset (supported by Supabase, see going-into-prod) is undecided.
