// Sof Food AI service worker (owner: pwa-mobile-expert / Kit; reviewers: security-expert, Wren).
// Human-only file (Agent Console deny list): it can intercept every request.
// - Precache the app shell + /offline.html (versioned cache; old caches deleted on activate).
// - Recipe data the user opened: stale-while-revalidate (lookup), network-first (search/match), capped.
// - TheMealDB images: NOT intercepted. The browser loads them under img-src; a SW fetch would need TheMealDB in
//   connect-src, which the agreed CSP keeps to 'self' + the Supabase origin (docs/07 §7.9.3). Offline, saved
//   recipes show text without their photo.
// - /api/config: network-first so the sign-in screens work offline with the last known config.
// - NEVER cached: console APIs (/api/agents|jobs|proposals), Supabase (other origin: not intercepted), non-GET.
// - Updates: a new SW waits; the page shows "A new version is available" and posts SKIP_WAITING on Reload.
// - Sign-out: the page posts CLEAR_USER_DATA, which deletes the recipe and image caches (shared-device privacy).
const VERSION = 'v2-2026-12-12';
const SHELL = `shell-${VERSION}`;
const RECIPES = 'recipes-v1';
const QUERIES = 'queries-v1';
const IMAGES = 'images-v1';
const CONFIG = 'config-v1';
const KEEP = [SHELL, RECIPES, QUERIES, CONFIG]; // IMAGES is no longer used: activate deletes old image caches
const LIMITS = { [RECIPES]: 60, [QUERIES]: 30 };
const SHELL_FILES = [
  '/', '/index.html', '/offline.html', '/recipe/', '/how-it-works/', '/resources/', '/guide/', '/auth/',
  '/css/app.css', '/css/tokens.css',
  '/js/app-shell.js', '/js/ui.js', '/js/home.js', '/js/recipe.js', '/js/pantry.js', '/js/combobox.js', '/js/matching.js', '/js/saved.js',
  '/js/auth/client.js', '/js/auth/login.js', '/vendor/supabase-js/supabase.mjs',
  '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png', '/icons/favicon-32.png', '/icons/google-g.svg',
];
const NEVER = /^\/api\/(agents|jobs|proposals|internal)(\/|$)|^\/\.netlify\//;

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

self.addEventListener('message', (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'CLEAR_USER_DATA') event.waitUntil(Promise.all([RECIPES, QUERIES, IMAGES].map((n) => caches.delete(n))));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return; // Supabase and everything else: browser default, never cached
  if (NEVER.test(url.pathname) || url.pathname.startsWith('/console')) return; // network only

  if (url.pathname === '/api/config') { event.respondWith(networkFirst(req, CONFIG)); return; }
  if (url.pathname === '/api/meals/lookup') { event.respondWith(staleWhileRevalidate(event, RECIPES)); return; }
  if (/^\/api\/meals\/(match|search|filter|categories|list)$/.test(url.pathname)) { event.respondWith(networkFirst(req, QUERIES)); return; }
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => (await caches.match(req, { ignoreSearch: true })) ?? caches.match('/offline.html')));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
});

async function trim(cacheName) {
  const max = LIMITS[cacheName];
  if (!max) return;
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

async function put(cacheName, req, res) {
  if (!res || !(res.ok || res.type === 'opaque')) return;
  const cache = await caches.open(cacheName);
  await cache.put(req, res);
  await trim(cacheName);
}

async function staleWhileRevalidate(event, cacheName) {
  const cached = await caches.match(event.request, { cacheName });
  const network = fetch(event.request).then(async (res) => { await put(cacheName, event.request, res.clone()); return res; });
  if (cached) { event.waitUntil(network.catch(() => {})); return cached; }
  return network.catch(() => offlineJson());
}

async function networkFirst(req, cacheName) {
  try {
    const res = await fetch(req);
    await put(cacheName, req, res.clone());
    return res;
  } catch {
    return (await caches.match(req, { cacheName })) ?? offlineJson();
  }
}

function offlineJson() {
  return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
