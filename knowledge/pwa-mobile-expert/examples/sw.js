// Worked example: FoodAI service worker (shape of public/sw.js).
// Strategies from web.dev "Serving" and MDN "Caching"; plan from docs/02 §2.4.
const VERSION = 'v1';                       // bump on every deploy that changes the shell
const SHELL = `shell-${VERSION}`;
const RECIPES = 'recipes-v1';
const QUERIES = 'queries-v1';
const KEEP = [SHELL, RECIPES, QUERIES];
const SHELL_FILES = ['/', '/index.html', '/app.js', '/offline.html'];
const NEVER_CACHE = /^\/api\/(agent|agents|auth|jobs|proposals)(\/|$)/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// The page asks for the update after the user taps "Reload" — never skip waiting silently.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || NEVER_CACHE.test(url.pathname)) return;   // network only, browser default

  if (url.origin === self.location.origin && url.pathname.startsWith('/api/meals/lookup')) {
    event.respondWith(staleWhileRevalidate(event, RECIPES));
  } else if (url.origin === self.location.origin && /^\/api\/meals\/(filter|search)/.test(url.pathname)) {
    event.respondWith(networkFirst(req, QUERIES));
  } else if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => (await caches.match(req)) ?? caches.match('/offline.html')));
  } else if (url.origin === self.location.origin) {
    event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));  // cache first for the shell
  }
});

async function staleWhileRevalidate(event, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);
  const network = fetch(event.request).then((res) => {
    if (res.ok) cache.put(event.request, res.clone());
    return res;
  });
  if (cached) { event.waitUntil(network.catch(() => {})); return cached; }
  return network.catch(() => offlineJson());
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) ?? offlineJson();
  }
}

function offlineJson() {
  return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } });
}
