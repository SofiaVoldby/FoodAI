# 3. Netlify architecture

This file proposes a static Netlify site plus Netlify Functions. It also decides how recipe requests reach TheMealDB, lists the environment variables, and explains how Netlify Blobs store agent jobs and proposed changes. Since D7–D11 (2026-12-10) sign-in uses **Supabase Auth** and every protected function checks a bearer token and a role ([decisions.md](decisions.md); auth design in [07](07-authentication-and-roles.md); build order in [06](06-build-plan.md)).

> Research date: 2026-12-03. Netlify docs were read as Markdown (append `.md` to any docs.netlify.com URL). Supabase sections added 2026-12-10 from supabase.com docs read as Markdown (append `.md`).

## 3.1 Sources

| Topic | URL |
|---|---|
| Functions overview | https://docs.netlify.com/build/functions/overview/ |
| Functions API (handler, `Context`, `Config`, streaming, `rateLimit`) | https://docs.netlify.com/build/functions/api/ |
| Functions configuration (**default limits table**, routing) | https://docs.netlify.com/build/functions/configuration/ |
| Background Functions | https://docs.netlify.com/build/functions/background-functions/ |
| Environment variables and functions | https://docs.netlify.com/build/functions/environment-variables/ |
| Environment variables overview | https://docs.netlify.com/build/environment-variables/overview/ |
| Secrets Controller | https://docs.netlify.com/build/environment-variables/secrets-controller/ |
| Netlify Blobs | https://docs.netlify.com/build/data-and-storage/netlify-blobs/ |
| Rate limiting | https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ |
| Deploy overview (atomic deploys, contexts) | https://docs.netlify.com/deploy/deploy-overview/ |
| Supabase API keys (publishable vs secret) | https://supabase.com/docs/guides/getting-started/api-keys |
| Supabase sessions, PKCE flow, redirect URLs | https://supabase.com/docs/guides/auth/sessions · https://supabase.com/docs/guides/auth/sessions/pkce-flow · https://supabase.com/docs/guides/auth/redirect-urls |
| Supabase JWTs and signing keys | https://supabase.com/docs/guides/auth/jwts · https://supabase.com/docs/guides/auth/signing-keys |
| Supabase Auth rate limits | https://supabase.com/docs/guides/auth/rate-limits |
| Supabase Google sign-in | https://supabase.com/docs/guides/auth/social-sign-in/auth-google |
| supabase-js reference (`createClient`, `getClaims`, `getUser`, `signInWithOAuth`, `exchangeCodeForSession`, `signOut`) | https://supabase.com/docs/reference/javascript |

---

## 3.2 Function limits (from the configuration docs)

| Setting | Default | Configurable? |
|---|---|---|
| **Synchronous execution limit** | **60 seconds** | No |
| **Scheduled execution limit** | 30 seconds | No |
| **Background execution limit** | **15 minutes** | No |
| Buffered request/response payload | 6 MB (binary bodies are base64, so about 4.5 MB in practice) | No |
| **Streamed response payload** | **20 MB** | No |
| **Background request/response payload** | **256 KB** | No |
| Memory | 1024 MB | Yes |
| Region | `cmh` (US East, Ohio) | Yes (Pro+) |

More details from the docs:

* **Streaming functions** return a `ReadableStream` body. *"Streaming functions have a 60-second execution limit and a 20 MB response size limit."*
* **Background functions** (`config.background: true`) respond `202` immediately and run *"up to 15 minutes"*. *"If function invocation returns an error, a retry happens after one minute. If it fails again, another retry happens two minutes later."* *"Background functions don't support response streaming because they don't return responses."*
* Background functions are available on credit-based Free, Personal and Pro plans, and on Enterprise.
* `context.waitUntil()` extends work after the response, but still within the function's execution limit.

---

## 3.3 Should recipe requests go browser → TheMealDB, or through a function?

**Decision: through a function (`/api/meals/*`).**

| Factor | Direct from browser | Via Netlify Function |
|---|---|---|
| Key exposure | The key is in the URL path (`/api/json/v1/{KEY}/…`). Any production key would be public | Key stays in `MEALDB_API_KEY`, server-side only |
| Licensing | Fine with test key `1` in development; not acceptable for a public launch (see doc 01) | Works with the supporter key |
| CORS | **Not documented** by TheMealDB (flagged in doc 01) | Not relevant (server-to-server) |
| Rate limiting our users | None | `config.rateLimit` per IP |
| Response validation and normalisation | In every client | Once, in the function |
| Caching | Browser and service worker only | Also HTTP caching headers we control |
| Cost | Free | Function invocations (small) |

The proxy is an **allow-list, not an open relay**. It accepts only these routes:

```
GET /api/meals/search?s=<1..60 chars>
GET /api/meals/filter?i=<ingredient>[,<ingredient>...]   (multi only when MEALDB_TIER=premium)
GET /api/meals/filter?c=<category> | ?a=<area>
GET /api/meals/lookup?i=<digits>
GET /api/meals/categories
GET /api/meals/list?type=c|a|i
GET /api/meals/random
```

Any other parameter returns `400`. The function builds the upstream URL itself and URL-encodes inputs.

Netlify also documents a redirect-based proxy with rate limiting (`[[redirects]] … status = 200` plus `[redirects.rate_limit]`). We **don't** use it, because the key would have to appear in the `to` URL in `netlify.toml`. That file is committed, and env vars declared there aren't available to functions.

---

## 3.4 Proposed layout

```
/
├─ public/                       # static site (publish directory)
│  ├─ index.html  recipe.html
│  ├─ auth/                      # sign-in, sign-up, forgot password       (deny-listed for agents)
│  │  ├─ index.html              #   /auth/           sign in / sign up / "Continue with Google"
│  │  ├─ callback/index.html     #   /auth/callback   OAuth PKCE code → session
│  │  ├─ confirm/index.html      #   /auth/confirm    email link token_hash → verifyOtp (sign-up, recovery)
│  │  └─ reset/index.html        #   /auth/reset      choose a new password (updateUser)
│  ├─ console/index.html         # Agents page, shown to super_admin only (UX; deny-listed)
│  ├─ manifest.webmanifest  sw.js  offline.html
│  ├─ icons/  screenshots/
│  ├─ vendor/supabase-js/        # pinned, vendored ES module; no CDN at runtime (deny-listed)
│  ├─ js/auth/  js/console/      # auth and console client code            (deny-listed)
│  └─ js/ css/                   # recipe app code (agent-editable)
├─ netlify/functions/
│  ├─ config.mts                 # GET  /api/config             public → { supabaseUrl, supabasePublishableKey }
│  ├─ meals.mts                  # GET  /api/meals/*            requireUser      (sync, rate-limited)
│  ├─ agents.mts                 # GET  /api/agents             requireRole(super_admin)
│  ├─ agent-chat.mts             # POST /api/agents/:name/chat  requireRole(super_admin) (STREAMING ≤60 s, rate-limited)
│  ├─ jobs-create.mts            # POST /api/jobs               requireRole(super_admin) → enqueue
│  ├─ jobs-run.mts               # POST /api/internal/jobs-run, background: true (x-job-secret, no user token) ≤15 min
│  ├─ jobs-status.mts            # GET  /api/jobs/:id           requireRole(super_admin) → poll
│  ├─ proposals.mts              # GET  /api/proposals/:id, POST …/approve, …/reject   requireRole(super_admin)
│  └─ _lib/  auth.ts  allowlist.ts  github.ts  claude.ts  mealdb.ts  blobs.ts
├─ supabase/migrations/          # SQL: public.profiles, trigger, RLS, grants (applied by the lead; deny-listed)
├─ scripts/build-agents-manifest.mjs   # parses .claude/agents/*.md → netlify/functions/_generated/agents.json
├─ .claude/agents/*.md
├─ netlify.toml
└─ docs/
```

Removed by D7: `auth-login.mts`, `auth-logout.mts` and `console.html` (moved to `public/console/` so the deny list can cover it). Sign-out is a client call (`supabase.auth.signOut()`), not a function.

### `_lib/auth.ts` (D9)

The only module that knows how a request is authenticated. Functions call it as the first line, before reading the body.

```ts
type Role = 'user' | 'super_admin';
type AuthOk   = { ok: true; userId: string; role: Role };              // userId = verified `sub` (UUID)
type AuthFail = { ok: false; response: Response };                     // 401 { error: "unauthorized" } | 403 { error: "forbidden" }

export function requireUser(req: Request): Promise<AuthOk | AuthFail>;                // any role
export function requireRole(req: Request, role: 'super_admin'): Promise<AuthOk | AuthFail>;
// pure helper, unit-tested without network:
export function parseBearer(header: string | null): string | null;    // "Bearer <jwt>" → jwt, else null
```

Steps on every call (no caching between requests):

1. `parseBearer(req.headers.get('authorization'))`; missing or malformed → `401 unauthorized`.
2. Server client `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false, autoRefreshToken: false } })`, built per request. Verify: `auth.getUser(token)`, or `auth.getClaims(token)` on `meals` (asymmetric signing keys). Invalid or expired → `401 unauthorized`. ⚠️ Proposed P1 ([decisions.md](decisions.md)) moves console GETs to `getClaims` too, because of a Supabase per-IP limit (§3.8).
3. `select role from profiles where id = <verified user id>` through PostgREST **with the user's token**, so RLS returns only their own row. No row → `403 forbidden`. `requireRole`: role ≠ `super_admin` → `403 forbidden`.
4. Return `{ userId, role }`. Never log the token.

Fail closed: if `SUPABASE_URL` or `SUPABASE_PUBLISHABLE_KEY` is missing, or Supabase is unreachable, return `503 { error: "auth_unavailable" }` and never let the request through. ⚠️ The JS reference shows `getClaims()` without an argument; confirm that the installed supabase-js version accepts `getClaims(token)` (owner: supabase-auth-engineer).

| Function | Check | Notes |
|---|---|---|
| `config` | none (public) | Returns only the two non-secret values |
| `meals` | `requireUser` | D11. Relaxing to public browsing = remove this one call |
| `agents`, `agent-chat`, `jobs-create`, `jobs-status`, `proposals` | `requireRole('super_admin')` | Also `404` outside the production deploy context; POSTs also check `Origin`/`Sec-Fetch-Site` |
| `jobs-run` | `x-job-secret` (`JOB_INVOKE_SECRET`) | Internal, called by `jobs-create` only. No user token is passed to the background job; the job record stores `userId` for audit |

`netlify.toml` (sketch):

```toml
[build]
  publish = "public"
  command = "node scripts/build-agents-manifest.mjs"

[[headers]]
  for = "/manifest.webmanifest"
  [headers.values]
    Content-Type = "application/manifest+json"

[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; img-src 'self' https://www.themealdb.com data:; connect-src 'self' https://<project-ref>.supabase.co; frame-ancestors 'none'"
    Referrer-Policy = "strict-origin-when-cross-origin"
    X-Content-Type-Options = "nosniff"
```

The Supabase project URL is pinned in the CSP. `netlify.toml` is deny-listed, so an agent edit to `public/` can't point the app at another Supabase project: the browser would refuse the connection. Add `https://lh3.googleusercontent.com` to `img-src` only if Google avatars are shown (⚠️ optional, not decided). The Google sign-in redirect is a top-level navigation, so it needs no `connect-src` entry.

Routing uses each function's `config.path`. The docs say: *"When you set a custom `path`, the function is only available at that path - not at the default `/.netlify/functions/<name>` URL."*

---

## 3.5 Environment variables

Netlify facts that shape this design:

* Variables reach functions through `process.env.NAME`. On Pro and above, the variable's **scope must include Functions**.
* *"Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions."* Set them in the UI, CLI or API.
* *"To apply updated environment variable values, create a new deploy."*
* The **Secrets Controller** lets us mark variables as secret: write-only, set per explicit deploy context, and scanned for in repository code and build output.

| Variable | Used by | Secret? | Notes |
|---|---|---|---|
| `MEALDB_API_KEY` | `meals` | ✅ (once it's the paid key) | `1` in dev / Deploy Previews; supporter key in production context |
| `MEALDB_TIER` | `meals` | ❌ | `free` or `premium`; switches v1 single-ingredient vs v2 multi-ingredient |
| `ANTHROPIC_API_KEY` | `agent-chat`, `jobs-run` | ✅ | Claude API key |
| `GITHUB_TOKEN` | `proposals` (approve), `jobs-run` (read files) | ✅ | Fine-grained PAT, **only** `sofiavoldby/foodai`, Contents read/write |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | `proposals`, `jobs-run` | ❌ | `sofiavoldby`, `foodai`, `main` |
| `SUPABASE_URL` | `config`, `_lib/auth.ts` (all protected functions) | ❌ | `https://<project-ref>.supabase.co`. Set for **all** deploy contexts. Must match the CSP `connect-src` in `netlify.toml` |
| `SUPABASE_PUBLISHABLE_KEY` | `config`, `_lib/auth.ts` | ❌ | `sb_publishable_…`. *"Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code."* ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)). Not the legacy `anon` key, which Supabase deprecates *"in early 2027"* |
| *(no Supabase secret key)* | — | — | **No `sb_secret_…` / `service_role` key exists in FoodAI** (D9): not in Netlify, the repo, CI or tests. A secret key *"bypasses Row Level Security, so it must never leave your control"* (same source). If one ever appears in env, treat it as an incident |
| `JOB_INVOKE_SECRET` | `jobs-create` → `jobs-run` | ✅ | Shared secret so only our own function can start background jobs |
| `AGENT_DAILY_JOB_LIMIT` | `jobs-create` | ❌ | Spending cap, e.g. `30` |

Read-only variables available at runtime: `URL`, `SITE_NAME`, `SITE_ID`.

**Removed by D7:** `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET`. Delete them from the Netlify UI when the old design is retired; nothing reads them.

Secrets that live **outside** Netlify and are entered only in the Supabase Dashboard: the Google OAuth client secret (Auth → Providers → Google) and, before launch, the custom SMTP credentials (Auth → Emails → SMTP). Neither is in the repo or in Netlify.

⚠️ **Unclear: AI Gateway.** On credit-based plans Netlify *"automatically set[s]"* environment variables for common AI providers, *"unless you want to provide your own API keys."* The docs we read don't say exactly which variable names are set, or how a user-defined `ANTHROPIC_API_KEY` interacts with them. **Decision:** set our own `ANTHROPIC_API_KEY` explicitly, then verify in a Deploy Preview that requests are billed to our Anthropic account (check the Claude Console usage).

⚠️ **Deploy Previews are a secrets risk.** Set the console and GitHub secrets for the **production** context only (`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are not secret and go in every context). Give Deploy Previews either no `GITHUB_TOKEN` (approval disabled) or a token for a sandbox repo.

---

## 3.6 Netlify Blobs for agent jobs and proposals

Facts from the Blobs docs:

* Key/value storage per site, organised in named **stores**. `getStore(name)` gives a site-wide store that persists across deploys.
* The default consistency is **eventual**: *"Updates and deletions are guaranteed to be propagated to all edge locations within 60 seconds."* You can opt into **strong** consistency per store or per read, *"with the cost of slower reads"*.
* *"If multiple write calls to the same key are issued, the last write wins."*
* Conditional writes: `set(key, value, { onlyIfNew })` and `{ onlyIfMatch: etag }` give atomic create and compare-and-swap.
* Limits: store names ≤ 64 bytes, no `:`; keys ≤ 600 bytes, must not start with `/`; object ≤ 5 GB; metadata ≤ 2 KB.
* Security advice: *"Do not allow incoming requests for arbitrary keys … scope your keys with something that callers cannot tamper with."* Blobs are encrypted at rest and in transit.
* Site-wide stores default to region `us-east-2` unless `region` is passed.

### Stores and keys

| Store (`consistency: "strong"`) | Key | Value |
|---|---|---|
| `agent-jobs` | `job/{uuid}` | `{ id, agent, prompt, status: "queued"\|"running"\|"proposed"\|"failed"\|"done", progress: [{t, msg}], createdAt, updatedAt, attempt, proposalId?, error? }` |
| `proposals` | `proposal/{uuid}` | `{ id, jobId, agent, summary, baseCommitSha, files: [{ path, baseBlobSha\|null, newContent }], diff, status: "pending"\|"approved"\|"rejected"\|"stale"\|"committed", commitSha?, decidedAt? }` |
| `usage` | `day/{YYYY-MM-DD}` | `{ jobs: n, chats: n }`, updated with `onlyIfMatch` for a race-safe daily cap |
| `usage` | `user/{userId}/w/{floor(epochSeconds / 600)}` | Per-user 10-minute window `{ jobs: n, chats: n }` (replaces the per-session counter). `userId` is the verified token `sub`, never a request value |

The `login-attempts` store is **removed** (D7): Supabase Auth rate-limits sign-in itself (§3.8). Job records add `userId` (the `super_admin` who started the job) and proposals add `decidedBy` (who approved or rejected). Both are UUIDs from the verified token.

* **Keys are always server-generated** (`crypto.randomUUID()`), so callers can't choose arbitrary keys. Validate the `:id` path parameter as a UUID before reading.
* **Use strong consistency** for job status and proposal reads. Otherwise a poll could return stale status for up to 60 s, or an approval could act on an outdated record.
* **Make approval idempotent:** move `pending → approved` with `onlyIfMatch` on the proposal's ETag *before* calling GitHub, so a double click can't create two commits.
* **Retention:** delete jobs and proposals older than 30 days. A scheduled function (30 s limit) or the Blobs UI works for this.

---

## 3.7 Request flows

### App start: configuration

```
Browser ──GET /api/config──▶ config.mts ──▶ { supabaseUrl, supabasePublishableKey } (from env; may be cached)
   createClient(url, key, { auth: { flowType: 'pkce' } })  (supabase-js from /vendor/; session in localStorage)
```

The values come from env, not from a file in `public/`, so an agent can't repoint the app by editing static files.

### Sign up and sign in with email + password

```
/auth/  signUp({ email, password, options: { emailRedirectTo } })  ──▶ https://<ref>.supabase.co/auth/v1/signup
        ◀── "check your email" (email confirmation is on)
email link ──▶ /auth/confirm?token_hash=…&type=email ──▶ verifyOtp({ token_hash, type }) ──▶ session
/auth/  signInWithPassword({ email, password }) ──▶ /auth/v1/token ──▶ session { access_token, refresh_token }
```

The `after insert on auth.users` trigger creates `public.profiles` with `role = 'user'` (D8). The email templates are edited in the Supabase Dashboard to send `token_hash` links to `/auth/confirm`, as the Supabase passwords guide shows for the PKCE flow ([passwords](https://supabase.com/docs/guides/auth/passwords)). A `token_hash` link needs no PKCE code verifier, so it also works when the email is opened on another device. `/auth/confirm` only redirects to a **same-origin relative** `next` path (no open redirect).

### Forgot password

```
/auth/  resetPasswordForEmail(email, { redirectTo: <site>/auth/reset })   (always "if the account exists, we sent a link")
email link ──▶ /auth/confirm?token_hash=…&type=recovery ──▶ verifyOtp ──▶ /auth/reset ──▶ updateUser({ password })
```

*"To prevent user enumeration, `resetPasswordForEmail()` doesn't reveal whether an account exists"* ([passwords](https://supabase.com/docs/guides/auth/passwords)); the UI copy must not either.

### Continue with Google (OAuth via the Supabase callback)

```
/auth/ signInWithOAuth({ provider: 'google', options: { redirectTo: 'https://<prod-site>/auth/callback' } })
   (supabase-js stores the PKCE code verifier in localStorage, then navigates the window)
 ──▶ https://<ref>.supabase.co/auth/v1/authorize ──▶ accounts.google.com (consent)
 ──▶ https://<ref>.supabase.co/auth/v1/callback        ← the Authorized redirect URI in the Google OAuth client
 ──▶ https://<prod-site>/auth/callback?code=…          ← must be on the Supabase Redirect URLs allow list
/auth/callback  exchangeCodeForSession(code) ──▶ session ──▶ replace URL (drop ?code) ──▶ go to /
```

* The Google client secret is entered only in the Supabase Dashboard ([Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)).
* The code is valid for 5 minutes and single-use ([PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow)). The callback must open in the same browser that started the flow, because the verifier is in that browser's storage.
* Supabase URL configuration: Site URL = production URL; Redirect URLs = the exact production `/auth/callback` and `/auth/reset`, plus `http://localhost:8888/**` for `netlify dev`. **No `*.netlify.app` wildcard**, although the Supabase guide suggests one for previews ([redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)): anyone can create a Deploy Preview URL on `netlify.app` and receive codes there.

### Calling a protected function (bearer token)

```
Browser: const { data: { session } } = await supabase.auth.getSession()      (supabase-js refreshes it in the background)
         fetch('/api/…', { headers: { Authorization: `Bearer ${session.access_token}` } })
Function: _lib/auth.ts  1 parse header → 401 | 2 verify token (getUser / getClaims) → 401 | 3 read profiles.role with the user's token → 403
          → act → typed JSON. On 401 the client refreshes once and retries; then sends the user to /auth/.
```

Access tokens last 1 h by default and *"There is no way to revoke a user's access token jwt until it expires"* ([JS reference](https://supabase.com/docs/reference/javascript), `signOut`). The role is read on every request, so a demotion (D10) takes effect on the next request.

### Recipes

```
Browser ──GET /api/meals/filter?i=chicken (Bearer)──▶ meals.mts: requireUser ──▶ themealdb.com/api/json/v1/$KEY/filter.php?i=chicken
        ◀──── validated JSON + Cache-Control: private ────────┘
```

While D11 holds, success responses use `Cache-Control: private, max-age=…` so a shared cache can't serve a recipe response to a request without a token. ⚠️ If the lead makes browsing public, switch back to `public`.

### Agent chat (short, streamed)

```
/console/ ──POST /api/agents/chef/chat (Bearer)──▶ agent-chat.mts
   404 unless production → requireRole(super_admin) → Origin check → rate limit + Blobs caps
   → stream Claude Messages API → pipe text deltas as SSE ──▶ browser (≤60 s)
```

### Agent change proposal (long, background)

```
1 POST /api/jobs {agent, prompt}        → jobs-create: requireRole(super_admin), Origin check, caps, Blobs set job(queued, userId),
                                          fetch(`${process.env.URL}/api/internal/jobs-run`, {headers:{x-job-secret}}) → 202
                                          ← {jobId}
2 jobs-run (background, ≤15 min)        → status=running; Claude tool loop (read_file / propose_change);
                                          append progress; on finish: Blobs set proposal(pending), job=proposed
3 GET /api/jobs/:id  (poll every 2–5 s) → {status, progress[], proposalId?}
4 GET /api/proposals/:id                → {summary, diff, files[]}
5 POST /api/proposals/:id/approve       → requireRole(super_admin) + Origin check → re-check allow-list → CAS pending→approved
                                          → GitHub commit to main → Netlify builds & deploys automatically
```

Netlify deploys are atomic: the new version goes live all at once when the build finishes. Redeploying on push assumes the site is linked to the GitHub repo with continuous deployment on `main`.

⚠️ **Background function retries:** a failed run is retried after 1 and 2 minutes. `jobs-run` must be **idempotent**. At start it reads the job, exits if the status is not `queued` or `running`, and increments `attempt`.

⚠️ **Payload limit:** a background function request is ≤ **256 KB**. Pass only `{jobId}` and keep the prompt in Blobs.

---

## 3.8 Rate limiting

Netlify code-based rules (`config.rateLimit`) are aggregated per **domain and IP**, enforced *"up to 10 seconds"* after the threshold, and return `429` or rewrite the request.

The number of code-based rules is limited by plan:

| Plan | Code-based rules per project |
|---|---|
| Free / Starter / Personal | **2** |
| Pro / Enterprise | 5 |
| Enterprise with HP Edge | 100 |

On the **Free plan we only get 2 rules** (D4). Since D7 there is no login function, so the second rule moves to the most expensive endpoint:

1. `meals.mts`: `{ windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] }`.
2. `agent-chat.mts`: `{ windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] }`.

`jobs-create` is protected by `requireRole('super_admin')` plus the Blobs caps: the **daily cap** (`AGENT_DAILY_JOB_LIMIT`) and a **per-user** 10-minute counter (chat 20, jobs 3). On Pro, add rule 3 for `jobs-create` (3 / 60 s).

**Supabase Auth limits** ([rate limits](https://supabase.com/docs/guides/auth/rate-limits)) protect sign-up, sign-in and reset, which no longer touch our functions:

| Supabase operation | Limited by | Default (quoted) | FoodAI impact |
|---|---|---|---|
| Emails sent by Supabase Auth | Project | *"2 emails per hour with the built-in email provider, on every plan."* | Sign-up confirmation and reset emails. **Custom SMTP is required before launch** (phase 0/5 in [06](06-build-plan.md)) |
| Sign-ups and sign-ins: `/auth/v1/signup`, `/recover`, `/resend`, `/magiclink`, `/otp`, `/user` | IP address | *"Defaults to 30 requests per 5 minutes, with bursts up to 30 requests."* | Browser calls use the user's IP. ⚠️ **Server calls to `getUser()` hit `/auth/v1/user` from Netlify's IPs and may share one bucket for all users.** See proposed P1 |
| Token endpoint `/auth/v1/token` (password, refresh, PKCE grants) | IP address | *"Defaults to 150 requests per 5 minutes, with bursts up to 30 requests."* | Password guessing per IP is far looser than the old 5/min login rule. ⚠️ Consider lowering it in the Dashboard and enabling CAPTCHA (security-expert to decide) |

Forwarding the end user's IP to Supabase (`Sb-Forwarded-For`) requires a secret key, so it is **not available** to FoodAI (D9).

Window size maximum is 180 s (from the edge-function example in the docs). *"Rate limits for functions cannot be defined in the `netlify.toml` configuration file."*

---

## 3.9 Open questions / flags

> **Decided (D4, amended by D7, [decisions.md](decisions.md)):** stay on the **Netlify Free plan** for now. Use the 2 rate-limit rules for `meals` and `agent-chat`. Env var scopes aren't available, so secrets are visible to builds as well as functions: keep secret scanning on and never print env values at build time.


1. **Plan choice:** the Free plan's 2 rate-limit rules and the missing env var scopes (scopes are Pro+) are tight for the Agent Console. Pro is worth considering before launch.
2. ~~**Cookies on `*.netlify.app`**~~ (no longer relevant: D7 removed the session cookie). Supabase sessions live in `localStorage`, which is per origin, so a Deploy Preview origin never sees the production session.
3. **Deploy contexts:** decide whether Deploy Previews get the console at all. Recommended: console functions return `404` unless `context.deploy.context === "production"`. The `Context` object exposes the deploy context. The build-time `CONTEXT` variable is **not** in the list of variables available to functions at runtime.
4. ⚠️ **`getUser()` and the Supabase per-IP limit** (§3.8). Measure in phase 0 whether `GET /auth/v1/user` counts toward the 30 / 5 min bucket; the lead then accepts or drops proposed P1.
5. ⚠️ **Netlify function egress IPs** are not documented in the pages we read, so we can't tell how many IPs share a Supabase bucket. Treat them as one.
6. ⚠️ **Deploy Previews and auth.** With no `*.netlify.app` redirect wildcard, Google sign-in and email links don't return to a Deploy Preview. Previews can still use email + password sign-in against the same project. Decide whether previews use a separate Supabase project (security-expert, netlify-engineer).
7. ⚠️ **XSS = token theft.** supabase-js keeps the session in `localStorage`. Keep the strict CSP (no inline script), never use `innerHTML` with data, and keep `public/js/auth/**`, `public/vendor/**` on the agent deny list ([04](04-agent-console.md) §4.5.4, [07](07-authentication-and-roles.md)).
