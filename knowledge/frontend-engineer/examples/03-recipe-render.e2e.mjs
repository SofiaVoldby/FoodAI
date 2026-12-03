// Worked example 3: render the recipe view safely and check it in Chromium.
// Uses the parser from the mealdb-api-expert knowledge and the recorded lookup fixture.
// Run: node 03-recipe-render.e2e.mjs   (needs playwright)
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { toRecipeView } from '../../mealdb-api-expert/examples/01-parse-meal-record.mjs';

// The function under test runs in the page; it only uses createElement/textContent.
function renderRecipe(root, view, have = []) {
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);              // strings become text nodes, never markup
    return n;
  };
  const safeUrl = (u) => { try { return new URL(u).protocol === 'https:' ? u : null; } catch { return null; } };
  const img = el('img', { alt: view.title, width: 350, height: 350, loading: 'lazy', sizes: '(max-width: 600px) 100vw, 350px' });
  if (view.srcset) { img.srcset = view.srcset; img.src = view.srcset.split(' ')[2].replace(/,$/, ''); }
  const ingredients = el('ul', {}, ...view.ingredients.map(({ name, measure }) => {
    const got = have.includes(name);
    return el('li', {}, el('span', { className: got ? 'have' : 'missing', textContent: got ? 'Have' : 'Missing' }), ` ${measure ? measure + ' ' : ''}${name}`);
  }));
  const steps = el('ol', {}, ...view.steps.map((s) => el('li', { textContent: s })));
  const links = [view.youtube && ['Watch on YouTube', view.youtube], view.source && ['Original recipe', view.source]]
    .filter(Boolean).map(([label, u]) => safeUrl(u) && el('a', { href: u, textContent: label, rel: 'noopener' })).filter(Boolean);
  root.replaceChildren(
    el('h1', { textContent: view.title, tabIndex: -1 }), img,
    el('h2', { textContent: 'Ingredients' }), ingredients,
    el('h2', { textContent: 'Method' }), steps, ...links,
    el('p', { className: 'attribution' }, 'Recipe data and imagery: ', el('a', { href: view.sourcePage, textContent: 'TheMealDB' })),
  );
  root.querySelector('h1').focus();   // route change: move focus to the heading
}

const body = JSON.parse(await readFile(new URL('../../mealdb-api-expert/examples/fixtures/lookup-52772.json', import.meta.url)));
const view = toRecipeView(body);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html lang="en"><body><main id="root"></main></body></html>');
  await page.evaluate(`window.renderRecipe = ${renderRecipe.toString()}`);
  await page.evaluate(([v]) => window.renderRecipe(document.getElementById('root'), v, ['soy sauce', 'brown rice']), [view]);

  assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), 'Teriyaki Chicken Casserole');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  assert.equal(await page.locator('ul > li').count(), 9);
  assert.equal(await page.locator('ul > li').first().textContent(), 'Have 3/4 cup soy sauce');
  assert.equal(await page.locator('.missing').count(), 7, 'have/missing is written as text, not colour only');
  assert.equal(await page.locator('ol > li').count(), view.steps.length);
  assert.match(await page.locator('img').getAttribute('srcset'), /\/small 200w/);
  assert.equal(await page.getByRole('link', { name: 'TheMealDB' }).getAttribute('href'), 'https://www.themealdb.com/meal/52772');

  // Hostile data: script-y title and a javascript: link must stay inert.
  await page.evaluate(([v]) => window.renderRecipe(document.getElementById('root'),
    { ...v, title: '<img src=x onerror="window.pwned=1">', youtube: 'javascript:alert(1)' }), [view]);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(await page.getByRole('link', { name: 'Watch on YouTube' }).count(), 0, 'non-https link dropped');
  console.log('OK recipe view: text-only rendering, 9 ingredients with Have/Missing text, steps, srcset, attribution, focus on h1');
} finally {
  await browser.close();
}
