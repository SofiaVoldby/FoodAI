// Worked example 3: axe accessibility scans of several page states.
// https://playwright.dev/docs/accessibility-testing — AxeBuilder + withTags; automated scans catch only part
// of the problems, so keyboard and screen-reader passes stay manual.
// Run: node 03-axe.e2e.mjs
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { serveApp } from './_serve.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const app = await serveApp();
const browser = await chromium.launch();
const summary = (v) => v.map((x) => `${x.id} (${x.impact}): ${x.nodes.length} node(s)`);
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  let mode = 'results';
  await page.route('**/api/meals/filter?*', (route) => mode === 'error'
    ? route.fulfill({ status: 502, json: { error: 'upstream_error' } })
    : route.fulfill({ json: { meals: [{ idMeal: '52959', strMeal: 'Baked salmon with fennel & tomatoes' }] } }));
  await page.goto(app.url);

  const scans = {};
  scans.empty = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  await page.getByLabel('Ingredient').fill('salmon');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('status').filter({ hasText: 'found' }).waitFor();
  scans.results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  mode = 'error';
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('alert').filter({ hasText: 'unavailable' }).waitFor();
  scans.error = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  for (const [state, r] of Object.entries(scans)) assert.deepEqual(summary(r.violations), [], `state "${state}"`);

  // Prove the gate bites: break the page the way real regressions do.
  await page.evaluate(() => {
    document.querySelector('label[for=ingredient]').remove();                 // input loses its name
    document.querySelector('button').style.background = '#9fd3b5';            // white text on pale green
  });
  const broken = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const ids = broken.violations.map((v) => v.id).sort();
  assert.deepEqual(ids, ['color-contrast', 'label']);
  console.log('OK axe: empty, results and error states have 0 violations');
  console.log('OK axe catches regressions:', summary(broken.violations).join('; '));
  await context.close();
} finally {
  await browser.close();
  app.close();
}
