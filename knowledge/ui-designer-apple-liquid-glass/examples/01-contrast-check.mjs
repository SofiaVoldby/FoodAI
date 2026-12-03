// Worked example 1: check every token pair against WCAG 2.2 AA, including text on glass
// composited over the worst-case backdrop (pure white and pure black).
// Formulas: https://www.w3.org/TR/WCAG22/#dfn-relative-luminance and #dfn-contrast-ratio.
// Run: node 01-contrast-check.mjs [tokens.css]
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

export function parseColor(v) {
  v = v.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4), 16), a: 1 };
  m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)$/.exec(v);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: +m[4] };
  throw new Error(`unsupported colour ${v}`);
}
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const ratio = (x, y) => { const [a, b] = [luminance(x), luminance(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05); };
export const over = (top, back) => ({ r: top.a * top.r + (1 - top.a) * back.r, g: top.a * top.g + (1 - top.a) * back.g, b: top.a * top.b + (1 - top.a) * back.b, a: 1 });

function tokens(css, scheme) {
  const block = scheme === 'dark' ? css.slice(css.indexOf('@media (prefers-color-scheme: dark)')) : css.slice(0, css.indexOf('@media'));
  const out = {};
  for (const [, k, v] of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) if (/^(#|rgb)/.test(v.trim())) out[k] = parseColor(v);
  return scheme === 'dark' ? { ...tokens(css, 'light'), ...out } : out;
}

const PAIRS = [
  // [foreground, background, minimum, why]
  ['label', 'bg', 4.5, 'body text'], ['label', 'surface', 4.5, 'body text on cards'],
  ['label-secondary', 'surface', 4.5, 'secondary text'], ['label-secondary', 'bg', 4.5, 'secondary text'],
  ['on-tint', 'tint', 4.5, 'primary button label'], ['tint', 'surface', 4.5, 'tinted link text'],
  ['have', 'surface', 4.5, '"Have" badge text'], ['missing', 'surface', 4.5, '"Missing" badge text'],
  ['separator', 'surface', 3, 'input/chip borders (1.4.11)'], ['focus', 'surface', 3, 'focus ring (1.4.11)'], ['focus', 'bg', 3, 'focus ring (1.4.11)'],
];
const BACKDROPS = { white: parseColor('#ffffff'), black: parseColor('#000000') };

export async function check(file) {
  const css = await readFile(file, 'utf8');
  const rows = [];
  for (const scheme of ['light', 'dark']) {
    const t = tokens(css, scheme);
    for (const [fg, bg, min, why] of PAIRS) rows.push({ scheme, pair: `${fg} on ${bg}`, ratio: ratio(t[fg], t[bg]), min, why });
    for (const [name, back] of Object.entries(BACKDROPS)) {
      const shown = over(t.glass, back);
      rows.push({ scheme, pair: `glass-label on glass over ${name}`, ratio: ratio(t['glass-label'], shown), min: 4.5, why: 'toolbar text, worst-case backdrop' });
    }
  }
  return rows;
}

// ---- Proof ----
assert.equal(ratio(parseColor('#000000'), parseColor('#ffffff')).toFixed(1), '21.0');
assert.equal(ratio(parseColor('#777777'), parseColor('#ffffff')).toFixed(2), '4.48');   // the classic "just fails" grey
const rows = await check(process.argv[2] ?? new URL('./tokens.css', import.meta.url));
for (const r of rows) console.log(`${r.ratio >= r.min ? 'ok  ' : 'FAIL'} ${r.scheme.padEnd(5)} ${r.pair.padEnd(40)} ${r.ratio.toFixed(2)}:1 (need ${r.min}) ${r.why}`);
assert.ok(rows.every((r) => r.ratio >= r.min), 'all token pairs meet WCAG AA');

// Show why the worst-case rule matters: a "pretty" 40% glass fails over a black photo.
const thin = over(parseColor('rgb(255 255 255 / 0.4)'), BACKDROPS.black);
const thinRatio = ratio(parseColor('#1c1c1e'), thin);
assert.ok(thinRatio < 4.5);
console.log(`OK all ${rows.length} pairs pass; a 40% white glass would give only ${thinRatio.toFixed(2)}:1 over black`);
