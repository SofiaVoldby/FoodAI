# 6. Build plan

> **Status: not started (design only).** Nothing in `public/`, `netlify/functions/` or `supabase/` exists yet. Last updated 2026-12-10 by software-architect (Vera). The project lead approves changes to this plan.

This plan turns the research (docs 01–05), the auth design (doc 03, doc [07](07-authentication-and-roles.md)) and decisions D1–D11 ([decisions.md](decisions.md)) into ordered phases. Each phase lists its tasks, an owner and a reviewer for each task, what can run in parallel, and an exit gate. A phase starts only when the phase before it has passed its gate, except where "Can start early" says otherwise.

## 6.1 How to read this plan

* **Owner** builds the task and ends with the handoff block. **Reviewer** is the second expert required by `CLAUDE.md` ("Every change gets a second expert's review"). The orchestrator (Juno) routes the work and runs tasks that don't depend on each other in parallel.
* **Lead** means the human project lead. Agents never create accounts, enter secrets, apply migrations, commit, push or deploy.
* Each exit gate includes the QA gate in [05](05-testing-and-accessibility.md) for the parts built in that phase.
* Test IDs (A1–A12, AP1–AP8, O1–O8, P1–P8, S1–S7) refer to doc 05. qa-engineer rewrites A1–A12 for bearer tokens and roles in phase 1.

## 6.2 Team (13 agents)

| Agent | Name | Main areas in this plan |
|---|---|---|
| `orchestrator` | Juno | Runs phases, routes handoffs, checks gates |
| `software-architect` | Vera | Contracts, decisions, doc alignment, structural reviews |
| `supabase-auth-engineer` | Iris | Supabase config checklist, `supabase/migrations/**`, `_lib/auth.ts`, `public/js/auth/**`, Google sign-in setup |
| `security-expert` | Argus | Threat model (doc 07), reviews of auth, functions and config |
| `netlify-engineer` | Nell | `netlify.toml`, env vars, rate-limit rules, Blobs, deploys |
| `mealdb-api-expert` | Basil | `/api/meals/*`, TheMealDB data, matching |
| `frontend-engineer` | Milo | Screens in `public/` |
| `pwa-mobile-expert` | Kit | Manifest, icons, `sw.js`, offline |
| `agent-console-engineer` | Rowan | Chat, jobs, proposals, approve → commit |
| `ux-designer-apple-hig` | Wren | Flows, states, copy |
| `ui-designer-apple-liquid-glass` | Sable | Visual design, tokens |
| `qa-engineer` | Quinn | Unit, E2E, a11y, device, security tests |
| `meta-agent` | Otto | Agent and skill files |

## 6.3 Phase overview

```
Phase 0  Accounts & config ──▶ Phase 1  Auth foundation ──┬─▶ Phase 2  Recipe app ──▶ Phase 3  PWA / offline ──┐
                                                          └─▶ Phase 4  Agent Console (super_admin) ────────────┴─▶ Phase 5  Hardening, QA gate, launch
```

Phases 2 and 4 both depend only on phase 1, so they can run at the same time if review capacity allows. Phase 3 needs the recipe screens from phase 2. Design work (Wren, Sable) for every phase can start in phase 0.

---

## Phase 0: Accounts and configuration

**Goal:** every external account and setting exists, so code in phase 1 runs against a real (development) Supabase project. Mostly human work, guided by checklists.

| # | Task | Owner | Reviewer |
|---|---|---|---|
| 0.1 | Write the Supabase project checklist (this list, step by step, with Dashboard paths and sources) | Iris | Argus |
| 0.2 | Create the Supabase project(s): one for development, one for production (⚠️ or one shared, see open item 9). Choose a region. Protect the Supabase account with MFA | Lead | Iris |
| 0.3 | **Signing keys:** enable asymmetric JWT signing keys (create a standby key, rotate) so `getClaims` verifies locally ([signing keys](https://supabase.com/docs/guides/auth/signing-keys)) | Lead (by 0.1 checklist) | Iris |
| 0.4 | **API keys:** create the publishable key (`sb_publishable_…`). Then disable the legacy `anon` and `service_role` keys: they *"stay valid until you disable them"* ([API keys](https://supabase.com/docs/guides/getting-started/api-keys)). Never copy any secret key out of the Dashboard (D9). ⚠️ Whether a new project has a default `sb_secret_…` key was not confirmed; if it does, leave it unused | Lead | Iris, Argus |
| 0.5 | **Auth settings:** email confirmation on; anonymous sign-ins off (anonymous users get the `authenticated` role, [RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)); minimum password length (⚠️ value to be set by Argus); access token expiry left at the 1 h default ([sessions](https://supabase.com/docs/guides/auth/sessions)) | Lead | Iris, Argus |
| 0.6 | **URL configuration:** Site URL = production URL; Redirect URLs = exact `https://<prod-site>/auth/callback` and `https://<prod-site>/auth/reset`, plus `http://localhost:8888/**`. **No `*.netlify.app` wildcard** ([redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls); doc 03 §3.7) | Lead | Iris, Argus |
| 0.7 | **Email templates:** sign-up confirmation and reset links use `{{ .TokenHash }}` → `/auth/confirm` ([passwords](https://supabase.com/docs/guides/auth/passwords)). Copy by Wren | Lead (templates by Iris + Wren) | Argus |
| 0.8 | **Google:** in Google Cloud, create the OAuth consent screen and a *Web application* client. Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback`. Enter the client ID and secret **only** in Supabase → Auth → Providers → Google ([Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)). Protect the Google account with MFA | Lead (by Iris's steps) | Argus |
| 0.9 | **Netlify env:** add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (all contexts, not secret). Don't create `CONSOLE_PASSWORD_HASH` or `SESSION_SECRET`. `MEALDB_API_KEY=1` outside production for now | Lead (by Nell's list) | Argus |
| 0.10 | **Spike: Supabase per-IP limit on `getUser`.** From a Netlify Function in a Deploy Preview, against the dev project, call `getUser(token)` 35 times within 5 minutes and record whether Supabase returns 429. The result decides proposed **P1** ([decisions.md](decisions.md)) | Iris + Nell | Vera, Argus |
| 0.11 | **Spike: supabase-js in the browser without a bundler.** Find a pinned ES-module build of supabase-js v2 that can be vendored into `public/vendor/supabase-js/`. Confirm `getClaims(token)` accepts a token argument in that version. ⚠️ If no single-file ESM build exists, the fallback is a one-off, human-run, pinned vendoring script in `scripts/` (not a runtime bundler); Vera approves it | Iris + Milo | Vera |
| 0.12 | **Design start:** auth flow states and copy (Wren); auth screens and the Google button per [Google branding guidelines](https://developers.google.com/identity/branding-guidelines) (Sable) | Wren, Sable | each other |

**Parallel:** 0.1 first. Then 0.2–0.9 in order (human, one sitting). 0.10, 0.11 and 0.12 run in parallel with each other once 0.3 and 0.9 are done (0.12 can start immediately).

**Exit gate:**
* Iris's checklist is completed and signed off by the lead; Argus has reviewed the settings.
* The lead has decided P1 (accepted or dropped) based on the 0.10 result.
* The supabase-js vendoring approach (0.11) is approved by Vera.
* No Supabase secret key exists in Netlify, the repo or any CI system (Argus checks).

---

## Phase 1: Auth foundation

**Goal:** a user can sign up, confirm, sign in (password or Google), reset a password and sign out, and every function can tell who is calling and with which role.

| # | Task | Owner | Reviewer |
|---|---|---|---|
| 1.1 | Migration `supabase/migrations/0001_profiles.sql`: `public.profiles` (D8 columns and check), `after insert on auth.users` trigger function (`security definer set search_path = ''`, always `role = 'user'`, ignores metadata), RLS enabled, the one `select` policy, `revoke insert, update, delete … from anon, authenticated`, and the `before update` guard trigger | Iris | Argus |
| 1.2 | SQL policy tests against a local Postgres (⚠️ Supabase CLI local stack or plain Postgres with stubbed `auth` schema; Iris picks): own row readable; other rows not; `anon` reads nothing; `authenticated` can't insert, update `role` or delete; trigger ignores a `role` in metadata; sign-up still works if metadata is odd ("If the trigger fails, it could block signups", [managing user data](https://supabase.com/docs/guides/auth/managing-user-data)) | Iris + Quinn | Argus |
| 1.3 | Lead applies 0001 to the dev project (Supabase CLI or SQL Editor) and runs the 1.2 checks there | Lead | Iris |
| 1.4 | `netlify/functions/_lib/auth.ts` (`parseBearer`, `requireUser`, `requireRole`, fail-closed `503 auth_unavailable`), per doc 03 §3.4 and P1 if accepted. Unit tests with a mocked Supabase client for the full 401/403/503 matrix | Iris | Argus, Vera (structure) |
| 1.5 | `netlify/functions/config.mts`: `GET /api/config` → `{ supabaseUrl, supabasePublishableKey }`, `500 config_missing` if unset | Iris | Argus |
| 1.6 | Vendor the pinned supabase-js into `public/vendor/supabase-js/` (approach from 0.11) | Iris | Argus |
| 1.7 | `public/js/auth/**`: `client.js` (fetch `/api/config`, `createClient(url, key, { auth: { flowType: 'pkce' } })`), `authFetch()` (adds the bearer token, refreshes once on 401, then sends the user to `/auth/`), callback, confirm (`verifyOtp`, same-origin `next` only), reset and sign-out logic | Iris | Argus |
| 1.8 | Auth screens `public/auth/index.html`, `callback/`, `confirm/`, `reset/` from Wren's flows and Sable's design; enumeration-safe copy ("If an account exists, we sent a link") | Milo | Wren, Sable |
| 1.9 | `netlify.toml`: CSP `connect-src 'self' https://<project-ref>.supabase.co`; headers for `/auth/*`. Human-applied (deny-listed path) | Nell | Argus |
| 1.10 | Tests: unit (1.4, 1.5); E2E for sign-up, confirm, sign-in, Google redirect start, callback, reset, sign-out with `page.route` mocks for `*.supabase.co`; axe on every auth state; rewrite A1–A12 for bearer + roles | Quinn | Iris |
| 1.11 | Check docs 03, 04, 07 and this plan against what was built | Vera | Argus |

**Parallel:** 1.1 → 1.2 → 1.3 run in order. In parallel with that track: 1.4 + 1.5 (Iris, after 1.1 fixes the table shape), 1.6, and 1.8 (Milo, from 0.12 designs, against mocks). 1.7 needs 1.5 and 1.6. 1.9 any time. 1.10 follows each piece. 1.11 last.

**Exit gate:**
* Migration applied to the dev project; SQL policy tests pass locally and the manual checks pass on the dev project.
* `_lib/auth.ts` tests: no header → 401, bad/expired token → 401, no profile row → 403, `user` on an admin route → 403, Supabase down → 503, `super_admin` → allowed.
* Every auth flow works on `netlify dev` (localhost:8888) against the dev project, including Google.
* axe: zero serious/critical violations on auth screens; keyboard-only pass.
* Argus has signed off the migration, `_lib/auth.ts` and the client auth code.

---

## Phase 2: Recipe app

**Goal:** a signed-in user searches by ingredient, name or category and opens a recipe (docs 01, 05).

| # | Task | Owner | Reviewer |
|---|---|---|---|
| 2.1 | **Decide first:** batch lookup endpoint `/api/meals/lookup?ids=…` (open item 3) | Vera + Basil (lead approves) | Argus |
| 2.2 | `netlify/functions/meals.mts`: allow-listed routes (doc 03 §3.3), `requireUser` first (D11), rate-limit rule 1 (`meals`, 60 / 60 s), `Cache-Control: private` on success, `no-store` on errors, typed error codes | Basil | Argus |
| 2.3 | `_lib/mealdb.ts`, normalise and match logic (pure, unit-tested) | Basil | Vera (structure) |
| 2.4 | Recipe screens: search, pantry chips, results grid, recipe page with Have/Missing badges, all view states; every `/api/*` call through `authFetch()` | Milo | Wren, Sable |
| 2.5 | Design tokens and recipe visuals | Sable | Wren |
| 2.6 | Tests: recipe search and failure tests (doc 05 §5.3) plus 401 handling (expired session mid-search sends the user to sign-in and back) | Quinn | Basil, Milo |

**Parallel:** 2.1 first (short). Then 2.2/2.3 (Basil) ‖ 2.4 (Milo, against mocked `/api`) ‖ 2.5 (Sable). 2.6 follows each piece.
**Can start early:** 2.3 (pure logic) and 2.5 during phase 1.

**Exit gate:** doc 05 §5.3 passes; a request without a token gets 401 from every `/api/meals/*` route; no TheMealDB key or upstream body appears in responses; axe clean; Wren and Sable sign-off.

---

## Phase 3: PWA and offline

**Goal:** installable app, offline viewing of opened and saved recipes (doc 02).

| # | Task | Owner | Reviewer |
|---|---|---|---|
| 3.1 | Manifest, icons, screenshots | Kit | Sable |
| 3.2 | `public/sw.js` (human-reviewed; agent-console deny-listed): never cache cross-origin Supabase calls; `/api/agents*`, `/api/jobs*`, `/api/proposals*` network-only; `/api/config` may be cached; recipe caches per doc 02. Decide what sign-out does to recipe caches (open item 12) | Kit | Argus, Wren |
| 3.3 | Offline and update UI states | Milo | Wren |
| 3.4 | Tests O1–O8 (Playwright), P1–P8 (real devices) | Quinn | Kit |

**Parallel:** 3.1 ‖ 3.2 ‖ 3.3; 3.4 after.
**Exit gate:** O1–O8 and P1–P8 pass; no response with an `Authorization` header in its request is stored for console routes; Argus has reviewed `sw.js`.

---

## Phase 4: Agent Console behind `super_admin`

**Goal:** a `super_admin` lists agents, chats, starts proposal jobs and approves commits (doc 04). Every other signed-in user gets 403 from every console function.

| # | Task | Owner | Reviewer |
|---|---|---|---|
| 4.1 | `scripts/build-agents-manifest.mjs` (reads `personality:`, D6) and the decision on agent knowledge in console prompts (open item 4) | Rowan + Otto | Vera |
| 4.2 | `agents.mts`, `agent-chat.mts` (streaming, rate-limit rule 2 `agent-chat` 10 / 60 s), `jobs-create.mts`, `jobs-run.mts` (background, `x-job-secret`), `jobs-status.mts`, `proposals.mts`. Each: `404` outside production → `requireRole('super_admin')` → `Origin`/`Sec-Fetch-Site` on POSTs → per-user and daily Blobs caps. Records store `userId` / `decidedBy` | Rowan | Argus |
| 4.3 | `_lib/allowlist.ts` with the extended deny list: `supabase/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**`, `public/*.{js,mjs,cjs}` (no new root-scope service worker) (plus the existing entries), all case-insensitive | Rowan | Argus |
| 4.4 | `_lib/github.ts` atomic commit flow (doc 04 §4.5.3), against a **sandbox repo** for tests | Rowan | Argus |
| 4.5 | Console screens `public/console/index.html` (shown only when the profile role is `super_admin`; UX only) and `public/js/console/**` logic | Milo (screens), Rowan (logic) | Wren, Sable / Argus |
| 4.6 | Netlify: `JOB_INVOKE_SECRET`, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` in production context only; Blobs stores `agent-jobs`, `proposals`, `usage` | Lead (by Nell's list) | Argus |
| 4.7 | Tests: A1–A12 (bearer + roles, incl. `user` → 403 on every console route), AP1–AP8 (sandbox repo only), path table incl. new deny entries, S1–S7 | Quinn | Rowan |

**Parallel:** 4.1 ‖ 4.3 ‖ 4.4 ‖ 4.5 (screens against mocks). 4.2 needs 4.3 and 4.4. 4.7 follows.
**Exit gate:** all console tests pass; a `user`-role token gets 403 from every console endpoint and a missing token gets 401; Argus signs off functions, allow-list and config.

---

## Phase 5: Hardening, QA gate and launch

**Goal:** production is safe to open to the public.

| # | Task | Owner | Reviewer |
|---|---|---|---|
| 5.1 | **Custom SMTP** in Supabase (Auth → Emails → SMTP). The built-in provider sends *"2 emails per hour … on every plan"* ([rate limits](https://supabase.com/docs/guides/auth/rate-limits)). Disable link tracking ([production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)). Credentials only in the Supabase Dashboard | Lead (provider choice: open item 10) | Iris, Argus |
| 5.2 | Review Supabase Auth rate limits (e.g. `/auth/v1/token` 150 / 5 min per IP) and decide on CAPTCHA (open item 11) | Argus | Iris |
| 5.3 | Walk the Supabase [production checklist](https://supabase.com/docs/guides/deployment/going-into-prod) and [security overview](https://supabase.com/docs/guides/security/product-security); MFA on Supabase, GitHub, Netlify, Google and Anthropic accounts | Iris (checklist), Lead | Argus |
| 5.4 | **Resolve the blocking build-secrets item** (open item 1) and confirm tests never run in a build that holds secrets (open item 2) | Argus + Nell (lead decides) | Vera |
| 5.5 | **Buy the TheMealDB supporter key**; set `MEALDB_API_KEY` (secret, production) and `MEALDB_TIER`; smoke-test | Lead | Basil |
| 5.6 | Production Supabase: apply migration 0001; set URL configuration and Google redirect for the production domain | Lead | Iris |
| 5.7 | **Bootstrap the first `super_admin` (D10)** on production: (1) lead signs up in the production app and confirms the email; (2) Supabase Dashboard → Authentication → Users → copy the user id; (3) SQL Editor: `update public.profiles set role = 'super_admin', role_updated_at = now() where id = '<uuid>';` then `select id, role, role_updated_at from public.profiles where id = '<uuid>';`; (4) confirm MFA on the lead's Supabase and GitHub accounts. Then check that a second, ordinary test account gets 403 on `/api/agents` | Lead | Iris, Argus |
| 5.8 | Full QA gate (doc 05 §5.8): unit → E2E + axe → secret scan of `public/` (no secret values; the publishable key is allowed) → manual device and screen-reader passes | Quinn | owners of each area |
| 5.9 | Final doc alignment (01–07, decisions, README) | Vera | Argus |
| 5.10 | Launch: the lead pushes to `main` (or approves through the console once it is live) | Lead | — |

**Parallel:** 5.1 ‖ 5.2 ‖ 5.3 ‖ 5.4 ‖ 5.5. 5.6 → 5.7. 5.8 after all of these. 5.9 ‖ 5.8. 5.10 last.
**Exit gate:** every ⚠️ item marked **blocking** below is closed; QA gate green; Argus's final review done; the lead signs off.

---

## 6.4 Open items

| # | Item | Blocking? | Owner → decides |
|---|---|---|---|
| 1 | ⚠️ **Build secrets vs agent-editable code.** The Free plan has no env var scopes (D4), so secrets are visible to builds. The console may write `src/**` and `tests/**`. If any build step imports or runs those paths, agent-written code runs with `ANTHROPIC_API_KEY` and `GITHUB_TOKEN` in reach. Options (not decided): remove `src/` and `tests/` from the write allow-list; guarantee the Netlify build never executes them; or move to Pro for scopes. The allow-list is unchanged in this task except for the auth/console/vendor additions | **Yes, before launch** | Argus + Nell → lead |
| 2 | ⚠️ **Tests must not run in a build that holds secrets.** The Netlify build command must not run `npm test` or Playwright. Run tests in CI without production secrets; Supabase tests use mocks or a local Postgres (D9: no secret key in tests) | **Yes, before launch** | Quinn + Nell → lead |
| 3 | ⚠️ **Batch lookup endpoint `/api/meals/lookup?ids=…`.** Results pages look up 12 meals at concurrency 4. With D11 each lookup is a separate function call with its own token check and profile read, and 5 result pages use the whole `meals` rule (60/min). A batch route (≤ 12 numeric ids, one auth check, server fan-out with 8 s upstream timeouts, well inside 60 s) cuts that to one call. Cost: per-recipe caching in the service worker needs a rethink. Vera recommends adding it | Decide at the start of phase 2 | Vera + Basil → lead |
| 4 | ⚠️ **Agent knowledge in the console's prompts.** Console jobs use the agent's system prompt from the manifest. Should they also get the agent's skills and `knowledge/<agent>/` notes? Trade-off: answer quality vs prompt size, cost and the 60 s chat limit | Decide in phase 4 | Rowan + Otto → lead |
| 5 | ⚠️ **P1: `getUser` and Supabase's 30 / 5 min per-IP limit** on `/auth/v1/user`. Spike 0.10 measures it | Decide in phase 0 | Iris + Nell → lead |
| 6 | ⚠️ Netlify function egress IPs are not documented in the pages we read; assume they share one Supabase bucket | No | Nell |
| 7 | ⚠️ `getClaims(token)` with a token argument is not shown in the JS reference (only `getClaims()`); confirm in the pinned version (spike 0.11) | Phase 0 | Iris |
| 8 | ⚠️ **Account deletion.** With no secret key, the app can't delete Supabase users. Deletion is a lead action in the Dashboard (`profiles` rows cascade). Needs a user-facing process and privacy copy | Before public launch | Argus + Wren → lead |
| 9 | ⚠️ **Deploy Previews and Supabase.** No `netlify.app` wildcard means Google and email links don't return to previews. Decide whether previews share the dev project (password sign-in only) or get no auth | Phase 1 | Argus + Nell → lead |
| 10 | ⚠️ **SMTP provider** choice (another third party; credentials stay in Supabase only) | Before launch | Iris → lead |
| 11 | ⚠️ **CAPTCHA** on sign-up/sign-in/reset ([production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)). Adds a third party and CSP entries | Phase 5 | Argus → lead |
| 12 | ⚠️ **Offline vs signed-out.** With D11, should cached recipes stay viewable after sign-out or token expiry? Shared-device privacy vs offline value | Phase 3 | Kit + Wren + Argus |
| 13 | ⚠️ **Supabase plan.** *"We may pause applications on the Free Plan that exhibit low activity in a 7-day period"*; Free plan backups aren't downloadable ([production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)). A paused project means nobody can sign in | Before launch | Lead |
| 14 | ⚠️ **Google OAuth consent screen** publishing and verification requirements for external users were not researched | Phase 0 | Iris |
| 15 | ⚠️ **Google avatars** (`img-src https://lh3.googleusercontent.com`) only if shown | No | Sable + Argus |
| 16 | ⚠️ **D11 may flip** to public browsing. Keep the one `requireUser` call in `meals.mts` and the `Cache-Control: private` switch as the only places to change | No | Lead |

## 6.5 Not in this plan

Native app wrappers, other recipe sources (D2), PR-based approval (D3), Netlify Pro features (D4), GitHub App auth (D5), multi-tenant roles beyond `user`/`super_admin`.
