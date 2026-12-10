---
name: service-workers-offline
description: "Service worker caching and offline behaviour for FoodAI: precache, per-route strategies, versioning, update flow and what works offline. Use when editing public/sw.js or offline UX."
---
# Service workers & offline

Source: MDN "Caching" + Service Worker API (docs/02 §2.4)

| Resource | Strategy | Cache |
|---|---|---|
| App shell (HTML, CSS, JS, icons, offline page, placeholder) | precache on `install`, cache-first | `shell-vN` |
| `/api/meals/lookup` | stale-while-revalidate | `recipes-v1` |
| `/api/meals/categories`, `/list` | stale-while-revalidate | `lists-v1` |
| `/api/meals/filter`, `/search` | network-first → cache → offline JSON error | `queries-v1` (~50 entries) |
| TheMealDB images | cache-first, ~60 entry cap | `images-v1` |
| `/api/agents*`, `/api/jobs*`, `/api/proposals*`, cross-origin Supabase calls, any non-GET | **network only, never cached** | — |

- Bump `shell-vN` each deploy and delete old caches in `activate`. The waiting worker triggers an "Update available, reload" toast (`role="status"`).
- Saved (⭐) recipes are pinned and never evicted by caps.
- Offline: opening the app, viewed/saved recipes and the pantry work. New searches and the console show a clear offline message.
- Caveats: cross-origin images may be opaque (inflated quota, no status). Storage can be evicted, especially on iOS. Call `navigator.storage.persist()` as best effort.
- `public/sw.js` is on the Agent Console **deny list**: only humans edit it.
