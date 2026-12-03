# Platform constraints the design must fit

Every number here is copied from the specialist notes, which quote the official docs. Check there before changing a design.

## Netlify Functions
**Sources:** https://docs.netlify.com/build/functions/configuration/ · https://docs.netlify.com/build/functions/background-functions/ · https://docs.netlify.com/build/functions/api/ (details: `knowledge/netlify-engineer/docs/functions-limits-and-config.md`)

| Mode | Max run time | Payload | FoodAI use |
|---|---|---|---|
| Synchronous | 60 s | 6 MB buffered | `/api/meals/*`, auth, job create/status, proposals |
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
- Free plan: **2 code-based rate-limit rules** (D4): `meals` and `auth-login`.

## TheMealDB
**Source:** https://www.themealdb.com/api.php (details: `knowledge/mealdb-api-expert/docs/`)
- Key in the URL path → all calls go through `/api/meals/*` (key stays server-side).
- Test key `1` for development; a supporter key is required for a public app. v1 filter takes **one** ingredient; multi-ingredient filter is premium (v2). `MEALDB_TIER=free|premium` switches.
- Filter endpoints return summaries (`idMeal`, `strMeal`, `strMealThumb`); full data needs `lookup.php?i=`. Empty result is `{"meals":null}`.
