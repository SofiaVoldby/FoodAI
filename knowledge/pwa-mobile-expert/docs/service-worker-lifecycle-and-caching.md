# Service worker lifecycle and caching

**Sources**
- MDN, Service Worker API: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
- MDN, Caching (PWA guide): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching
- web.dev, Service workers: https://web.dev/learn/pwa/service-workers
- web.dev, Serving (caching strategies): https://web.dev/learn/pwa/serving

## Registration and scope

```js
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js'); // at the site root so its scope is "/"
}
```

Scope: web.dev — a service worker at `example.com/my-pwa/sw.js` *"can control any navigation at or under the my-pwa path."* Put FoodAI's at `/sw.js`. Service workers need HTTPS (or localhost).

## Lifecycle

| Phase | What happens (web.dev) | FoodAI practice |
|---|---|---|
| `install` | Fires once per new SW version | `event.waitUntil(cache.addAll(SHELL))` — precache the app shell |
| waiting | *"After a successful installation, the new service worker waits to activate until the old service worker no longer controls any clients."* | Show "A new version is available — Reload" (`role="status"`) |
| `activate` | *"When the service worker is ready to control its clients, the activate event fires."* | Delete caches whose names aren't in the current set; optionally `clients.claim()` |
| `fetch` | Intercepts requests in scope | Route per strategy below |

- An updated SW is detected when the browser fetches `sw.js` and it is **byte-different** (web.dev).
- web.dev caveat: *"Service workers run on their own thread, and in-memory state might not persist between runs."* Don't keep state in SW globals.
- Calling `self.skipWaiting()` makes a new SW activate without waiting; only do it after the user clicks Reload (send a message), otherwise open pages can mix old and new files.

## Caching strategies (web.dev "Serving")

```js
// Cache first
event.respondWith(caches.match(event.request).then((r) => r || fetch(event.request)));
// Network first
event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
// Network only
event.respondWith(fetch(event.request));
// Cache only
event.respondWith(caches.match(event.request));
// Stale-while-revalidate: answer from cache, update cache in the background
```

## FoodAI plan per route (docs/02 §2.4)

| Resource | Strategy | Cache |
|---|---|---|
| App shell (HTML, CSS, JS, icons, offline page) | Precache on install, cache-first | `shell-vN` |
| `GET /api/meals/lookup` | Stale-while-revalidate | `recipes-v1` |
| `GET /api/meals/categories`, `/list` | Stale-while-revalidate | `lists-v1` |
| `GET /api/meals/filter`, `/search` | Network-first → cache → offline JSON | `queries-v1` (~50 entries) |
| TheMealDB images | Cache-first with a cap (~60) | `images-v1` |
| `/api/agent/*`, `/api/auth/*`, `/api/jobs/*`, `/api/proposals/*`, any non-GET | **Network only, never cached** | — |

Caveats:
- ⚠️ Cross-origin images without CORS are stored as *opaque* responses: status unreadable, and they may count heavily against quota (MDN Caching guide).
- Storage can be evicted (iOS is aggressive). Call `navigator.storage.persist()` best-effort; never assume cached data survives.
- `public/sw.js` is on the Agent Console deny list: changes go through normal Git review.
