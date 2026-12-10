# Knowledge: netlify-engineer

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/functions-limits-and-config.md](docs/functions-limits-and-config.md) | Function handler shape, `config` (path, method, rateLimit), sync/streaming/background/scheduled limits, retries, payload sizes |
| [docs/environment-variables-and-secrets.md](docs/environment-variables-and-secrets.md) | How env vars reach functions, `netlify.toml` caveat, redeploys, deploy contexts, Secrets Controller, Free-plan limits, Supabase vars (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) and why no secret key exists |
| [docs/blobs.md](docs/blobs.md) | Netlify Blobs API, consistency, conditional writes, limits, FoodAI stores |
| [docs/headers-rate-limits-deploys.md](docs/headers-rate-limits-deploys.md) | Custom headers (and why they don't reach functions), CSP with the Supabase origin, rate-limit rules per plan (`meals`, `agent-chat`), deploys |
| [examples/netlify.toml](examples/netlify.toml) + [examples/01-check-netlify-toml.py](examples/01-check-netlify-toml.py) | A good `netlify.toml` (CSP with Supabase origin) and a checker that also rejects Supabase secret keys |
| [examples/02-meals-function.mts](examples/02-meals-function.mts) | A typed function with `config.path` + `rateLimit`, with a bearer-token check (stub verifier), invoked with a real `Request` and a stub `Context` |
| [examples/03-blobs-daily-cap.mts](examples/03-blobs-daily-cap.mts) | Race-safe daily cap and idempotent approval with `onlyIfNew` / `onlyIfMatch` (in-memory store with the same API) |

Run: `python3 examples/01-check-netlify-toml.py`, `node examples/02-meals-function.mts`, `node examples/03-blobs-daily-cap.mts` (Node 22.18+ runs `.mts` by stripping types).
