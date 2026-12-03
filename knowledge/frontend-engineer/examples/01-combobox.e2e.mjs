// Worked example 1: test combobox.js against the APG keyboard and ARIA contract in Chromium.
// Run: node 01-combobox.e2e.mjs   (needs playwright)
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const js = await readFile(new URL('./combobox.js', import.meta.url), 'utf8');
const html = `<!doctype html><html lang="en"><body>
<label for="ingredient">Ingredient</label>
<input id="ingredient" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ingredient-list">
<ul id="ingredient-list" role="listbox" aria-label="Ingredient suggestions"></ul>
<div id="status-region" role="status"></div>
<script type="module">
${js.replace('export function', 'function')}
window.selected = [];
createCombobox({ input: document.getElementById('ingredient'), listbox: document.getElementById('ingredient-list'),
  status: document.getElementById('status-region'), // not window.status, which is a legacy string property
  getOptions: () => ['Chicken', 'Chicken Breast', 'Chicken Stock', 'Chickpeas', 'Garlic'],
  onSelect: (v) => window.selected.push(v) });
window.ready = true;
</script></body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.waitForFunction(() => window.ready);
  const input = page.getByRole('combobox', { name: 'Ingredient' });
  const attr = (n) => input.getAttribute(n);

  assert.equal(await attr('aria-expanded'), 'false');
  await input.pressSequentially('chick');
  assert.equal(await attr('aria-expanded'), 'true');
  assert.equal(await page.getByRole('option').count(), 4);
  assert.equal(await attr('aria-activedescendant'), null, 'typing does not highlight an option');

  await input.press('ArrowDown');
  assert.equal(await attr('aria-activedescendant'), 'ingredient-list-opt-0');
  await input.press('ArrowDown');
  assert.equal(await page.getByRole('option', { selected: true }).textContent(), 'Chicken Breast');
  await input.press('ArrowUp');
  await input.press('ArrowUp');                                          // wraps to the last option
  assert.equal(await page.getByRole('option', { selected: true }).textContent(), 'Chickpeas');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'ingredient', 'DOM focus never leaves the input');

  await input.press('Enter');
  assert.equal(await input.inputValue(), 'Chickpeas');
  assert.equal(await attr('aria-expanded'), 'false');
  assert.deepEqual(await page.evaluate(() => window.selected), ['Chickpeas']);

  await input.fill('');
  await input.pressSequentially('gar');
  await page.getByRole('status').filter({ hasText: '1 suggestion' }).waitFor();
  await input.press('Escape');
  assert.equal(await attr('aria-expanded'), 'false');
  assert.equal(await input.inputValue(), 'gar', 'first Escape only closes');
  await input.press('Escape');
  assert.equal(await input.inputValue(), '', 'second Escape clears');

  await input.pressSequentially('stock');
  await page.getByRole('option', { name: 'Chicken Stock' }).click();
  assert.equal(await input.inputValue(), 'Chicken Stock');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'ingredient', 'pointer selection keeps focus');
  console.log('OK combobox: roles/states, Down/Up wrap, Enter, Escape x2, click, focus stays in input, status announced');
} finally {
  await browser.close();
}
