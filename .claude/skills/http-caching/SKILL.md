---
name: http-caching
description: "HTTP and response caching for the FoodAI TheMealDB proxy: Cache-Control per endpoint, concurrency limits and interplay with the service worker. Use when tuning performance or the /api/meals proxy."
---
# HTTP caching

- The proxy sets `Cache-Control` on success only. Errors get `no-store`.
- **D11: `/api/meals/*` needs a signed-in user, so success responses use `private, max-age=…` (never `public`)** plus `Vary: Authorization`. No shared or CDN cache may then serve a recipe without the auth check. A shared cache must not reuse a response to a request with an `Authorization` header unless the response allows it (`public`, `must-revalidate` or `s-maxage`), https://www.rfc-editor.org/rfc/rfc9111#section-3.5 . ⚠️ Netlify edge behaviour for `private` not verified.

| Endpoint | Suggested max-age |
|---|---|
| `lookup`, `categories`, `list` | `private, max-age=86400` |
| `filter`, `search` | `private, max-age=3600` |
| `random` | `no-store` |
| `/api/config` (public; URL + publishable key only) | `public, max-age=300` |
| `/api/agents*`, `/api/jobs*`, `/api/proposals*` | `no-store` |

- Edge caching of function responses wasn't researched. Check https://docs.netlify.com/build/caching/caching-overview/ before relying on it.
- Limit lookups to 4 concurrent per results page. Upstream timeout 8 s (`AbortSignal.timeout(8000)`).
- The service worker adds client caching (see the service-workers-offline skill). Keep both strategies consistent: never cache console responses or anything carrying a token anywhere.
