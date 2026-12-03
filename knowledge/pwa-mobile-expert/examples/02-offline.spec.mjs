// Worked example 2: prove sw.js and install-ui.js work in a real Chromium.
// Playwright docs: https://playwright.dev/docs/service-workers (SWs are Chromium-only in Playwright),
// https://playwright.dev/docs/api/class-browsercontext#browser-context-set-offline
// Run: node 02-offline.spec.mjs   (needs the `playwright` package and Chromium)
import { chromium, devices } from 'playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const here = (f) => new URL(f, import.meta.url);
const calls = [];
const pages = {
  '/': '<!doctype html><html lang="en"><head><link rel="manifest" href="/manifest.webmanifest"><title>Cook</title></head><body><h1>Cook</h1><button id="install">Install</button><div id="ios"><p>Tap Share, then Add to Home Screen</p><button>Got it</button></div><script type="module" src="/app.js"></script></body></html>',
  '/offline.html': '<!doctype html><title>Offline</title><h1>You are offline</h1>',
  '/app.js': "import { initInstallUI } from '/install-ui.js'; window.ui = initInstallUI({ button: document.querySelector('#install'), iosHelp: document.querySelector('#ios') }); navigator.serviceWorker.register('/sw.js');",
};
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  calls.push(pathname);
  if (pathname === '/sw.js' || pathname === '/install-ui.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    return res.end(await readFile(here('.' + pathname)));
  }
  if (pathname === '/manifest.webmanifest') {
    res.writeHead(200, { 'content-type': 'application/manifest+json' });
    return res.end(await readFile(here('./manifest.webmanifest')));
  }
  if (pages[pathname] || pathname === '/index.html') {
    res.writeHead(200, { 'content-type': pathname.endsWith('.js') ? 'text/javascript' : 'text/html' });
    return res.end(pages[pathname] ?? pages['/']);
  }
  if (pathname.startsWith('/api/meals/lookup')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ meals: [{ idMeal: '52772', strMeal: 'Teriyaki Chicken Casserole' }] }));
  }
  if (pathname.startsWith('/api/agents')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end('{"agents":[]}');
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  // --- Offline behaviour ---
  const context = await browser.newContext({ ...devices['Pixel 5'] });
  const page = await context.newPage();
  await page.goto(base + '/');
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r));
    return reg.active.state;
  });
  // Online: open a recipe (gets cached) and the console list (must not be cached).
  const online = await page.evaluate(async () => (await (await fetch('/api/meals/lookup?i=52772')).json()).meals[0].strMeal);
  assert.equal(online, 'Teriyaki Chicken Casserole');
  await page.evaluate(() => fetch('/api/agents'));
  const cacheNames = await page.evaluate(() => caches.keys());
  assert.deepEqual(cacheNames.sort(), ['recipes-v1', 'shell-v1']);

  await context.setOffline(true);
  const offlineRecipe = await page.evaluate(async () => (await (await fetch('/api/meals/lookup?i=52772')).json()).meals[0].strMeal);
  assert.equal(offlineRecipe, 'Teriyaki Chicken Casserole', 'recipe served from cache while offline');
  const consoleOffline = await page.evaluate(() => fetch('/api/agents').then(() => 'served', () => 'failed'));
  assert.equal(consoleOffline, 'failed', '/api/agents is never served from cache');
  const unseen = await page.evaluate(async () => (await fetch('/api/meals/search?s=pie')).status);
  assert.equal(unseen, 503, 'uncached search gets the offline JSON error');
  await page.reload();
  assert.equal(await page.locator('h1').textContent(), 'Cook', 'app shell loads offline');
  await context.close();

  // --- Install UI on Chromium: a stand-in event with prompt()/userChoice ---
  const ctx2 = await browser.newContext({ serviceWorkers: 'block' });
  const p2 = await ctx2.newPage();
  await p2.goto(base + '/');
  await p2.waitForFunction(() => window.ui);
  assert.equal(await p2.locator('#install').isHidden(), true);
  assert.equal(await p2.locator('#ios').isHidden(), true, 'no iOS help on desktop Chromium');
  await p2.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.prompted = true; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
    window.defaultPrevented = e.defaultPrevented;
  });
  assert.equal(await p2.evaluate(() => window.defaultPrevented), true);
  await p2.locator('#install').click();
  await p2.waitForFunction(() => document.querySelector('#install').dataset.outcome === 'accepted');
  assert.equal(await p2.evaluate(() => window.prompted), true);
  assert.equal(await p2.locator('#install').isHidden(), true);
  await ctx2.close();

  // --- iOS help on an emulated iPhone (WebKit has no beforeinstallprompt; UA-based, best effort) ---
  const ctx3 = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const p3 = await ctx3.newPage();
  await p3.goto(base + '/');
  await p3.waitForFunction(() => window.ui);
  assert.equal(await p3.locator('#ios').isVisible(), true);
  await p3.locator('#ios button').click();
  assert.equal(await p3.locator('#ios').isHidden(), true);
  await p3.reload();
  await p3.waitForFunction(() => window.ui);
  assert.equal(await p3.locator('#ios').isHidden(), true, 'dismissal is remembered');
  await ctx3.close();

  console.log('OK offline: shell + cached recipe served, console API never cached, unseen search -> 503 offline JSON');
  console.log('OK install UI: Chromium prompt flow and iOS help panel behave');
} finally {
  await browser.close();
  server.close();
}
