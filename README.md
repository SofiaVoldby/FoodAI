# Sof Food AI: What Can I Cook?

Enter the ingredients you have and get recipes from [TheMealDB](https://www.themealdb.com/). Each recipe comes with a 0–100 match score, the reasons behind it, and what you have and what you're missing. The app is a mobile-first, installable PWA on Netlify. Sign-in uses Supabase Auth (email + password, or Continue with Google). Admins (`super_admin`) also get an **Agents** page: they can chat with the project's 13 AI agents and approve agent-proposed code changes, which are committed to `main`.

- Live site: https://sof-foodai.netlify.app/
- In-app pages: `/how-it-works/` (score formula, TheMealDB use, agent team), `/resources/` (every link we rely on), `/guide/` (step-by-step guide)
- Design and decisions: [`docs/README.md`](docs/README.md), [`docs/decisions.md`](docs/decisions.md) (D1–D11), [`CLAUDE.md`](CLAUDE.md)

## How it fits together

```
Browser (static PWA in public/)                       Netlify Functions (netlify/functions/, *.mts)
  /            Cook: ingredients → /api/meals/match  ──►  meals.mts   (any signed-in user; Bearer token checked)
  /recipe/     details → /api/meals/lookup                  └─ TheMealDB (key stays server-side)
  /auth/*      Supabase Auth (supabase-js, PKCE) ───────►  Supabase Auth + public.profiles (RLS)
  /console/    Agents page (super_admin only)  ────────►  agents, agents/:name/chat (SSE), jobs, jobs/:id,
                                                           jobs-run-background, proposals/:id[/approve|reject]
                                                             ├─ Claude API (ANTHROPIC_API_KEY)
                                                             ├─ GitHub API (GITHUB_TOKEN, commit to main on Approve)
                                                             └─ Netlify Blobs (jobs, proposals, usage counters)
```

- **Matching.** The free TheMealDB API filters by one ingredient per call. `/api/meals/match` therefore calls `filter.php` for up to 5 of your ingredients and takes the union of the results. It then looks up the 12 most promising meals, 4 at a time, and scores them. The score is `100 × Σ(weight × credit) ÷ Σ weight`:
  - **Weight:** staples (salt, pepper, water and cooking oils) weigh 0.25.
  - **Credit:** a "probably have" match earns 0.75.
  - **Normalising:** names are compared after normalisation (case, punctuation, plurals and synonyms).
  - The same module (`netlify/functions/_lib/matching.mjs`) runs in the browser. The build copies it to `public/js/matching.js`.
- **Security.** Every protected function checks the bearer token **and** re-reads the role from `public.profiles` with the user's own token on every request (D9).
  - There is no Supabase secret / `service_role` key anywhere.
  - Console routes answer `404` outside the production deploy context.
  - Proposed changes are diffed **on the server**, checked against an allow/deny list again at Approve, and committed atomically with `force: false`. Stale proposals are refused.
- **CSP.** `npm run build` generates `public/_headers` from `SUPABASE_URL`. The resulting `connect-src` is exactly `'self'` plus your Supabase origin.

## Run it locally

Requirements: Node.js 22. The [Netlify CLI](https://docs.netlify.com/cli/local-development/) is optional (`npx netlify-cli`).

```bash
npm install
npm run build            # agents manifest, CSP _headers (from SUPABASE_URL), matching.js copy
npm test                 # Vitest: matching, auth, meals proxy, console functions, design tokens (83 tests)
npm run test:e2e         # Playwright + real Chromium against `netlify dev` and local mocks (8 tests)
npm run scan             # secret-leak scan of public/ and the repo
npm run dev              # build + `netlify dev` on http://localhost:8888
```

- **`npm run dev`** reads env vars from your shell, or from a local `.env` (never committed; see `.env.example`). The Agents page is hidden in `netlify dev` unless you set `CONSOLE_ALLOW_DEV=1`.
- **Tests** use only fake keys and local mocks of Supabase Auth/PostgREST, TheMealDB, GitHub and the Claude API.
- **E2E environment overrides:**
  - `NETLIFY_BIN` points at a specific `netlify` binary (default: `node_modules/.bin/netlify`, else `npx --yes netlify-cli`).
  - `CHROMIUM_PATH` selects a browser binary.
  - `DENO_BIN_DIR` is a folder that holds `deno`. `netlify dev` downloads Deno for its edge runtime. If `dl.deno.land` is unreachable, install it from npm (`npm i deno`) and point this variable at its `.bin`.
- **Team examples:** `bash knowledge/run-examples.sh` runs the agents' tested examples.

## Deploy (Netlify Free plan)

1. **Supabase.** Apply `supabase/migrations/20261210120000_profiles_roles.sql` in the SQL editor (it creates `public.profiles` with RLS and the role guard). Then configure the following:
   - **Authentication → URL Configuration.**
     - **Site URL:** `https://sof-foodai.netlify.app`.
     - **Redirect URLs (exact):** `https://sof-foodai.netlify.app/auth/callback/`, `https://sof-foodai.netlify.app/auth/reset/`, plus `http://localhost:8888/**` for local development only.
     - The app sends these with a **trailing slash**, because the pages are folder indexes.
     - Don't add a `*.netlify.app` wildcard.
   - **Email templates** (Confirm signup, Reset password, Change email, Magic link). Point the link at the confirm page with the token hash. Use `type=email` for sign-up, magic-link and email-change templates, and `type=recovery` for the password reset template:
     `{{ .SiteURL }}/auth/confirm/?token_hash={{ .TokenHash }}&type=email`
   - **Providers.**
     - Email on, with "Confirm email" on.
     - **Google** on, with a Google Cloud *Web* OAuth client whose redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`. The client secret goes only into the Supabase dashboard.
     - Anonymous sign-ins off.
   - **JWT signing keys.** Asymmetric keys in use. Legacy JWT secret revoked.
   - **API Keys.** Use the **publishable** key only. Create no secret keys, and disable the legacy `anon` / `service_role` keys.
   - **Custom SMTP** for real email volume. The built-in sender is rate-limited.
2. **Netlify.**
   - Connect the repo (or use the existing site). `netlify.toml` sets the build command (`npm run build`), publish dir (`public`), functions and headers.
   - Netlify Blobs needs no setup.
   - Rate-limit rules (meals 60/min, agent chat 10/min) are declared in the function code. They use the Free plan's 2 rules.
3. **Environment variables.** Set these in Site configuration → Environment variables (see the table below). Mark the secrets as **secret**. The Free plan has no per-context scopes (D4). The console only runs in the production context anyway.
4. **Deploy** (push to `main`, or trigger a deploy). Open the site and create your account.
5. **First super_admin (D10).** Follow [`docs/07-authentication-and-roles.md` §7.8.1](docs/07-authentication-and-roles.md) in the Supabase SQL editor.
   - Type the SQL yourself. Don't paste role SQL from chat or agent output.
   - Sign out and back in. The Agents tab appears.
6. **Check:**
   - `/api/config` returns your Supabase URL and publishable key.
   - A non-admin account gets the "This page is for admins" screen.
   - `GET /api/agents` returns `403` for that account.

## Environment variables

| Name | Needed for | Secret | Notes |
|---|---|---|---|
| `SUPABASE_URL` | sign-in, every protected function, build (CSP) | no | `https://<project-ref>.supabase.co`. Must be set at **build** time too: the CSP is generated from it |
| `SUPABASE_PUBLISHABLE_KEY` | sign-in, every protected function | no (public) | `sb_publishable_…`. Served to the browser by `/api/config`. **Never** a secret / `service_role` key: the functions refuse to start if one is configured (D9) |
| `MEALDB_API_KEY` | recipes | yes | TheMealDB supporter key. Optional: without it the free test key `1` is used. Used only in the production context |
| `MEALDB_TIER` | recipes | no | `premium` switches to the v2 API (supporter key required). Default: v1 |
| `ANTHROPIC_API_KEY` | Agents page (chat + jobs) | **yes** | Claude API key. Server only |
| `GITHUB_TOKEN` | Agents page (read repo, commit on Approve) | **yes** | Fine-grained PAT for `sofiavoldby/foodai` only, **Contents: read and write**, nothing else (D5). Set an expiry |
| `JOB_INVOKE_SECRET` | Agents page (jobs) | **yes** | Random string, **at least 32 characters** (e.g. `openssl rand -hex 32`). Lets `/api/jobs` start the background function. Shorter or missing: jobs fail closed (`503 jobs_unavailable`, log code `job_invoke_secret_too_short`) |
| `GITHUB_REPO` | Agents page | no | Optional. `owner/name`, default `sofiavoldby/foodai` |
| `GITHUB_BRANCH` | Agents page | no | Optional. Default `main` (D3) |
| `AGENT_DAILY_JOB_LIMIT` / `AGENT_DAILY_CHAT_LIMIT` | Agents page | no | Optional site-wide daily caps (defaults 30 / 300). Cost control |
| `CONSOLE_ALLOW_DEV` | local dev only | no | `1` shows the Agents page under `netlify dev`. Never needed in production |
| `MEALDB_BASE_URL`, `GITHUB_API_URL`, `GITHUB_WEB_URL`, `ANTHROPIC_BASE_URL` | tests only | no | Point at local mocks. `MEALDB_BASE_URL` is honoured only in the `dev` context, and `GITHUB_API_URL` must be https outside `dev`. **Leave all four unset on Netlify** |

`URL`, `DEPLOY_PRIME_URL` and the deploy context are provided by Netlify. Secret values belong only in Netlify's environment variables. They are never committed, never sent to the browser, and never logged.

## Troubleshooting: "Sign-in isn't set up yet"

The home page shows this when `GET /api/config` answers **503 `config_missing`**. Before replying, the function checks the Supabase settings it received with its deploy:
- `SUPABASE_URL` is a bare `https://` URL;
- `SUPABASE_PUBLISHABLE_KEY` starts with `sb_publishable_`;
- no Supabase secret or service-role variable exists.

Netlify gives a deploy's functions the variables from the time it was built. Changing a variable affects only **new** deploys, and only if they succeed. If a newer build fails, Netlify keeps serving the last successful deploy, which may have been built before the variables existed.

1. **Deploys** list: is the newest deploy *Published* or *Failed*? Open its log.
   - Since this fix, `npm run build` starts with `check-env`. It prints the exact problem by variable name (never the value) and fails a production build.
   - A healthy log shows `check-env: Supabase settings OK` and `_headers: CSP connect-src 'self' https://<project-ref>.supabase.co`.
2. **Don't flag the two Supabase variables as "Contains secret values".** They are public by design: the publishable key is served by `/api/config`, and the URL goes into the CSP. Netlify secret scanning fails any build whose output contains a flagged value, and `public/_headers` must contain the Supabase origin. The flag can't be removed, so if one is flagged, delete the variable and create it again without the flag.
3. **Values:** paste them bare, with no quotes or spaces. Use `https://<project-ref>.supabase.co` and the `sb_publishable_…` key, not the legacy `anon` JWT. Set the same value for all deploy contexts (the Free plan has no variable scopes, D4).
4. **Variables that must not exist:** anything named `*SERVICE_ROLE*`, `*SUPABASE_SECRET*`, `*SB_SECRET*` or `*JWT_SECRET*`, or any value starting with `sb_secret_`. A Netlify-Supabase integration can create these. If one exists, the functions refuse to start (D9).
5. Trigger a new deploy, then check that `https://sof-foodai.netlify.app/api/config` returns 200. Reload the app once so the service worker picks up the new deploy.

## Repository map

```
public/                  static PWA: pages, css/, js/, icons/, manifest, sw.js, vendor/supabase-js (pinned bundle)
netlify/functions/       meals, config, agents, agent-chat, jobs-create, jobs-status, jobs-run-background, proposals
netlify/functions/_lib/  auth, http, mealdb, matching, models, agents, allowlist, diff, github, blobs, usage, claude, jobs
scripts/                 build, build-agents-manifest, build-headers, vendor-supabase, generate-icons, scan-secrets
supabase/migrations/     profiles + RLS (applied by the lead)
tests/unit/              Vitest     tests/e2e/   Playwright (node:test)     tests/helpers/  mocks     tests/fixtures/
.claude/agents|skills/   the 13 agents and 27 skills     knowledge/   per-agent docs + tested examples
```

## Rules that keep it safe

- Agents propose, humans approve. Agent changes reach `main` only through **Approve** on the Agents page.
- The Agents page **cannot** change these paths (server-enforced, matched case-insensitively): `.claude/**`, `netlify/**`, `netlify.toml`, `package*.json`, `scripts/**`, `.github/**`, `tests/helpers/**`, `vitest.config.*`, `**/.env*`, `public/sw.js` and any other `public/*.{js,mjs,cjs}`, `public/manifest.webmanifest`, `public/_headers`, `public/_redirects`, `public/js/matching.js`, `public/js/ui.js`, `public/js/app-shell.js`, `public/css/**`, `supabase/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**`.
- Roles live only in `public.profiles` and are changed only by the lead in SQL (D8, D10).
