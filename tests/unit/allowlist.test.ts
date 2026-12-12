// U: the Agent Console allow/deny list and risk flags (owner agent-console-engineer; reviewer security-expert).
// Covers Argus 2026-12-12: B1 (shared UI, CSS, test helpers, vitest config), S4 (case-insensitive deny),
// N1 (manifest), S3 (invisible characters). The approve-time re-check is covered by AP7 in console.test.ts.
import { describe, it, expect } from 'vitest';
import { checkPath, checkFiles, riskFlags, WRITE_DENY } from '../../netlify/functions/_lib/allowlist.ts';

const denied = (p: string) => expect(checkPath(p, 'write'), p).toBe('path is on the deny list');
const allowed = (p: string) => expect(checkPath(p, 'write'), p).toBe(null);

describe('WRITE_DENY (B1, N1, S2)', () => {
  it('denies the shared UI code and styles that the auth and console pages load', () => {
    for (const p of ['public/js/ui.js', 'public/js/app-shell.js', 'public/css/app.css', 'public/css/tokens.css', 'public/css/new/extra.css']) denied(p);
  });
  it('denies test helpers and the Vitest config (they run automatically next to env vars)', () => {
    for (const p of ['tests/helpers/env.mjs', 'tests/helpers/global-setup.mjs', 'tests/helpers/new.mjs', 'vitest.config.mjs', 'vitest.config.ts', 'vitest.config.js']) denied(p);
  });
  it('denies the PWA manifest and the existing entries', () => {
    for (const p of ['public/manifest.webmanifest', 'public/_headers', 'public/_redirects', 'public/js/matching.js', 'public/sw.js',
      '.claude/agents/x.md', 'netlify/functions/meals.mts', 'netlify.toml', 'package.json', 'package-lock.json', 'scripts/build.mjs',
      '.github/workflows/x.yml', 'public/.env', 'supabase/migrations/x.sql', 'public/auth/index.html', 'public/js/auth/session.js',
      'public/console/index.html', 'public/js/console/app.js', 'public/vendor/supabase.mjs']) denied(p);
  });
  it('still allows ordinary app files next to the new entries (exact names, not prefixes)', () => {
    for (const p of ['public/js/home.js', 'public/js/ui-helpers.js', 'public/js/app-shell-notes.js', 'public/cssx/a.css', 'public/index.html',
      'public/recipe/index.html', 'tests/unit/new.test.ts', 'tests/fixtures/mealdb/x.json', 'docs/notes.md', 'public/manifest.json']) allowed(p);
  });
  it('vitest.config.* is denied even though the repo root is not writable anyway (defence in depth)', () => {
    expect(WRITE_DENY.some((re) => re.test('vitest.config.mjs'))).toBe(true);
  });
});

describe('S4: deny rules are case-insensitive', () => {
  it('every WRITE_DENY regex carries the i flag', () => {
    for (const re of WRITE_DENY) expect(re.flags, re.source).toContain('i');
  });
  it('mixed-case variants of deny-listed paths are refused', () => {
    for (const p of ['public/Console/x.js', 'public/CONSOLE/index.html', 'public/js/Console/app.js', 'public/JS/auth/session.js', 'public/Auth/index.html',
      'public/Vendor/supabase.mjs', 'public/SW.js', 'public/Manifest.webmanifest', 'public/CSS/app.css', 'public/js/UI.js', 'public/js/App-Shell.js',
      'public/_HEADERS', 'public/_Redirects', 'public/js/Matching.js', 'tests/Helpers/env.mjs', 'public/.ENV', 'docs/.Env.local']) denied(p);
  });
  it('checkFiles (used again at approve) refuses them too', () => {
    expect(checkFiles([{ path: 'public/Console/x.js', new_content: 'x' }])).toMatch(/deny list/);
    expect(checkFiles([{ path: 'public/css/app.css', new_content: 'x' }])).toMatch(/deny list/);
    expect(checkFiles([{ path: 'public/js/home.js', new_content: 'x' }])).toBe(null);
  });
  it('reads of .env files are refused in any case', () => {
    expect(checkPath('public/.ENV', 'read')).toBe('path is on the deny list');
  });
});

describe('S3: invisible characters are flagged next to the diff', () => {
  const RLO = '‮', LRI = '⁦', PDI = '⁩', ZWSP = '​', BOM = '﻿', WJ = '⁠', ZWJ = '‍';
  it('flags bidi control characters with the first line they were added on', () => {
    const flags = riskFlags(`const ok = true;\nif (isAdmin ${RLO}) { grant(); }\n`, 'const ok = true;\n');
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatch(/bidirectional text control characters/);
    expect(flags[0]).toMatch(/line 2$/);
    expect(riskFlags(`a ${LRI}b${PDI}`)[0]).toMatch(/bidirectional/);
    for (const c of ['‪', '‫', '‬', '‭', '‮', '⁦', '⁧', '⁨', '⁩']) expect(riskFlags(`x${c}`).join(' '), c.codePointAt(0)!.toString(16)).toMatch(/bidirectional/);
  });
  it('flags zero-width characters', () => {
    for (const c of [ZWSP, '‌', ZWJ, WJ, BOM]) expect(riskFlags(`let a${c}dmin = 1;`).join(' '), c.codePointAt(0)!.toString(16)).toMatch(/zero-width characters/);
  });
  it('does not flag characters the old file already had (a kept BOM), but does flag added ones', () => {
    expect(riskFlags(`${BOM}a\nb\n`, `${BOM}a\n`)).toEqual([]);
    const added = riskFlags(`${BOM}a\nb${ZWSP}\n`, `${BOM}a\n`);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/zero-width.*line 2$/);
  });
  it('plain text and ordinary non-ASCII (é, emoji, CJK) raise no flag', () => {
    expect(riskFlags('const name = "Crème brûlée 🍮 拉面";\n')).toEqual([]);
  });
});
