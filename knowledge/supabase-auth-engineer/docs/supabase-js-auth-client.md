# supabase-js v2: the browser auth client (D7)

**Sources**
- supabase-js reference (Initializing, signUp, signInWithPassword, signOut, resetPasswordForEmail, updateUser, onAuthStateChange, exchangeCodeForSession, signInWithOAuth): https://supabase.com/docs/reference/javascript
- Password-based auth: https://supabase.com/docs/guides/auth/passwords
- PKCE flow: https://supabase.com/docs/guides/auth/sessions/pkce-flow
- User sessions: https://supabase.com/docs/guides/auth/sessions
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Auth rate limits: https://supabase.com/docs/guides/auth/rate-limits

Read 2026-12-10. Lines in *italics* are verbatim quotes; everything else is paraphrase or a **FoodAI rule** (our design, not a Supabase statement). ⚠️ = not verified. "Observed" = seen in `examples/03-auth-client-flows.mjs` with `@supabase/supabase-js` 2.120.0 against a logging mock.

## Client set-up (FoodAI rule)

```js
// public/js/auth/ (owned by Iris; screens by frontend-engineer). URL and key come from GET /api/config.
const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
})
```
- One client per page. supabase-js is a pinned, vendored ES module in `public/vendor/` (no CDN at runtime).
- **Why `flowType: 'pkce'`:** the JS default is implicit. Passwords guide: *"The implicit flow is the default in JavaScript and Dart, and the PKCE flow is the default in Swift."* With implicit flow tokens arrive in the URL fragment; with PKCE only a short-lived code does. Observed: with `flowType: 'pkce'` the OAuth URL carries `code_challenge` + `code_challenge_method=s256`; without it, no challenge.
- PKCE guide: *"For security purposes, the code has a validity of 5 minutes and can only be exchanged for an access token once."* and *"the code exchange must be initiated on the same browser and device where the flow was started."*
- `detectSessionInUrl: true` makes the client exchange `?code=` itself when `/auth/callback` or `/auth/reset` loads (PKCE guide, "You may also configure the client library to automatically exchange it…"). ⚠️ The automatic exchange needs a real `window`; the example calls `exchangeCodeForSession` by hand instead.
- Sessions: *"Access tokens are designed to be short lived, usually between 5 minutes and 1 hour while refresh tokens never expire but can only be used once."* The client refreshes for you (`autoRefreshToken` defaults to `true`) (sessions guide).
- Storage: by default the session lives in `localStorage`. Observed key names: `sb-<project-ref>-auth-token` (session) and `sb-<project-ref>-auth-token-code-verifier` (PKCE verifier). **Risk:** any script on our origin can read them, so XSS = token theft. Strict CSP and no `innerHTML` with data are the defence (security-expert owns the CSP).

## The calls

| Flow | Call (FoodAI) | Request supabase-js sends (observed) | Notes |
|---|---|---|---|
| Sign up | `auth.signUp({ email, password, options: { emailRedirectTo: origin + '/auth/callback' } })` | `POST /auth/v1/signup?redirect_to=…` body `{email, password, data: {}, code_challenge, code_challenge_method: "s256", …}` | *"If **Confirm email** is enabled, a `user` is returned but `session` is null."* Never pass `options.data` with anything role-like (D8). |
| Sign in | `auth.signInWithPassword({ email, password })` | `POST /auth/v1/token?grant_type=password` | *"you may get back an error message that will not distinguish between the cases where the account does not exist or that the email/phone and password combination is wrong or that the account can only be accessed via social sign-in."* Show one generic message. |
| Sign out | `auth.signOut({ scope: 'local' })` | `POST /auth/v1/logout?scope=local` with `Authorization: Bearer <access_token>` | See scopes below. Observed: the stored session (and PKCE verifiers) are removed, `getSession()` returns null, `SIGNED_OUT` fires. |
| Forgot password | `auth.resetPasswordForEmail(email, { redirectTo: origin + '/auth/reset' })` | `POST /auth/v1/recover?redirect_to=…` body has a `code_challenge` | Passwords guide: *"To prevent user enumeration, `resetPasswordForEmail()` doesn't reveal whether an account exists for the given email address."* Show the same text either way. |
| Land on reset page | (automatic with `detectSessionInUrl`) / `auth.exchangeCodeForSession(code)` | `POST /auth/v1/token?grant_type=pkce` body `{auth_code, code_verifier}` | Reference: *"A `PASSWORD_RECOVERY` event will be emitted when the password recovery link is clicked."* Observed: the recovery exchange emits `PASSWORD_RECOVERY` (not `SIGNED_IN`). |
| Set new password | `auth.updateUser({ password })` | `PUT /auth/v1/user` with the recovery session's bearer token | *"In order to use the `updateUser()` method, the user needs to be signed in first."* Observed: `USER_UPDATED` fires. |
| Google | `auth.signInWithOAuth({ provider: 'google', options: { redirectTo: origin + '/auth/callback' } })` | none: the browser is sent to `<SUPABASE_URL>/auth/v1/authorize?provider=google&redirect_to=…&code_challenge=…&code_challenge_method=s256` | See `google-sign-in.md`. |

### signOut scopes (reference, verbatim)
- *"**Warning:** the default `scope` is `'global'`. This signs the user out of **every device they are currently signed in on**, not just the current tab/session. If you only want to sign the user out of the current session (the behavior most other auth libraries default to), pass `{ scope: 'local' }` explicitly."*
- *"`local`: The local session is removed first and a `SIGNED_OUT` event is fired, then the client makes a best-effort request to revoke the refresh token on the server."*
- *"There is no way to revoke a user's access token jwt until it expires. It is recommended to set a shorter expiry on the jwt for this reason."*
- **FoodAI rule:** the "Sign out" button uses `{ scope: 'local' }`. Offer "Sign out everywhere" (`scope: 'global'`) only as an explicit second action, e.g. after a password reset. Because the access token lives up to its `exp`, the server re-checks the role on every call (`keys-tokens-server-verification.md`).

### onAuthStateChange (reference)
- Events: `INITIAL_SESSION`, `SIGNED_IN`, `SIGNED_OUT`, `TOKEN_REFRESHED`, `USER_UPDATED`, `PASSWORD_RECOVERY`.
- *"Avoid making assumptions as to when this event is fired, this may occur even when the user is already signed in."* (about `SIGNED_IN`) — compare `session.user.id` before re-rendering.
- `PASSWORD_RECOVERY`: *"Emitted instead of the `SIGNED_IN` event when the user lands on a page that includes a password recovery link in the URL."* On `/auth/reset`, show the new-password form only after this event.
- `SIGNED_OUT`: *"Use this to clean up any local storage your application has associated with the user."* FoodAI: also drop any in-memory console state.
- *"Keep callbacks quick. Events are awaited in order, so a slow callback delays subsequent events to subscribers in this tab."*

### exchangeCodeForSession (reference)
- *"Used when `flowType` is set to `pkce` in client options."*
- Overlapping flows: PKCE guide: *"the code verifier stored for the earlier flow is overwritten by the later one, and exchanging the first flow's code fails."* Observed in 2.120.0: each flow also gets its own `…-flow-<id>-code-verifier` key and `signInWithOAuth` returns `data.flowId`; the fix (`experimental.appendPkceFlowIdToRedirects`) is marked *"currently experimental"*, so FoodAI does not use it. ⚠️ A user who starts Google sign-in in two tabs may see one fail; the UI says "Try again".

## Error handling (FoodAI rule)
- Map errors to neutral text; never show `error.message` from the server raw, never say "no account with this email".
  - `invalid_credentials` / 400 → "Email or password is incorrect."
  - 429 or a `*rate_limit*` code → "Too many attempts. Wait a few minutes and try again." Rate-limit page: Supabase returns *"A `429 Too Many Requests` status code"* or *"An `over_request_rate_limit`, `over_email_send_rate_limit`, or `over_sms_send_rate_limit` error code"*.
  - `email_not_confirmed` → "Confirm your email first." (only reachable with the right password).
  - anything else → "Something went wrong. Try again."
- Redirect errors: *"When authentication fails, the user will still be redirected to the redirect URL provided. However, the error details will be returned as query fragments in the URL."* (redirect-urls). `/auth/callback` reads `error_code` from the fragment/query, shows a generic message, then removes it with `history.replaceState`. Never `innerHTML` the `error_description`.
- Sign-up of an existing address: reference: with Confirm email (and Confirm phone) on, *"an obfuscated/fake user object is returned"*. Show "Check your email to confirm your account." in all cases.

## Rate limits Supabase applies (rate-limits page, defaults)
- Sign-ups and sign-ins (`/auth/v1/signup`, `/recover`, `/resend`, `/magiclink`, `/otp`, `/user`): *"Defaults to 30 requests per 5 minutes, with bursts up to 30 requests."* per IP.
- Token endpoint: *"Defaults to 150 requests per 5 minutes, with bursts up to 30 requests. This covers password, refresh token, ID token, and PKCE grants."*
- Password reset per user: *"Defaults to a 60 seconds window before a new request is allowed for the same user."*
- Email: *"2 emails per hour with the built-in email provider, on every plan."* → production needs custom SMTP (lead decision, ⚠️ open).
- ⚠️ The page lists `/auth/v1/user` under the per-IP sign-in limit without saying which methods. If it also counts `GET /auth/v1/user` (what `getUser()` calls), server-side `getUser` from Netlify's shared egress IPs could hit 429. Not verified; see `keys-tokens-server-verification.md`.

## Gotchas
- With PKCE the confirmation and reset links only work **in the browser that started the flow** (the verifier is in its storage). A user who opens the email on another device gets an exchange error. UI copy for `/auth/callback` errors: "Open the link on the device where you signed up, or request a new one." ⚠️ The passwords guide's alternative (email template with `token_hash` + `verifyOtp`) avoids this; not adopted yet.
- `redirectTo`/`emailRedirectTo` must be on the allow list (see `google-sign-in.md` → Redirect URLs).
- Build redirect URLs from `location.origin` plus the fixed paths `/auth/callback` and `/auth/reset`; never from `location.href` or a query parameter (no open redirect). The allow list rejects anything else anyway.
