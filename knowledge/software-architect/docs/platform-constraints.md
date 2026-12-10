# Platform constraints the design must fit

Every number here is copied from the specialist notes, which quote the official docs. Check there before changing a design.

## Netlify Functions
**Sources:** https://docs.netlify.com/build/functions/configuration/ · https://docs.netlify.com/build/functions/background-functions/ · https://docs.netlify.com/build/functions/api/ (details: `knowledge/netlify-engineer/docs/functions-limits-and-config.md`)

| Mode | Max run time | Payload | FoodAI use |
|---|---|---|---|
| Synchronous | 60 s | 6 MB buffered | `/api/config`, `/api/meals/*`, agents list, job create/status, proposals |
| Streaming | 60 s | 20 MB streamed | agent chat |
| Background | 15 min | 256 KB request; response ignored (202); retried after 1 and 2 min on error | proposal jobs |
| Scheduled | 30 s | — | retention cleanup |

Design consequences:
- Anything that can take > 60 s is a **background job + Blobs status + polling**, never a long request.
- Background retries mean **jobs must be idempotent** (check `attempt`, don't double-write proposals).
- Routing and rate limits live in each function's exported `config` (`path`, `method`, `rateLimit`).

## Netlify Blobs
**Source:** https://docs.netlify.com/build/data-and-storage/netlify-blobs/ (details: `knowledge/netlify-engineer/docs/blobs.md`)
- Default consistency is eventual (propagated *"within 60 seconds"*); opt into **strong** per store or read.
- *"If multiple write calls to the same key are issued, the last write wins."* → use `onlyIfNew` / `onlyIfMatch` (ETag CAS) for counters and state transitions.
- Keys are server-generated UUIDs; never let callers choose keys.

## Headers, env vars, plan
**Sources:** https://docs.netlify.com/manage/routing/headers/ · https://docs.netlify.com/build/environment-variables/overview/ (details: `knowledge/netlify-engineer/docs/`)
- `netlify.toml` / `_headers` custom headers **don't apply to function responses** → functions set their own `Cache-Control`, CSP etc.
- Env vars declared in `netlify.toml` aren't available to functions; changes need a redeploy. Scopes are Pro-only (D4).
- Free plan: **2 code-based rate-limit rules** (D4, amended by D7): `meals` (60 / 60 s per IP) and `agent-chat` (10 / 60 s per IP).

## TheMealDB
**Source:** https://www.themealdb.com/api.php (details: `knowledge/mealdb-api-expert/docs/`)
- Key in the URL path → all calls go through `/api/meals/*` (key stays server-side).
- Test key `1` for development; a supporter key is required for a public app. v1 filter takes **one** ingredient; multi-ingredient filter is premium (v2). `MEALDB_TIER=free|premium` switches.
- Filter endpoints return summaries (`idMeal`, `strMeal`, `strMealThumb`); full data needs `lookup.php?i=`. Empty result is `{"meals":null}`.

## Supabase Auth (D7–D11)
**Sources:** https://supabase.com/docs/guides/getting-started/api-keys · https://supabase.com/docs/guides/auth/rate-limits · https://supabase.com/docs/guides/auth/sessions · https://supabase.com/docs/guides/auth/sessions/pkce-flow · https://supabase.com/docs/guides/auth/signing-keys · https://supabase.com/docs/guides/auth/redirect-urls · https://supabase.com/docs/guides/auth/managing-user-data · https://supabase.com/docs/reference/javascript (read 2026-12-10; quotes are verbatim, the rest is paraphrase)

| Constraint | Source says | Design consequence |
|---|---|---|
| Keys | Publishable: *"Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code."* Secret: *"It bypasses Row Level Security, so it must never leave your control"*. Legacy `anon`/`service_role` deprecated *"in early 2027"* | Only `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`). **No secret key anywhere** (D9), so every server call runs as the user under RLS |
| Access token lifetime | *"usually between 5 minutes and 1 hour"*; default 1 h. *"There is no way to revoke a user's access token jwt until it expires"* (`signOut`) | A stolen token works ≤ 1 h. Read the role on every request so demotion is immediate |
| `getUser` vs `getClaims` | `getUser` *"always sends a request to the Auth server"*; `getClaims` verifies locally with asymmetric keys, else it *"always sends a request similar to `getUser()`"*. JWKS is edge-cached 10 min and client-cached up to 10 more | Enable asymmetric signing keys. Key revocation can take ~20 min to reach `getClaims` callers |
| Auth per-IP limits | `/auth/v1/user` (and signup, recover, resend, otp): *"Defaults to 30 requests per 5 minutes, with bursts up to 30 requests"*; `/auth/v1/token`: 150 / 5 min. Forwarding the end-user IP needs a secret key | ⚠️ Server-side `getUser` from Netlify IPs may share one bucket for all users → proposed P1 (`getClaims` on GETs). Measure in phase 0 |
| Auth email | *"2 emails per hour with the built-in email provider, on every plan."* | Custom SMTP is a launch blocker (sign-up confirmation, reset) |
| PKCE | Code valid *"5 minutes"*, exchanged once; verifier stored in the starting browser | OAuth callback must return to the same browser. Email links use `token_hash` + `verifyOtp` (works cross-device) |
| Redirect URLs | Exact URLs or wildcards; the guide suggests `https://**--my_org.netlify.app/**` for previews | We **don't** use a `netlify.app` wildcard (anyone can mint preview URLs). Exact prod `/auth/callback`, `/auth/reset`; `http://localhost:8888/**` for dev |
| User metadata | *"Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access."* | Roles only in `public.profiles` (D8) |
| Session storage | supabase-js stores the browser session in `localStorage` (paraphrase of the JS reference, `signOut`/PKCE pages) | XSS = token theft. Strict CSP, no `innerHTML` with data, auth/console/vendor code deny-listed for agents |
