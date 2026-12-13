# FoodAI API contracts

**Sources:** `docs/03-netlify-architecture.md` §3.3–3.8, `docs/04-agent-console.md`, `docs/07-authentication-and-roles.md`, `docs/decisions.md` (D7–D11). Schemas and the access-matrix check: `../examples/`.

## Rules for every endpoint
- JSON in, JSON out (except chat: `text/event-stream`).
- Errors: `{ "error": "<code>" }` with a stable snake_case code and the right status. **Never echo upstream bodies, URLs, tokens or secrets.** Codes in use: `bad_request` 400, `unauthorized` 401, `forbidden` 403, `not_found` 404, `stale` 409, `rate_limited` 429, `daily_cap` 429, `config_missing` 500, `upstream_error` 502, `auth_unavailable` 503, `upstream_unavailable` 503, `upstream_timeout` 504.
- Path IDs are validated before use: meal IDs `^\d{1,8}$`, job/proposal IDs UUID.
- Responses from protected endpoints carry `Cache-Control: private` (meals, while D11 holds) or `no-store` (console).

## Authentication (D7, D9)
- The browser signs in **directly with Supabase Auth** (supabase-js v2, `flowType: 'pkce'`). No FoodAI endpoint handles passwords, cookies or sessions. Sign-out is `supabase.auth.signOut()` in the browser.
- Protected requests send `Authorization: Bearer <access_token>` (the Supabase session's JWT). No cookie, no `X-Requested-With`.
- `netlify/functions/_lib/auth.ts` runs first in every protected function:
  1. header missing or not `Bearer <token>` → **401 `{ "error": "unauthorized" }`**;
  2. token invalid or expired (`getUser`, or `getClaims` on `meals`) → **401 `unauthorized`**;
  3. `select role from profiles where id = <sub>` with the user's token (RLS: own row only); no row, or role below what the route needs → **403 `{ "error": "forbidden" }`**;
  4. Supabase unreachable or `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` missing → **503 `auth_unavailable`** (fail closed).
- 401 means "sign in again" (the client refreshes once, then goes to `/auth/`). 403 means "signed in, not allowed"; the client never retries it.
- Roles: `user` | `super_admin`, read from `public.profiles` on every request, never cached, never taken from the token's metadata or from the request (D8).
- Console endpoints also return 404 outside the production deploy context, and state-changing ones check `Origin` / `Sec-Fetch-Site` (defence in depth).
- There is **no** Supabase secret key in FoodAI. Tests use mocks or a local Postgres.

## Access matrix (D9, D11)
| Route | Who | Check |
|---|---|---|
| `GET /api/config` | anyone | none |
| `GET /api/meals/*` | any signed-in user (`user`, `super_admin`) | `requireUser` |
| `GET /api/agents`, `POST /api/agents/:name/chat` | `super_admin` | `requireRole('super_admin')` |
| `POST /api/jobs`, `GET /api/jobs/:id` | `super_admin` | `requireRole('super_admin')` |
| `GET /api/proposals/:id`, `POST …/approve`, `POST …/reject` | `super_admin` | `requireRole('super_admin')` |
| `POST /api/internal/jobs-run` | our own `jobs-create` only | `x-job-secret` (`JOB_INVOKE_SECRET`) |

Checked by `decide()` and `ACCESS` in `../examples/02-contract-check.mjs`.

## Config (public)
| Request | Response |
|---|---|
| `GET /api/config` | 200 `{ "supabaseUrl": "https://<ref>.supabase.co", "supabasePublishableKey": "sb_publishable_…" }`, `Cache-Control: public, max-age=300`; 500 `config_missing` if either env var is unset |

Values come from env (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`), never from a file in `public/`, so an agent edit can't repoint the app to another project. Both values are public by design.

## Recipe API (signed-in users, D11; rate-limited `meals`)
| Request | Response |
|---|---|
| `GET /api/meals/search?s=` | `{ meals: Meal[] \| null }` |
| `GET /api/meals/filter?i= \| c= \| a=` | `{ meals: MealSummary[] \| null }` |
| `GET /api/meals/lookup?i=<digits>` | `{ meals: [Meal] \| null }` |
| `GET /api/meals/categories`, `list?type=c\|a\|i`, `random` | TheMealDB shape passed through, validated |

We pass TheMealDB's shape through **after validation** (D2), so front-end parsers work with fixtures captured from the real API. Every route returns 401/403 per the auth rules above before any upstream call.

## Console API (`super_admin`, bearer token)
| Request | Response |
|---|---|
| `GET /api/agents` | `[{ name, description, personality }]` |
| `POST /api/agents/:name/chat {messages}` | SSE stream of text deltas |
| `POST /api/jobs {agent, prompt}` | 202 `{ id }` |
| `GET /api/jobs/:id` | `Job` |
| `GET /api/proposals/:id` | `Proposal` |
| `POST /api/proposals/:id/approve` | 200 `{ status: "committed", commitSha }`; 409 `{ error: "stale" }` |
| `POST /api/proposals/:id/reject` | 200 `{ status: "rejected" }` |

Every console row can also return 401 `unauthorized`, 403 `forbidden`, 404 (outside production), 429 (`rate_limited` on chat, `daily_cap`). `POST /api/auth/login` and `/logout` are **removed** (D7). Records gain `job.userId` (who started it) and `proposal.decidedBy` (who approved or rejected), both the verified token `sub`.

## Proposal file paths
Writable: `public/`, `src/`, `docs/`, `tests/`, except `public/sw.js` and any other `.js`/`.mjs`/`.cjs` file directly in `public/` (a root-level script could be a service worker for scope `/`), `public/manifest.webmanifest`, `public/_headers`, `public/_redirects`, `public/js/matching.js`, `public/js/ui.js`, `public/js/app-shell.js`, `public/css/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**` and `tests/helpers/**`. `supabase/**` and `vitest.config.*` are never writable. The server matches the deny list case-insensitively; the schema `pattern` (no flags in JSON Schema) mirrors the lower-case names only. Never `.env*`, never `..`. At most 10 files. Mirrors `checkPath` in `knowledge/agent-console-engineer/examples/02-proposal-tool-loop.mjs` and the CLAUDE.md deny list; the approve function re-checks it server-side.

## State machines
```
Job:      queued → running → proposed → done
                      ↘ failed        (running → running allowed on retry, attempt+1)
Proposal: pending → approved → committed
             ↘ rejected   approved → stale (main moved / 422)   pending → stale
```
Terminal: job `done`/`failed`; proposal `committed`/`rejected`/`stale`. Every transition is a Blobs `onlyIfMatch` write.
