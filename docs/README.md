# What Can I Cook? — Research and planning docs

**What Can I Cook?** is a mobile-friendly Progressive Web App deployed on Netlify. Users enter an ingredient they already have, browse matching recipes, and open a recipe to see its ingredients, measurements and instructions. They can also search by meal name or browse by category. Recipe data comes from [TheMealDB](https://www.themealdb.com/). Users sign in with **Supabase Auth** (email + password, or Google). An **Agent Console**, open only to the `super_admin` role, lets the team chat with the project's Claude agents and approve agent-proposed code changes.

These docs are the shared context for the expert agents we build next. Each file cites the official sources it relies on and flags (⚠️) anything those docs leave unclear.

| # | Topic | File |
|---|---|---|
| 1 | Use case and recipe matching: TheMealDB endpoints, free vs premium tier, MVP, have/missing ingredients, empty results and errors | [01-use-case-and-recipe-matching.md](01-use-case-and-recipe-matching.md) |
| 2 | PWA installation: manifest, icons, service worker, HTTPS, install on iPhone and Android, offline use, when to use a native wrapper | [02-pwa-installation.md](02-pwa-installation.md) |
| 3 | Netlify architecture: static site + Functions, recipe proxy decision, function time limits, env vars, Netlify Blobs, rate limits | [03-netlify-architecture.md](03-netlify-architecture.md) |
| 4 | Agent Console: agent listing, Claude chat, change proposals and diffs, approval → GitHub commit → redeploy, security, long jobs | [04-agent-console.md](04-agent-console.md) |
| 5 | Testing and accessibility: search, failure, install, offline and console tests; keyboard, screen reader, contrast, live regions | [05-testing-and-accessibility.md](05-testing-and-accessibility.md) |
| 6 | Build plan: phases 0–5 (accounts and config, auth foundation, recipe app, PWA, Agent Console, hardening and launch), owners, reviewers, parallel work, exit gates, open ⚠️ items | [06-build-plan.md](06-build-plan.md) |
| 7 | Authentication and roles: Supabase Auth flows, `public.profiles` and RLS, bearer-token checks, `super_admin` bootstrap, threat model | [07-authentication-and-roles.md](07-authentication-and-roles.md) |

**Decisions:** [decisions.md](decisions.md) · **Team:** [expert-roster.md](expert-roster.md) and [agent-brains.md](agent-brains.md) (models, names, personalities) (agents live in `.claude/agents/`, skills in `.claude/skills/`, per-agent knowledge in [`knowledge/`](../knowledge/README.md); see the root `CLAUDE.md`) lists the 13 expert agents that will design, build, test and deploy the app and run its Agent Console, and shows which skills they share.

## Key decisions at a glance

1. **All TheMealDB calls go through a Netlify Function** (`/api/meals/*`). The API key is part of the URL path, the free key `1` is for development and educational use only, and a public launch needs the £10 supporter key. Doc 01, doc 03.
2. **The free tier filters by one ingredient only** (multi-ingredient is premium, V2). The app ranks results and shows have/missing badges itself, after looking up each recipe. Doc 01.
3. **Installable PWA:** manifest (name, 192 and 512 icons, `start_url`, `display`), HTTPS, plus a service worker for offline viewing of recipes the user opened or saved. A native wrapper is needed only for app-store distribution. Doc 02.
4. **Agent chat uses a streaming function (60 s limit). Change proposals use a background function (15 min limit)**, with job status and proposals stored in Netlify Blobs (strong consistency) and polled by the UI. Doc 03, doc 04.
5. **Nothing is committed without a human clicking Approve.** The server re-checks the path allow-list, then commits atomically with a fine-grained PAT limited to this repo (Contents: read/write). The push to `main` triggers the Netlify deploy. Doc 04.
6. **Supabase Auth, checked on the server.** The browser signs in with Supabase and sends `Authorization: Bearer <token>`. Every protected function verifies the token and reads the role from `public.profiles` on every request. No Supabase secret key exists in FoodAI. Doc 03, doc 07.

## Decisions taken (see [decisions.md](decisions.md))

* **D2:** TheMealDB is the only recipe data source. No other recipe APIs for now.
* **D3:** Approve in the Agent Console commits straight to `main`. No PRs.
* **D4:** Stay on the Netlify Free plan: 2 rate-limit rules, and no env var scopes.
* **D5:** GitHub access uses a fine-grained personal access token limited to this repo.
* **D6:** Agent personality is a custom `personality:` frontmatter field.
* **D7:** Identity is Supabase Auth: email + password and "Continue with Google", supabase-js with PKCE. Amends D1 (Supabase allowed as an external service; still no servers of our own). Replaces the console password gate.
* **D8:** Roles (`user`, `super_admin`) live only in `public.profiles`, created by a sign-up trigger as `user`, protected by RLS and revoked write grants. Never in user metadata.
* **D9:** Every protected function checks the bearer token **and** the role on every request (`_lib/auth.ts`). Recipes: any signed-in user. Agents, jobs, proposals: `super_admin` only. `/api/config`: public. Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` exist; no Supabase secret key.
* **D10:** The first `super_admin` is set by the lead in the Supabase Dashboard SQL Editor. No app path can change a role.
* **D11:** Recipe features require a signed-in account (⚠️ may be relaxed to public browsing later).
* **Proposed, not accepted:** P1, choose `getUser` or `getClaims` per endpoint because of a Supabase Auth per-IP limit (see [decisions.md](decisions.md)).

## Still open (⚠️)

* TheMealDB doesn't publish its **rate limit**, its **CORS** headers, or which free endpoints are capped at **100 items**. Doc 01.
* We don't know how Netlify's **AI Gateway** auto-injected provider env vars interact with our own `ANTHROPIC_API_KEY`. Doc 03.
* When to buy the TheMealDB **supporter key** (required before a public launch). Doc 01, planned in doc 06 phase 5.
* Whether server-side `getUser()` calls count against Supabase's 30 / 5 min per-IP limit (proposed P1). Doc 03 §3.8, doc 06.
* Agent-editable `src/` and `tests/` could run during a build that can read secrets (Free plan has no env scopes). **Blocking before launch.** Doc 06.
* The full list of open items for the build is in [06-build-plan.md](06-build-plan.md#64-open-items).

## How this research was done

* Sources were read on 2026-12-03 from themealdb.com, developer.mozilla.org, docs.netlify.com, platform.claude.com, docs.github.com and w3.org. Supabase and Google identity docs were read on 2026-12-10 (supabase.com, developers.google.com).
* This session's network policy blocked direct requests to those hosts, so pages were fetched through a web-scraping service.
* TheMealDB API responses marked **(observed)** come from live calls with the test key. Because of the scraping service, HTTP response headers (including CORS) could not be inspected.
