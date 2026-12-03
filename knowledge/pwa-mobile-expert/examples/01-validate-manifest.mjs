// Worked example 1: check a manifest against the Chromium install criteria listed on MDN
// (https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
// plus FoodAI's own rules (maskable icon, id, iOS-safe display).
// Run: node 01-validate-manifest.mjs [path/to/manifest.webmanifest]
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

export function checkManifest(m) {
  const errors = [], warnings = [];
  if (!m.name && !m.short_name) errors.push('name or short_name is required');
  const sizes = (m.icons ?? []).filter((i) => (i.purpose ?? 'any').split(' ').includes('any')).flatMap((i) => (i.sizes ?? '').split(' '));
  for (const s of ['192x192', '512x512']) if (!sizes.includes(s)) errors.push(`icons must include ${s} (purpose any)`);
  if (!m.start_url) errors.push('start_url is required');
  if (!m.display && !m.display_override) errors.push('display or display_override is required');
  if (m.prefer_related_applications === true) errors.push('prefer_related_applications must be false or absent');
  if (m.display && !['standalone', 'fullscreen', 'minimal-ui', 'browser'].includes(m.display)) errors.push(`unknown display "${m.display}"`);
  if (m.display && m.display !== 'standalone') warnings.push('iOS/iPadOS only supports standalone (web.dev)');
  if (!(m.icons ?? []).some((i) => (i.purpose ?? '').includes('maskable'))) warnings.push('add a maskable icon for Android launchers');
  if (!m.id) warnings.push('set id so the app identity is stable');
  if (m.scope && m.start_url && !new URL(m.start_url, 'https://x/').pathname.startsWith(new URL(m.scope, 'https://x/').pathname))
    errors.push('start_url must be inside scope');
  return { errors, warnings };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? new URL('./manifest.webmanifest', import.meta.url);
  const good = checkManifest(JSON.parse(await readFile(file, 'utf8')));
  assert.deepEqual(good, { errors: [], warnings: [] });

  const bad = checkManifest({ short_name: 'Cook', icons: [{ src: '/i.png', sizes: '512x512', purpose: 'maskable' }], display: 'fullscreen', prefer_related_applications: true });
  assert.deepEqual(bad.errors, ['icons must include 192x192 (purpose any)', 'icons must include 512x512 (purpose any)', 'start_url is required', 'prefer_related_applications must be false or absent']);
  assert.ok(bad.warnings.includes('iOS/iPadOS only supports standalone (web.dev)'));
  console.log('OK example manifest passes; a broken one is caught with', bad.errors.length, 'errors');
}
