# Errors, empty results and caching

**Sources**
- OpenAPI V1 spec (legacy `meals` shapes): https://www.themealdb.com/api/spec/openapi-v1.yaml
- AGENTS.md: https://www.themealdb.com/AGENTS.md
- MDN `Cache-Control`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control
- MDN `AbortSignal.timeout()`: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static
- Netlify Functions limits (60 s sync): https://docs.netlify.com/build/functions/overview/

## Empty results

- Normal "nothing found": `{"meals":null}` (observed for `filter.php?i=zzzzqq` and for V1 multi-ingredient).
- OpenAPI: `meals` can also be a **string** ("Legacy no-data or access-level message") or an **object** ("Legacy access-level message").
- **Rule:** anything that is not a non-empty array means "no results". Never forward the raw string/object to the UI.

## Missing data in a record

| State | Handling |
|---|---|
| Ingredient `""`/`null` | Skip |
| Measure blank | Show ingredient with no measure |
| Instructions empty | "Instructions not available" + source link |
| `strMealThumb` null | Local placeholder, `alt=""` |
| `strYoutube`/`strSource`/`strTags` null or `""` | Hide |

## Proxy error mapping (FoodAI contract, doc 01 §1.7)

| Upstream | Proxy returns | Body |
|---|---|---|
| Takes > 8 s | `504` | `{"error":"upstream_timeout"}` |
| Non-200 / 5xx | `502` | `{"error":"upstream_error"}` |
| 429 | `503` + `Retry-After` if present | `{"error":"upstream_rate_limited"}` |
| Non-JSON body | `502` | `{"error":"upstream_error"}` |
| Unknown endpoint or bad param | `400` | `{"error":"bad_request"}` |
| OK but no meals | `200` | `{"meals":[]}` |

Use `AbortSignal.timeout(8000)` on the upstream `fetch` (MDN: it returns a signal that aborts with a `TimeoutError` `DOMException` after the given time). Never include the upstream URL in errors or logs — it contains the key.

## Caching plan

| Endpoint | `Cache-Control` from the proxy | Why |
|---|---|---|
| `lookup.php` | `public, max-age=86400` | Meal records rarely change |
| `categories.php`, `list.php` | `public, max-age=86400` | Rarely change |
| `filter.php`, `search.php` | `public, max-age=3600` | Fine to be an hour stale |
| `random.php` | `no-store` | Must differ each time |
| Errors | `no-store` | Don't cache failures |

The service worker caches opened recipes separately (see the PWA expert's knowledge). ⚠️ Netlify CDN caching of function responses was not researched; don't rely on edge caching without checking https://docs.netlify.com/build/caching/caching-overview/.
