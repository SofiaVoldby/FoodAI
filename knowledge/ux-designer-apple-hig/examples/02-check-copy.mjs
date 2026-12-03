// Worked example 2: lint state copy against the HIG Alerts copy rules.
// https://developer.apple.com/design/human-interface-guidelines/alerts
//  - titles describe the situation; never just "Error" or an error code
//  - neutral tone, not accusatory; no "OK" on non-informational actions; Cancel is "Cancel"
//  - button titles: 1-2 words (we allow 4 for "Ask Agent to Revise"), title case, no ending punctuation
//  - no alert-style default on confirmations
// Run: node 02-check-copy.mjs
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const SMALL = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or']);
const titleCase = (s) => s.split(' ').every((w, i) => (i > 0 && SMALL.has(w)) || /^[A-Z0-9{]/.test(w));

export function lint(state) {
  const problems = [];
  const all = [state.title, state.message].filter(Boolean).join(' ');
  if (/^(error|oops|uh oh)\b/i.test(state.title ?? '') || /error\s*\d+/i.test(all)) problems.push('title must describe the situation, not say "Error"');
  if (/\b(you (failed|forgot|entered an invalid)|invalid input|illegal)\b/i.test(all)) problems.push('accusatory tone');
  if (/\b(oops|whoops)\b/i.test(all)) problems.push('keep a neutral tone');
  if (state.title && state.title.length > 60) problems.push('title likely wraps past two lines');
  for (const key of ['action', 'cancel']) {
    const b = state[key];
    if (!b) continue;
    if (b.split(' ').length > 4) problems.push(`button "${b}" too long`);
    if (/[.!?]$/.test(b)) problems.push(`button "${b}" has ending punctuation`);
    if (!titleCase(b)) problems.push(`button "${b}" should be title case`);
    if (/^(ok|yes|no)$/i.test(b) && state.surface !== 'status') problems.push(`button "${b}" is vague; use a verb`);
  }
  if (state.cancel && state.cancel !== 'Cancel') problems.push('cancel button must be titled "Cancel"');
  if (state.surface === 'dialog' && state.default_button) problems.push('confirmation should have no default button so people read it');
  if (['inline', 'dialog'].includes(state.surface) && !state.title) problems.push('inline/dialog states need a title');
  return problems;
}

const { states } = JSON.parse(await readFile(new URL('./02-state-copy.json', import.meta.url), 'utf8'));
const report = states.map((s) => [s.id, lint(s)]);
for (const [id, p] of report) console.log(`${p.length ? 'FAIL' : 'ok  '} ${id}${p.length ? ': ' + p.join('; ') : ''}`);
assert.ok(report.every(([, p]) => p.length === 0));

// The linter catches the anti-patterns HIG names:
assert.deepEqual(lint({ surface: 'dialog', title: 'Error 329347 occurred', action: 'OK', default_button: 'OK' }), [
  'title must describe the situation, not say "Error"', 'button "OK" is vague; use a verb', 'confirmation should have no default button so people read it']);
assert.deepEqual(lint({ surface: 'inline', title: 'Oops', message: 'You entered an invalid ingredient.', action: 'try again!' }), [
  'title must describe the situation, not say "Error"', 'accusatory tone', 'keep a neutral tone', 'button "try again!" has ending punctuation', 'button "try again!" should be title case']);
console.log(`OK ${states.length} states pass the HIG copy rules; known anti-patterns are flagged`);
