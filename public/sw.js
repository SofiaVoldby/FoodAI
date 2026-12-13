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
//
// CACHE-POISONING DEFENCE (security review F5). Cache Storage is shared by every script on the origin, so any
// agent-writable page script can caches.open('shell-...').put(...) a fake /js/ui.js, /js/auth/*, /vendor/** or /css/**.
// A cache-first SW would then serve it to the console and sign-in pages, which agents must not be able to alter.
// A cache name cannot be made private from page scripts, and the SW has no secret to sign entries with, so we do
// NOT rely on trusting cache contents. Chosen option (b):
//   1. Privileged resources (/console*, /auth*, /js/console/*, /js/auth/* except client.js, /manifest.webmanifest)
//      are NEVER served from Cache Storage, for any client: browser default network fetch. A failed navigation
//      gets a script-free offline page built inside this file, not the cached offline.html.
//   2. Every other same-origin static GET (this includes the shared deny-listed files /js/ui.js, /js/app-shell.js,
//      /js/auth/client.js, /vendor/**, /css/**) is NETWORK-FIRST. The cache is only a fallback when the network fails.
//   3. For subresources: if the requesting page (looked up by clientId; no referrer fallback) is a /console or /auth page, or
//      cannot be identified, the cache fallback is skipped too: network only. Navigations are judged by their target
//      URL alone (rule 1), never by a client lookup.
// Result: a planted copy can only ever reach a public recipe page while the device is offline, and public page
// scripts are agent-writable anyway, so no new capability. Console and sign-in always get network bytes.
// Trade-off: /auth/ screens are not available offline (they show the offline page); public recipe screens are.
// Cache fallbacks read only the SW's own SHELL cache (never other caches). The bump below drops old caches.
const VERSION = 'v4-2026-12-13-f5';
const SHELL = `shell-${VERSION}`;
const RECIPES = 'recipes-v1';
const QUERIES = 'queries-v1';
const IMAGES = 'images-v1';
const CONFIG = `config-${VERSION}`; // versioned like SHELL: a bump drops any planted entries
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
  if (NEVER.test(url.pathname)) return; // network only

  if (url.pathname === '/api/config') {
    // Console/sign-in pages (or an unidentifiable client) get the network only; others fall back to the last config.
    event.respondWith(fromPrivilegedClient(event).then((priv) =>
      (priv ? fetch(req).catch(() => offlineJson()) : networkFirst(req, CONFIG))));
    return;
  }
  if (url.pathname === '/api/meals/lookup') { event.respondWith(staleWhileRevalidate(event, RECIPES)); return; }
  if (/^\/api\/meals\/(match|search|filter|categories|list)$/.test(url.pathname)) { event.respondWith(networkFirst(req, QUERIES)); return; }
  if (url.pathname.startsWith('/api/')) return;

  // Static files and pages: see CACHE-POISONING DEFENCE at the top.
  if (isPrivilegedPath(url.pathname)) {
    if (req.mode === 'navigate') event.respondWith(fetch(req).catch(() => offlineStub()));
    return; // subresources: browser default, network only
  }
  event.respondWith(staticNetworkFirst(event));
});

function pathForms(pathname) {
  // Decode only well-formed %XX runs, so a malformed sequence elsewhere in the path can't skip the decoded check.
  // If a run isn't valid UTF-8, decode its ASCII bytes one by one and leave the rest raw.
  const decoded = pathname.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try { return decodeURIComponent(run); } catch {
      return run.replace(/%([0-9a-f]{2})/gi, (m, h) => (parseInt(h, 16) < 0x80 ? String.fromCharCode(parseInt(h, 16)) : m));
    }
  });
  return [pathname, decoded].map((p) => p.toLowerCase().replace(/\/{2,}/g, '/'));
}

// Console, sign-in pages and their scripts, and the install identity: never from Cache Storage.
function isPrivilegedPath(pathname) {
  return pathForms(pathname).some((p) =>
    p.startsWith('/console') || p.startsWith('/auth') || p.startsWith('/js/console/') ||
    (p.startsWith('/js/auth/') && p !== '/js/auth/client.js') || p === '/manifest.webmanifest');
}

// Subresources only: is the page that made this request a /console or /auth page (or unknown)? Unknown = yes (fail closed).
async function fromPrivilegedClient(event) {
  let pageUrl = '';
  const id = event.clientId;
  if (id) {
    try { pageUrl = (await self.clients.get(id))?.url ?? ''; } catch { /* unknown client: fail closed below */ }
  }
  // No referrer fallback: request.referrer is page-controllable (fetch's `referrer` option), so it can't vouch for a client.
  if (!pageUrl) return true;
  try {
    const u = new URL(pageUrl);
    if (u.origin !== self.location.origin) return true;
    return isPrivilegedPath(u.pathname);
  } catch { return true; }
}

async function staticNetworkFirst(event) {
  const req = event.request;
  try {
    return await fetch(req);
  } catch (err) {
    // Navigations: the new page IS the target URL, already checked by isPrivilegedPath() in the fetch handler, so no
    // client lookup. (event.clientId on a navigation is the page navigated FROM, and Chromium's
    // clients.get(resultingClientId) waits for the page this very response creates: a cold offline launch hung.
    // Observed 2026-12-13, security review.)
    if (req.mode !== 'navigate' && await fromPrivilegedClient(event)) throw err;
    const hit = await caches.match(req, { cacheName: SHELL, ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    if (req.mode === 'navigate') return (await caches.match('/offline.html', { cacheName: SHELL })) ?? offlineStub();
    throw err;
  }
}

// Fixed, script-free page used when a privileged navigation fails (never read from Cache Storage).
function offlineStub() {
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>You're offline</title><main><h1>You're offline</h1><p>This page needs a connection. Reconnect and try again.</p><p><a href=\"/\">Back to the home page</a></p></main></html>";
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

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
