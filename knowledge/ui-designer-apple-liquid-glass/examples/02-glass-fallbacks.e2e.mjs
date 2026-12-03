// Worked example 2: verify glass.css adapts to user settings in Chromium.
// Playwright emulateMedia: https://playwright.dev/docs/api/class-page#page-emulate-media
// Run: node 02-glass-fallbacks.e2e.mjs   (needs playwright)
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const css = (await readFile(new URL('./tokens.css', import.meta.url), 'utf8')) + (await readFile(new URL('./glass.css', import.meta.url), 'utf8'));
const html = `<!doctype html><html lang="en"><head><style>${css}</style></head><body style="margin:0;background:var(--bg)">
<header class="glass-bar"><h1 style="font:600 1.0625rem system-ui;margin:0;flex:1">What Can I Cook?</h1><button class="btn">Install</button></header>
<main style="height:2000px"></main></body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html);
  const style = () => page.locator('.glass-bar').evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, filter: s.backdropFilter, border: s.borderBottomColor };
  });
  const btn = () => page.locator('.btn').evaluate((el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, t: getComputedStyle(el).transitionDuration }; });

  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference', contrast: 'no-preference' });
  let s = await style();
  assert.equal(s.bg, 'rgba(255, 255, 255, 0.78)');
  assert.match(s.filter, /blur\(20px\)/);
  assert.notEqual((await btn()).t, '0s');

  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal((await style()).bg, 'rgba(28, 28, 30, 0.8)');

  await page.emulateMedia({ colorScheme: 'light', contrast: 'more' });
  s = await style();
  assert.equal(s.bg, 'rgb(255, 255, 255)', 'Increase Contrast -> opaque');
  assert.equal(s.filter, 'none');
  assert.equal(s.border, 'rgb(28, 28, 30)');

  await page.emulateMedia({ contrast: 'no-preference', reducedMotion: 'reduce' });
  assert.equal((await btn()).t, '0s', 'no transitions with Reduce Motion');
  const { w, h } = await btn();
  assert.ok(w >= 44 && h >= 44, `touch target ${w}x${h} >= 44x44`);
  console.log('OK glass in light/dark, opaque with Increase Contrast, no motion with Reduce Motion, 44pt targets');
} finally {
  await browser.close();
}
