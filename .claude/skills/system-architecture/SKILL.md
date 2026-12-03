---
name: system-architecture
description: "FoodAI system design: static PWA + Netlify Functions + Netlify Blobs, module boundaries, API contracts and decision records. Use when designing features, reviewing structure, or checking a change against docs/."
---
# System architecture

## Fixed decisions (docs/decisions.md)
- D1: PWA on Netlify. Static front end + Netlify Functions (Claude, GitHub, TheMealDB proxy). **No other servers.**
- D2: TheMealDB is the only recipe source. D3: Approve commits straight to `main`. D4: Netlify Free plan. D5: fine-grained PAT.

## Layout (docs/03 §3.4)
```
public/                 static site (publish dir): index, recipe, console, manifest, sw.js
netlify/functions/      meals, auth-login/logout, agents, agent-chat (stream), jobs-create,
                        jobs-run (background), jobs-status, proposals; _lib/ shared code
scripts/build-agents-manifest.mjs   .claude/agents → netlify/functions/_generated/agents.json
```

## Contracts
- Browser → only same-origin `/api/*` (CSP `connect-src 'self'`).
- `/api/meals/*` returns `{ meals: Meal[] }` or `{ error: code }`. It never forwards raw upstream bodies.
- Console API: docs/04 §4.7. Job and proposal records: docs/03 §3.6.

## Principles
- Pure logic (matching, allow-list, diff, session signing) lives in `_lib/` and is unit-tested.
- Functions stay thin: validate → authorize → act → typed response.
- Fit the limits: sync/stream 60 s, background 15 min with a 256 KB request, Blobs keys ≤ 600 bytes.
- Record each new architectural decision as a row in docs/decisions.md (lead approval required).
