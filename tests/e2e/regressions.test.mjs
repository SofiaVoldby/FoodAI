// E2E regression checks for recent fixes (real Chromium, 390 px phone layout, mocks only):
//  - no literal "null" in the proposal panel, Approve inside the viewport, no horizontal overflow (proposal + results)
//  - Esc cannot dismiss the Approve dialog while the commit is in flight (the approve request is delayed in the browser)
//  - result-card title links are >= 44 px tall
//  - the offline banner never covers the ingredient input
//  - axe (wcag2a/aa, 21a/aa, 22aa) on results, recipe, console agent list, proposal and the open Approve dialog
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import { startStack, phoneContext, signIn, BASE } from './harness.mjs';

let stack;
const RUN = Math.random().toString(36).slice(2, 8); // fresh user per run: per-user job counters live in local Blobs
const ADMIN = `lead-${RUN}@example.test`;
const USER = 'cook-qa@example.test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const routeImages = (context) => context.route('https://www.themealdb.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

function agentScript(body) {
  if (!body.tools) return { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' };
  const results = body.messages.filter((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result')).length;
  if (results === 0) return { content: [{ type: 'tool_use', id: 'toolu_read_1', name: 'read_file', input: { path: 'docs/notes.md' } }], stop_reason: 'tool_use' };
  if (results === 1) return { content: [{ type: 'tool_use', id: 'toolu_prop_1', name: 'propose_change', input: { summary: 'Update the notes line', files: [{ path: 'docs/notes.md', new_content: '# Notes\n\nNew line from the agent.\n' }] } }], stop_reason: 'tool_use' };
  return { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' };
}

/** axe on the current state; returns every violation so the caller can log non-blocking ones. */
async function axeScan(page, label, soft) {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const bad = res.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const lines = bad.map((v) => `${label}: ${v.id} [${v.impact}] (${v.nodes.length}) ${v.nodes[0]?.target}`);
  if (soft) soft.push(...lines); else assert.deepEqual(lines, [], `axe ${label}`);
  return res.violations;
}
const noOverflow = async (page, label) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(sw <= iw, `${label}: scrollWidth ${sw} > innerWidth ${iw}`);
};

before(async () => {
  stack = await startStack();
  stack.anthropic.setScript(agentScript);
  stack.supabase.addUser({ email: ADMIN, role: 'super_admin' });
  stack.supabase.addUser({ email: USER, role: 'user' });
});
after(async () => { await stack?.stop(); });

async function searchPantry(page, items) {
  for (const ing of items) { await page.locator('#pantry-input').fill(ing); await page.locator('#pantry-input').press('Enter'); }
  await page.locator('#find-btn').click();
  await page.locator('#results-body .recipe-card').first().waitFor({ timeout: 20_000 });
}

test('results at 390 px: title links >= 44 px tall, no overflow, axe clean; recipe axe clean', async () => {
  const context = await phoneContext(stack.browser);
  await routeImages(context);
  const page = await context.newPage();
  await signIn(page, USER, '/');
  await page.locator('#find-btn').waitFor();
  assert.equal(await page.evaluate(() => window.innerWidth), 390);
  await searchPantry(page, ['chicken', 'garlic']);
  await noOverflow(page, 'results');
  const links = page.locator('#results-body .recipe-card h3 a');
  const n = await links.count();
  assert.ok(n >= 3, `got ${n} result cards`);
  for (let i = 0; i < n; i++) {
    const box = await links.nth(i).boundingBox();
    assert.ok(box.height >= 44, `card ${i} title link is ${box.height}px tall (< 44)`);
  }
  await axeScan(page, 'results');
  await links.first().click();
  await page.locator('#recipe-title').waitFor({ timeout: 15_000 });
  await noOverflow(page, 'recipe');
  await axeScan(page, 'recipe');
  await context.close();
});

test('offline banner does not overlap the ingredient input (top of page and after scrolling)', async () => {
  const context = await phoneContext(stack.browser);
  await routeImages(context);
  const page = await context.newPage();
  await signIn(page, USER, '/');
  await page.locator('#find-btn').waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.locator('#offline-banner').waitFor({ state: 'visible' });
  const overlap = async (label) => {
    const b = await page.locator('#offline-banner').boundingBox();
    const i = await page.locator('#pantry-input').boundingBox();
    const hit = b.x < i.x + i.width && b.x + b.width > i.x && b.y < i.y + i.height && b.y + b.height > i.y;
    assert.ok(!hit, `${label}: banner ${JSON.stringify(b)} overlaps ingredient input ${JSON.stringify(i)}`);
  };
  await overlap('top');
  await page.locator('#pantry-input').scrollIntoViewIfNeeded();
  await overlap('after scrollIntoView');
  await page.locator('#pantry-input').focus();
  await overlap('input focused');
  await noOverflow(page, 'offline home');
  await context.setOffline(false);
  await context.close();
});

test('console proposal at 390 px: no literal "null", Approve inside the viewport, no overflow, Esc blocked while committing, axe clean', async () => {
  const context = await phoneContext(stack.browser);
  const page = await context.newPage();
  const soft = []; // failures collected so one real bug does not hide the other assertions; asserted empty at the end
  await signIn(page, ADMIN, '/console/');
  await page.locator('#agent-list .agent-card').nth(12).waitFor();
  await page.locator('#console-app').evaluate((n) => n.querySelectorAll('details').forEach((d) => { d.open = false; }));
  await noOverflow(page, 'console agent list');
  await axeScan(page, 'console agent list (phone)');
  context.problems.length = 0; // axe-core injects inline styles, which our CSP (correctly) blocks

  await page.getByRole('button', { name: 'Ask Milo to propose a change' }).click();
  await page.locator('#propose-input').fill('Update the notes line.');
  await page.locator('#propose-send').click();
  await page.locator('#proposal table.diff').waitFor({ timeout: 30_000 });

  // No literal "null" anywhere in the proposal panel (text, attributes, aria-labels).
  const panelText = await page.locator('#proposal').innerText();
  assert.doesNotMatch(panelText, /\bnull\b/i, `proposal text contains "null":\n${panelText}`);
  const attrs = await page.locator('#proposal').evaluate((root) => [...root.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.value)).filter((v) => /\bnull\b/.test(v)));
  assert.deepEqual(attrs, [], 'attribute values containing "null"');

  await noOverflow(page, 'proposal');
  const approve = page.locator('#proposal').getByRole('button', { name: 'Approve' });
  await approve.scrollIntoViewIfNeeded();
  const vp = page.viewportSize();
  const box = await approve.boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height, `Approve outside the ${vp.width}x${vp.height} viewport: ${JSON.stringify(box)}`);
  assert.ok(box.height >= 44, `Approve is ${box.height}px tall`);
  await axeScan(page, 'proposal (phone)', soft);
  context.problems.length = 0;

  // Delay the approve request in the browser so the commit is provably in flight when Esc is pressed.
  let release; const gate = new Promise((r) => { release = r; });
  let seen = 0;
  await page.route('**/api/proposals/*/approve', async (route) => { seen++; await gate; await route.continue(); });
  await approve.click();
  await page.locator('#approve-dialog[open]').waitFor();
  await axeScan(page, 'approve dialog (phone)', soft);
  context.problems.length = 0;
  const writesBefore = stack.github.writes().length;
  await page.locator('#approve-commit').click();
  await page.waitForFunction(() => document.getElementById('approve-commit').disabled);
  assert.equal(seen, 1, 'approve request is in flight');
  // Two quick Esc presses: Chromium lets a page cancel the close request only once per user activation.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  if (!(await page.locator('#approve-dialog').evaluate((d) => d.open))) soft.push('Esc pressed twice closed the Approve dialog while the commit was in flight (console.js: re-open it from the close handler while `committing`)');
  assert.equal(await page.locator('#approve-cancel').isDisabled(), true, 'Cancel disabled while committing');
  assert.equal(stack.github.writes().length, writesBefore, 'no GitHub write before the delayed request is released');
  release();
  await page.locator('#proposal', { hasText: 'Netlify is deploying' }).waitFor({ timeout: 15_000 });
  assert.equal(await page.locator('#approve-dialog').evaluate((d) => d.open), false, 'dialog closes after the commit');
  assert.equal(seen, 1, 'exactly one approve request');
  assert.equal(stack.github.file('docs/notes.md'), '# Notes\n\nNew line from the agent.\n');
  assert.doesNotMatch(await page.locator('#proposal').innerText(), /\bnull\b/i, 'committed state contains "null"');
  await noOverflow(page, 'committed proposal');
  assert.deepEqual(context.problems, []);
  await context.close();
  assert.deepEqual(soft, [], 'accessibility / dialog failures');
});

test('offline cold launch: a brand-new tab opens a viewed recipe (/recipe/?id=...) from the service worker caches', async () => {
  const context = await phoneContext(stack.browser);
  await routeImages(context);
  const page = await context.newPage();
  await signIn(page, USER, '/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.goto(`${BASE}/recipe/?id=52772`);
  await page.locator('#recipe-title').waitFor({ timeout: 15_000 });
  await page.close();
  await context.setOffline(true);
  const fresh = await context.newPage(); // cold: no JS state, only what the service worker cached
  await fresh.goto(`${BASE}/recipe/?id=52772`);
  await fresh.locator('#recipe-title').waitFor({ timeout: 15_000 });
  assert.match(await fresh.locator('#recipe-title').textContent(), /Teriyaki Chicken/);
  await fresh.locator('#offline-banner').waitFor({ state: 'visible' });
  assert.ok(await fresh.locator('ol.method li').count() >= 2, 'instructions available offline');
  await noOverflow(fresh, 'offline recipe');
  assert.deepEqual(context.problems, []);
  await context.setOffline(false);
  await context.close();
});
