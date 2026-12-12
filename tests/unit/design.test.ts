// Sable's extra token pairs (badges, diff rows) on top of the knowledge contrast checker. WCAG 2.2 AA 1.4.3 / 1.4.11.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseColor, ratio } from '../../knowledge/ui-designer-apple-liquid-glass/examples/01-contrast-check.mjs';

const css = readFileSync(new URL('../../public/css/tokens.css', import.meta.url), 'utf8');
const block = (dark: boolean) => (dark ? css.slice(css.indexOf('@media (prefers-color-scheme: dark)')) : css.slice(0, css.indexOf('@media')));
const tokens = (dark: boolean) => {
  const out: Record<string, any> = {};
  for (const src of dark ? [block(false), block(true)] : [block(false)]) for (const [, k, v] of src.matchAll(/--([\w-]+):\s*([^;]+);/g)) if (/^#[0-9a-f]{6}$/i.test(v.trim())) out[k] = parseColor(v);
  return out;
};
const PAIRS: [string, string, number][] = [
  ['have', 'have-bg', 4.5], ['probably', 'probably-bg', 4.5], ['missing', 'missing-bg', 4.5],
  ['label', 'diff-add-bg', 4.5], ['label', 'diff-del-bg', 4.5], ['label-secondary', 'surface-2', 4.5],
  ['tint', 'tint-soft', 4.5], ['label', 'fill', 4.5], ['tint', 'bg', 4.5], ['separator', 'bg', 3],
];
describe('extra token contrast', () => {
  for (const dark of [false, true]) for (const [fg, bg, min] of PAIRS) {
    it(`${dark ? 'dark' : 'light'} ${fg} on ${bg} ≥ ${min}`, () => {
      const t = tokens(dark);
      expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(min);
    });
  }
});
