---
name: netlify-functions
description: "Netlify Functions for FoodAI: handler shape, routing, streaming (60 s) and background (15 min) modes, payload limits, retries and config. Use when writing, configuring or reviewing a function in netlify/functions/."
---
# Netlify Functions

Source: https://docs.netlify.com/build/functions/ (configuration, api, background-functions). Details in docs/03 §3.2.

| Mode | How | Limit |
|---|---|---|
| Sync | default | **60 s**, 6 MB buffered payload |
| Streaming | return `new Response(readableStream)` | **60 s**, 20 MB |
| Background | `config.background: true` → client gets `202` | **15 min**, request ≤ **256 KB**, no response body |
| Scheduled | `config.schedule` | 30 s |

- Routing: `config.path` (URLPattern, `:param` → `context.params`). With a custom path the default `/.netlify/functions/<name>` URL is gone. Restrict `config.method`.
- Auth (D9): every protected function calls `requireUser(req)` or `requireRole(req, 'super_admin')` from `_lib/auth.ts` as its first step (auth-sessions skill). No auth cookies are set; the browser sends a bearer token.
- `context`: `cookies`, `deploy.context`, `ip`, `params`, `requestId`, `site`, `waitUntil()`.
- **Background retries:** on error a background function retries after 1 min, then 2 min. Make it idempotent: read the job state first and exit if already done.
- Pass only IDs to background functions (payload ≤ 256 KB). Keep data in Blobs.
- Rate limits go in `config.rateLimit` (not netlify.toml); a `path` is required. The Free plan allows 2 rules (D4).
- Keep the SDK timeout below the function limit, e.g. Claude client `timeout: 50_000` in a 60 s function.
- Env vars from `netlify.toml` are **not** visible to functions.
