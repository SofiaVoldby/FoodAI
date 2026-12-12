// U: matching (owner mealdb-api-expert). Fixtures recorded from TheMealDB with test key "1".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { normalise, match, ingredients, steps, scoreMeal, rank, rankCandidates, cleanPantry, isStaple } from '../../netlify/functions/_lib/matching.mjs';

const fx = (p: string) => JSON.parse(readFileSync(new URL(`../fixtures/mealdb/${p}`, import.meta.url), 'utf8'));
const teriyaki = fx('lookup/52772.json').meals[0];

describe('normalise / match', () => {
  it('lowercases, singularises, maps synonyms', () => {
    expect(normalise('Chicken_Breasts')).toBe('chicken breast');
    expect(normalise('  Tomatoes ')).toBe('tomato');
    expect(normalise('Corn Starch')).toBe('cornstarch');
    expect(normalise('Spring Onions')).toBe('scallion');
    expect(normalise('Asparagus')).toBe('asparagus');
    expect(normalise('Black Pepper')).toBe('pepper');
    expect(normalise('Dishes')).toBe('dish');
  });
  it('exact, probably and no match', () => {
    expect(match('chicken', 'Chicken')).toBe('exact');
    expect(match('chicken', 'chicken breasts')).toBe('probably');
    expect(match('garlic', 'minced garlic')).toBe('exact');
    expect(match('rice', 'soy sauce')).toBe(null);
    expect(match('', 'rice')).toBe(null);
  });
  it('staples', () => {
    expect(isStaple('Sea Salt')).toBe(true);
    expect(isStaple('Olive Oil')).toBe(true);
    expect(isStaple('Chicken')).toBe(false);
  });
});

describe('recipe record parsing (AGENTS.md pairing rule)', () => {
  it('pairs ingredient N with measure N, keeps order, skips "" and null', () => {
    const list = ingredients(teriyaki);
    expect(list).toHaveLength(9);
    expect(list[0]).toEqual({ name: 'soy sauce', measure: '3/4 cup' });
    expect(ingredients({ strIngredient1: ' Salt ', strMeasure1: null })).toEqual([{ name: 'Salt', measure: '' }]);
    expect(ingredients(null as any)).toEqual([]);
  });
  it('splits instructions and strips STEP prefixes', () => {
    expect(steps('STEP 1\r\nBoil water.\r\n\r\nstep 2: Add pasta.\n3.')).toEqual(['Boil water.', 'Add pasta.']);
    expect(steps(null)).toEqual([]);
    expect(steps(teriyaki.strInstructions).every((s: string) => !s.includes('\r'))).toBe(true);
  });
});

describe('scoreMeal', () => {
  it('scores 0–100 with reasons, have and missing', () => {
    const s = scoreMeal(teriyaki, ['chicken', 'soy sauce', 'garlic', 'brown sugar']);
    expect(s.total).toBe(9);
    expect(s.have.map((h: any) => h.name)).toEqual(expect.arrayContaining(['soy sauce', 'brown sugar', 'minced garlic', 'chicken breasts']));
    expect(s.have.find((h: any) => h.name === 'chicken breasts').how).toBe('probably');
    expect(s.missing.map((m: any) => m.name)).toContain('cornstarch');
    // water is a staple (weight 0.25): 3 exact + 1 probably(0.75) = 3.75 of 8.25 → 45
    expect(s.score).toBe(45);
    expect(s.reasons[0]).toBe('You have 4 of 9 ingredients.');
    expect(s.reasons[1]).toMatch(/^Missing: /);
    expect(s.reasons.join(' ')).toMatch(/Probably have: chicken breasts \(you entered chicken\)/);
    expect(s.reasons.join(' ')).toMatch(/Basics like water count less/);
  });
  it('assumed staples count as have', () => {
    const off = scoreMeal(teriyaki, ['chicken']);
    const on = scoreMeal(teriyaki, ['chicken'], { assumeStaples: true });
    expect(on.score).toBeGreaterThan(off.score);
    expect(on.have.find((h: any) => h.name === 'water').how).toBe('staple');
  });
  it('100 when everything is there; 0 with no ingredients', () => {
    const all = ingredients(teriyaki).map((i) => i.name);
    expect(scoreMeal(teriyaki, all).score).toBe(100);
    expect(scoreMeal({ idMeal: '1', strMeal: 'Empty' }, ['x']).score).toBe(0);
  });
  it('rank: highest score first, then fewest missing', () => {
    const a = scoreMeal(teriyaki, ['chicken']);
    const b = scoreMeal({ idMeal: '2', strMeal: 'Plain Rice', strIngredient1: 'rice', strIngredient2: 'water' }, ['rice']);
    expect(rank([a, b])[0].title).toBe('Plain Rice');
  });
});

describe('rankCandidates (union of single-ingredient filters)', () => {
  it('meals found for more pantry ingredients come first; capped', () => {
    const hits: [string, unknown[]][] = [['chicken', fx('filter-i-chicken.json').meals], ['garlic', fx('filter-i-garlic.json').meals], ['soy sauce', fx('filter-i-soy_sauce.json').meals]];
    const c = rankCandidates(hits, 12);
    expect(c).toHaveLength(12);
    expect(c[0].matched.length).toBeGreaterThanOrEqual(c[11].matched.length);
    expect(rankCandidates([['x', [{ idMeal: '1;drop' }, { idMeal: '7' }]]]).map((m) => m.id)).toEqual(['7']);
  });
  it('cleanPantry dedupes by normalised name and caps', () => {
    expect(cleanPantry(['Tomatoes', 'tomato', ' ', 'Garlic'])).toEqual(['Tomatoes', 'Garlic']);
    expect(cleanPantry(Array.from({ length: 30 }, (_, i) => `item${i}`))).toHaveLength(20);
  });
});

describe('browser copy', () => {
  it('public/js/matching.js is identical to the server module (built by scripts/build.mjs)', () => {
    const a = readFileSync(new URL('../../netlify/functions/_lib/matching.mjs', import.meta.url), 'utf8');
    const b = readFileSync(new URL('../../public/js/matching.js', import.meta.url), 'utf8');
    expect(b).toBe(a);
  });
});
