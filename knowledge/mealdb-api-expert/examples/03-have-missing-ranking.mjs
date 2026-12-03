// Worked example 3: FoodAI's own have/missing matching (TheMealDB does not do this).
// Filter by one ingredient (free tier), look up each result, then score against the pantry.
// AGENTS.md: "Never imply that an ingredient-filter response proves a user has everything needed;
// perform a full meal lookup first."  Matching rules: docs/01 §1.6.
// Run: node 03-have-missing-ranking.mjs
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { ingredients } from './01-parse-meal-record.mjs';
import { fileURLToPath } from 'node:url';

const SINGULAR = [[/ies$/, 'y'], [/oes$/, 'o'], [/ves$/, 'f'], [/([^s])s$/, '$1']];
const SYNONYMS = new Map([['corn starch', 'cornstarch'], ['corn flour', 'cornstarch'], ['minced garlic', 'garlic'], ['ground ginger', 'ginger']]);

export function normalise(s) {
  let t = s.toLowerCase().replace(/_/g, ' ').replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, ' ').trim();
  t = t.split(' ').map((w) => SINGULAR.reduce((acc, [re, rep]) => (acc === w ? w.replace(re, rep) : acc), w)).join(' ');
  return SYNONYMS.get(t) ?? t;
}

/** 'exact' | 'probably' | null */
export function match(pantryItem, ingredient) {
  const a = normalise(pantryItem), b = normalise(ingredient);
  if (a === b) return 'exact';
  const wordsA = a.split(' '), wordsB = b.split(' ');
  const contains = (big, small) => small.every((w) => big.includes(w));
  return contains(wordsB, wordsA) || contains(wordsA, wordsB) ? 'probably' : null;
}

export function score(meal, pantry, { assumeStaples = false } = {}) {
  const staples = new Set(['salt', 'pepper', 'water', 'oil']);
  const have = [], missing = [];
  for (const { name } of ingredients(meal)) {
    if (assumeStaples && staples.has(normalise(name))) { have.push({ name, how: 'staple' }); continue; }
    const how = pantry.map((p) => match(p, name)).find(Boolean) ?? null;
    (how ? have : missing).push(how ? { name, how } : { name });
  }
  const total = have.length + missing.length;
  return { id: meal.idMeal, title: meal.strMeal, have, missing, total, ratio: total ? have.length / total : 0 };
}

export const rank = (scored) =>
  [...scored].sort((x, y) => x.missing.length - y.missing.length || y.ratio - x.ratio || x.title.localeCompare(y.title));

// ---- Proof (only when run directly) ----
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(normalise('Chicken_Breasts'), 'chicken breast');
  assert.equal(normalise('Tomatoes'), 'tomato');
  assert.equal(normalise('Corn Starch'), 'cornstarch');
  assert.equal(match('chicken', 'chicken breasts'), 'probably');
  assert.equal(match('garlic', 'minced garlic'), 'exact');      // via synonym table
  assert.equal(match('rice', 'soy sauce'), null);

  const meal = JSON.parse(await readFile(new URL('./fixtures/lookup-52772.json', import.meta.url))).meals[0];
  const pantry = ['chicken', 'soy sauce', 'garlic', 'brown rice', 'brown sugar'];
  const s = score(meal, pantry, { assumeStaples: true });
  assert.equal(s.total, 9);
  assert.deepEqual(s.missing.map((m) => m.name), ['ground ginger', 'cornstarch', 'stir-fry vegetables']);
  assert.equal(s.have.find((h) => h.name === 'chicken breasts').how, 'probably'); // UI says "probably have"

  const other = { idMeal: 'x', strMeal: 'Plain Rice', strIngredient1: 'brown rice', strMeasure1: '1 cup', strIngredient2: 'water', strMeasure2: '2 cups' };
  const ranked = rank([s, score(other, pantry, { assumeStaples: true })]);
  assert.equal(ranked[0].title, 'Plain Rice');                  // 0 missing beats 3 missing

  const summaries = JSON.parse(await readFile(new URL('./fixtures/filter-ingredient-salmon.json', import.meta.url))).meals;
  assert.equal(summaries.length, 8);
  assert.ok(summaries.every((m) => !('strIngredient1' in m)), 'filter results are summaries: lookup before scoring');

  console.log(`OK ${s.title}: have ${s.have.length} of ${s.total}, missing: ${s.missing.map((m) => m.name).join(', ')}`);
  console.log('OK ranking puts fewest-missing first:', ranked.map((r) => r.title).join(' > '));
}
