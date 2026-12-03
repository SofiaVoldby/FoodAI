# FoodAI API contracts

**Sources:** `docs/03-netlify-architecture.md` §3.3–3.7, `docs/04-agent-console.md`, `docs/decisions.md`. Schemas: `../examples/contracts/`.

## Rules for every endpoint
- JSON in, JSON out (except chat: `text/event-stream`).
- Errors: `{ "error": "<code>" }` with a stable snake_case code and the right status. **Never echo upstream bodies, URLs or secrets.** Codes in use: `bad_request` 400, `unauthorized` 401, `forbidden` 403, `not_found` 404, `rate_limited` 429, `daily_cap` 429, `upstream_error` 502, `upstream_unavailable` 503, `upstream_timeout` 504, `stale` 409.
- Path IDs are validated before use: meal IDs `^\d{1,8}$`, job/proposal IDs UUID.
- Console endpoints: session cookie required; state-changing ones also pass the CSRF check.

## Public recipe API (no auth, rate-limited `meals`)
| Request | Response |
|---|---|
| `GET /api/meals/search?s=` | `{ meals: Meal[] \| null }` |
| `GET /api/meals/filter?i= \| c= \| a=` | `{ meals: MealSummary[] \| null }` |
| `GET /api/meals/lookup?i=<digits>` | `{ meals: [Meal] \| null }` |
| `GET /api/meals/categories`, `list?type=c\|a\|i`, `random` | TheMealDB shape passed through, validated |

We pass TheMealDB's shape through **after validation** (D2), so front-end parsers work with fixtures captured from the real API.

## Console API (auth)
| Request | Response |
|---|---|
| `POST /api/auth/login {password}` | 204 + `Set-Cookie: __Host-…`; 401 / 429 |
| `GET /api/agents` | `[{ name, description, personality }]` |
| `POST /api/agents/:name/chat {messages}` | SSE stream of text deltas |
| `POST /api/jobs {agent, prompt}` | 202 `{ id }` |
| `GET /api/jobs/:id` | `Job` |
| `GET /api/proposals/:id` | `Proposal` |
| `POST /api/proposals/:id/approve` | 200 `{ status: "committed", commitSha }`; 409 `{ error: "stale" }` |
| `POST /api/proposals/:id/reject` | 200 `{ status: "rejected" }` |

## Proposal file paths
Writable: `public/` (except `public/sw.js`), `src/`, `docs/`, `tests/`. Never `.env*`, never `..`. Mirrors `checkPath` in `knowledge/agent-console-engineer/examples/02-proposal-tool-loop.mjs` and the CLAUDE.md deny list; the approve function re-checks it server-side.

## State machines
```
Job:      queued → running → proposed → done
                      ↘ failed        (running → running allowed on retry, attempt+1)
Proposal: pending → approved → committed
             ↘ rejected   approved → stale (main moved / 422)   pending → stale
```
Terminal: job `done`/`failed`; proposal `committed`/`rejected`/`stale`. Every transition is a Blobs `onlyIfMatch` write.
