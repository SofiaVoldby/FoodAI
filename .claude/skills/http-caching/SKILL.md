---
name: http-caching
description: "HTTP and response caching for the FoodAI TheMealDB proxy: Cache-Control per endpoint, concurrency limits and interplay with the service worker. Use when tuning performance or the /api/meals proxy."
---
# HTTP caching

- The proxy sets `Cache-Control` on success only. Errors get `no-store`.

| Endpoint | Suggested max-age |
|---|---|
| `lookup`, `categories`, `list` | 24 h |
| `filter`, `search` | 1 h |
| `random` | `no-store` |
| `/api/agents*`, `/api/jobs*`, `/api/proposals*`, `/api/auth*` | `no-store` |

- Edge caching of function responses wasn't researched. Check https://docs.netlify.com/build/caching/caching-overview/ before relying on it.
- Limit lookups to 4 concurrent per results page. Upstream timeout 8 s (`AbortSignal.timeout(8000)`).
- The service worker adds client caching (see the service-workers-offline skill). Keep both strategies consistent: never cache console or auth responses anywhere.
