---
name: system-architecture
description: "FoodAI system design: static PWA + Netlify Functions + Netlify Blobs, module boundaries, API contracts and decision records. Use when designing features, reviewing structure, or checking a change against docs/."
---
# System architecture

## Fixed decisions (docs/decisions.md)
- D1: PWA on Netlify. Static front end + Netlify Functions (Claude, GitHub, TheMealDB proxy). **No other servers.**
- D2: TheMealDB is the only recipe source. D3: Approve commits straight to `main`. D4: Netlify Free plan. D5: fine-grained PAT. D6: `personality:` field.
- D7: identity is Supabase Auth (email+password, Google); Supabase is an allowed external service (Auth + Postgres for `public.profiles` only). Replaces the console password gate. D8: roles live only in `public.profiles`. D9: every protected function checks token and role on every request (`_lib/auth.ts`). D10: first `super_admin` is granted by the lead in the Supabase SQL editor. D11: recipe features need a signed-in user.

## Layout (docs/03 §3.4)
```
public/                 static site (publish dir): index, recipe, console, manifest, sw.js
netlify/functions/      config, meals, agents, agent-chat (stream), jobs-create,
                        jobs-run (background), jobs-status, proposals;
                        _lib/ shared code (auth.ts: requireUser, requireRole)
supabase/migrations/    SQL for public.profiles + RLS (applied by the lead; to be built)
scripts/build-agents-manifest.mjs   .claude/agents → netlify/functions/_generated/agents.json
```

## Contracts
- Browser → same-origin `/api/*` plus the Supabase project URL for Auth only (CSP `connect-src 'self' https://<project-ref>.supabase.co`). Protected calls send `Authorization: Bearer <access_token>`.
- `/api/meals/*` returns `{ meals: Meal[] }` or `{ error: code }`. It never forwards raw upstream bodies.
- Console API: docs/04 §4.7. Job and proposal records: docs/03 §3.6.

## Principles
- Pure logic (matching, allow-list, diff, token and role checks) lives in `_lib/` and is unit-tested.
- Functions stay thin: validate → authorize → act → typed response.
- Fit the limits: sync/stream 60 s, background 15 min with a 256 KB request, Blobs keys ≤ 600 bytes.
- Record each new architectural decision as a row in docs/decisions.md (lead approval required).
