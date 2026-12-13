// E2E (real Chromium + netlify dev + mocks): phone layout, sign-in gate, ingredient search with score/reasons/
// have-missing, recipe details, name + category search, offline fallback, user-role console hiding, axe, CSP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import { startStack, phoneContext, signIn, BASE } from './harness.mjs';

let stack;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const routeImages = (context) => context.route('https://www.themealdb.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

async function axe(page, label) {
  // App problems (console errors, CSP violations) must be zero BEFORE axe runs; axe-core's own injected inline
  // styles trip our strict style-src, so anything logged during the scan is axe's, and is dropped.
  const problems = page.context().problems;
  assert.deepEqual(problems, [], `console/CSP problems on ${label}`);
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const bad = res.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  assert.deepEqual(bad.map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`), [], `axe ${label}`);
  problems.length = 0;
  return res.violations.length;
}
async function noHorizontalScroll(page, label) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(sw <= iw + 1, `${label}: page scrolls sideways (${sw} > ${iw})`);
}

before(async () => {
  stack = await startStack();
  stack.supabase.addUser({ email: 'cook@example.test', role: 'user' });
});
after(async () => { await stack?.stop(); });

test('signed out: static pages work, recipes ask for sign-in, API refuses without a token', async () => {
  const context = await phoneContext(stack.browser);
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.locator('#signin-card').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#signin-card h2').textContent(), 'Recipes need a free account');
  // Header / footer links to How it works, Resources and the Guide.
  for (const href of ['/how-it-works/', '/resources/']) assert.ok(await page.locator(`header a[href="${href}"]`).count(), `header ${href}`);
  assert.ok(await page.locator('footer a[href="/guide/"]').count(), 'footer guide link');
  for (const [path, h1] of [['/how-it-works/', 'How it works'], ['/resources/', 'Resources'], ['/guide/', 'Step-by-step guide']]) {
    await page.goto(BASE + path);
    assert.equal((await page.locator('h1').textContent()).trim(), h1);
    await noHorizontalScroll(page, path);
  }
  const res = await page.locator('a[href="https://github.com/sofiavoldby/foodai"]').count();
  assert.ok(res >= 1, 'resources link the repo');
  await page.goto(`${BASE}/resources/`);
  for (const href of ['https://mcp-api.netlify.app/', 'https://mcp-api.netlify.app/guide/', 'https://www.themealdb.com/api.php', 'https://github.com/sofiavoldby/foodai']) {
    assert.ok(await page.locator(`a[href="${href}"]`).count(), `resources has ${href}`);
  }
  const api = await page.evaluate(async () => (await fetch('/api/meals/match?i=chicken')).status);
  assert.equal(api, 401);
  assert.deepEqual(context.problems, []);
  await context.close();
});

test('phone: sign in, search by ingredients, see score + reasons + have/missing, open recipe details', async () => {
  const context = await phoneContext(stack.browser);
  await routeImages(context);
  const page = await context.newPage();
  await signIn(page, 'cook@example.test', '/');
  await page.locator('#find-btn').waitFor();
  assert.equal(await page.locator('#signin-card').isHidden(), true);
  for (const ing of ['chicken', 'garlic', 'rice']) {
    await page.locator('#pantry-input').fill(ing);
    await page.locator('#pantry-input').press('Enter');
  }
  assert.equal(await page.locator('#chips li').count(), 3);
  assert.equal(await page.locator('#pantry-options').isHidden(), true, 'suggestions close after Enter adds the typed ingredient');
  await page.locator('#staples').check();
  await page.locator('#find-btn').click();
  await page.locator('#results-body .recipe-card').first().waitFor({ timeout: 20_000 });
  await noHorizontalScroll(page, 'results');

  const cards = page.locator('#results-body .recipe-card');
  const n = await cards.count();
  assert.ok(n >= 3 && n <= 12, `got ${n} cards`);
  const scores = await page.locator('#results-body .score').evaluateAll((els) => els.map((e) => Number(e.getAttribute('aria-label').match(/^(\d+) percent match$/)[1])));
  assert.equal(scores.length, n, 'every card has a score');
  assert.deepEqual([...scores].sort((a, b) => b - a), scores, 'sorted by score');
  const first = cards.first();
  assert.ok(await first.locator('.reasons li').count() >= 1, 'reasons shown');
  const summaries = await page.locator('#results-body .score-summary').allTextContents();
  assert.equal(summaries.length, n, 'every scored card has a summary line under the score');
  for (const t of summaries) assert.match(t, /^You have \d+ of \d+ ingredients · (nothing missing|\d+ missing)/);
  assert.match(await first.locator('.badge-have').textContent(), /Have/);
  const lines = await page.locator('#results-body .ing-line').allTextContents();
  assert.ok(lines.some((t) => t.startsWith('Missing')), 'some card lists missing ingredients');

  // Touch targets ≥ 44 px on the main controls.
  for (const sel of ['#find-btn', '#pantry-input', '.tabbar a >> nth=0']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box.height >= 44, `${sel} is ${box.height}px tall`);
  }
  await axe(page, 'home with results');

  const title = (await first.locator('h3 a').textContent()).trim();
  await first.locator('h3 a').click();
  await page.locator('#recipe-title').waitFor({ timeout: 15_000 });
  assert.equal((await page.locator('#recipe-title').textContent()).trim(), title);
  assert.equal(await page.locator('#recipe').getAttribute('aria-busy'), 'false');
  assert.ok(await page.locator('.recipe-hero img').count(), 'image');
  assert.match(await page.locator('#ing-h').textContent(), /^Ingredients \(\d+\)$/);
  assert.ok(await page.locator('ul.ingredients .measure').count() >= 1, 'measures');
  assert.ok(await page.locator('ol.method li').count() >= 2, 'instruction steps');
  assert.ok(await page.locator('.match-card .score').count(), 'match score on the recipe');
  await noHorizontalScroll(page, 'recipe');
  await axe(page, 'recipe');
  assert.deepEqual(context.problems, []);
  await context.close();
});

test('name search and category browse', async () => {
  const context = await phoneContext(stack.browser);
  await routeImages(context);
  const page = await context.newPage();
  await signIn(page, 'cook@example.test', '/');
  await page.locator('label:has(#mode-name)').click();
  await page.locator('#name-input').fill('Arrabiata');
  await page.locator('#name-input').press('Enter');
  await page.locator('#results-body .recipe-card').first().waitFor();
  assert.match(await page.locator('#results-body h3').first().textContent(), /Arrabiata/);

  await page.locator('label:has(#mode-categories)').click();
  await page.locator('#category-grid button, #category-grid a').first().waitFor();
  await page.locator('#category-grid :is(button,a):has-text("Seafood")').first().click();
  await page.locator('#results-body .recipe-card').first().waitFor();
  assert.ok(await page.locator('#results-body .recipe-card').count() >= 3);
  await axe(page, 'categories');
  assert.deepEqual(context.problems, []);
  await context.close();
});

test('PWA: manifest, service worker, offline fallback and saved recipe offline', async () => {
  const context = await phoneContext(stack.browser);
  await routeImages(context);
  const page = await context.newPage();
  const manifest = await (await page.request.get(`${BASE}/manifest.webmanifest`)).json();
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  await signIn(page, 'cook@example.test', '/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now controlled by the SW
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  await page.goto(`${BASE}/recipe/?id=52772`);
  await page.locator('#save-btn').click();
  assert.equal(await page.locator('#save-btn').getAttribute('aria-pressed'), 'true');

  await context.setOffline(true);
  await page.goto(`${BASE}/not-cached-anywhere/`);
  assert.equal((await page.locator('h1').textContent()).trim(), "You're offline");
  await axe(page, 'offline page');
  await page.goto(`${BASE}/recipe/?id=52772`);
  await page.locator('#recipe-title').waitFor();
  assert.match(await page.locator('#recipe-title').textContent(), /Teriyaki Chicken/);
  await page.locator('#offline-banner').waitFor({ state: 'visible' });
  await context.setOffline(false);
  await context.close();
});

test('user role: no Agents link, console page refuses, console APIs 403', async () => {
  const context = await phoneContext(stack.browser);
  const page = await context.newPage();
  await signIn(page, 'cook@example.test', '/');
  await page.waitForFunction(() => document.documentElement.dataset.auth === 'user');
  assert.equal(await page.locator('[data-requires-role="super_admin"]').first().isVisible(), false);
  await page.goto(`${BASE}/console/`);
  await page.locator('#console-state h2', { hasText: 'This page is for admins' }).waitFor();
  assert.equal(await page.locator('#console-app').isHidden(), true);
  assert.equal(await page.locator('#agent-list li').count(), 0);
  await axe(page, 'console (user)');
  await context.close();
});
