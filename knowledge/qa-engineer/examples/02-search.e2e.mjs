// Worked example 2: E2E search tests with mocked /api/meals/* (no real network).
// Playwright docs: route.fulfill({ json }) (https://playwright.dev/docs/mock), user-facing locators,
// serviceWorkers: 'block' for predictable tests (https://playwright.dev/docs/service-workers).
// In the repo these become @playwright/test specs; here the library API keeps the example config-free.
// Run: node 02-search.e2e.mjs
import { chromium, devices } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { serveApp } from './_serve.mjs';

const salmon = JSON.parse(await readFile(new URL('../../mealdb-api-expert/examples/fixtures/filter-ingredient-salmon.json', import.meta.url)));
const app = await serveApp();
const browser = await chromium.launch();
const results = [];
const test = async (name, fn) => {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const page = await context.newPage();
  try { await fn(page); results.push(`ok   ${name}`); }
  catch (e) { results.push(`FAIL ${name}: ${e.message}`); }
  finally { await context.close(); }
};
const search = async (page, term) => {
  await page.getByLabel('Ingredient').fill(term);
  await page.getByRole('button', { name: 'Search' }).click();
};

try {
  await test('ingredient search lists results and announces the count', async (page) => {
    const requested = [];
    await page.route('**/api/meals/filter?*', async (route) => {
      requested.push(new URL(route.request().url()).search);
      await route.fulfill({ json: { meals: salmon.meals } });
    });
    await page.goto(app.url);
    await search(page, 'salmon');
    await page.getByRole('status').filter({ hasText: '8 recipes found' }).waitFor();
    assert.equal(await page.getByRole('link').filter({ hasText: /salmon/i }).count() >= 1, true);
    assert.equal(await page.locator('#list li').count(), 8);
    assert.deepEqual(requested, ['?i=salmon']);
    assert.equal(await page.locator('#results').getAttribute('aria-busy'), 'false');
  });

  await test('multi-word ingredient is sent with underscores', async (page) => {
    let search_ = '';
    await page.route('**/api/meals/filter?*', (route) => { search_ = new URL(route.request().url()).search; return route.fulfill({ json: { meals: [] } }); });
    await page.goto(app.url);
    await search(page, 'chicken breast');
    await page.getByRole('status').filter({ hasText: 'No recipes found' }).waitFor();
    assert.equal(search_, '?i=chicken_breast');
  });

  await test('empty result shows a helpful message, not an error', async (page) => {
    await page.route('**/api/meals/filter?*', (route) => route.fulfill({ json: { meals: [] } }));
    await page.goto(app.url);
    await search(page, 'saffron');
    await page.getByRole('status').filter({ hasText: 'No recipes found with saffron.' }).waitFor();
    assert.equal(await page.getByRole('alert').textContent(), '');
  });

  await test('upstream failure shows an alert and no stale results', async (page) => {
    await page.route('**/api/meals/filter?*', (route) => route.fulfill({ status: 502, json: { error: 'upstream_error' } }));
    await page.goto(app.url);
    await search(page, 'salmon');
    await page.getByRole('alert').filter({ hasText: 'unavailable' }).waitFor();
    assert.equal(await page.locator('#list li').count(), 0);
  });

  await test('network abort is handled like an outage', async (page) => {
    await page.route('**/api/meals/filter?*', (route) => route.abort('failed'));
    await page.goto(app.url);
    await search(page, 'salmon');
    await page.getByRole('alert').filter({ hasText: 'Try again' }).waitFor();
  });

  await test('keyboard only: skip link, then Enter submits the form', async (page) => {
    await page.route('**/api/meals/filter?*', (route) => route.fulfill({ json: { meals: salmon.meals.slice(0, 2) } }));
    await page.goto(app.url);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Skip to results');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ingredient');
    await page.keyboard.type('salmon');
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: '2 recipes found' }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ingredient', 'focus stays in the input');
  });

  await test('meal names are rendered as text, not HTML', async (page) => {
    await page.route('**/api/meals/filter?*', (route) => route.fulfill({ json: { meals: [{ idMeal: '1', strMeal: '<img src=x onerror="window.pwned=1">' }] } }));
    await page.goto(app.url);
    await search(page, 'x');
    await page.getByRole('status').filter({ hasText: '1 recipes found' }).waitFor();
    assert.equal(await page.evaluate(() => window.pwned), undefined);
    assert.equal(await page.locator('#list img').count(), 0);
  });
} finally {
  await browser.close();
  app.close();
}
console.log(results.join('\n'));
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
