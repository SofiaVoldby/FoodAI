// U: matching (owner mealdb-api-expert). Fixtures recorded from TheMealDB with test key "1".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { normalise, match, ingredients, steps, scoreMeal, rank, rankCandidates, cleanPantry, isStaple, ingredientKind, summaryLine } from '../../netlify/functions/_lib/matching.mjs';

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
    // weights: soy sauce + ground ginger are seasonings (0.4), water a staple (0.25), the other 6 main (1).
    // earned: soy sauce 0.4 + brown sugar 1 + minced garlic 1 + chicken breasts 0.75 (probably) = 3.15 of 7.05 → 45
    expect(s.score).toBe(45);
    expect(s.summary).toBe('You have 4 of 9 ingredients, 5 missing (3 main, 2 seasonings or basics)');
    expect(s.missingCount).toBe(5);
    expect(s.mainMissing).toBe(3);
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

describe('main ingredients weigh more than spices and seasonings', () => {
  const meal = (names: string[]) => Object.fromEntries([['idMeal', '1'], ['strMeal', 'Test'],
    ...names.flatMap((n, i) => [[`strIngredient${i + 1}`, n], [`strMeasure${i + 1}`, '1']])]);
  const dish = meal(['chicken', 'rice', 'onion', 'ground cumin', 'paprika', 'salt']);
  it('classifies ingredients', () => {
    expect(ingredientKind('chicken')).toBe('main');
    expect(ingredientKind('Ground Cumin')).toBe('seasoning');
    expect(ingredientKind('dried oregano')).toBe('seasoning');
    expect(ingredientKind('taco seasoning')).toBe('seasoning');
    expect(ingredientKind('ground ginger')).toBe('seasoning');
    expect(ingredientKind('ginger')).toBe('main');
    expect(ingredientKind('ground beef')).toBe('main');
    expect(ingredientKind('baking powder')).toBe('main');
    expect(ingredientKind('salt')).toBe('staple');
    for (const n of ['Dark Soy Sauce', 'Thai Fish Sauce', 'Beef Stock Cubes', 'Chicken Stock Cube', 'Bouillon Cubes']) expect(ingredientKind(n)).toBe('seasoning');
  });
  it('missing a main ingredient lowers the score more than missing a spice', () => {
    const missingMain = scoreMeal(dish, ['rice', 'onion', 'ground cumin', 'paprika', 'salt']); // no chicken
    const missingSpice = scoreMeal(dish, ['chicken', 'rice', 'onion', 'paprika', 'salt']); // no cumin
    expect(missingSpice.score).toBeGreaterThan(missingMain.score);
    expect(missingMain.score).toBe(Math.round((100 * (2 + 0.4 * 2 + 0.25)) / (3 + 0.8 + 0.25)));
    expect(missingSpice.score).toBe(Math.round((100 * (3 + 0.4 + 0.25)) / (3 + 0.8 + 0.25)));
  });
  it('ranks the recipe missing only a spice above the one missing a main ingredient', () => {
    const a = { ...scoreMeal(dish, ['rice', 'onion', 'ground cumin', 'paprika', 'salt']), title: 'A' };
    const b = { ...scoreMeal(dish, ['chicken', 'rice', 'onion', 'paprika', 'salt']), title: 'B' };
    expect(rank([a, b]).map((r: any) => r.title)).toEqual(['B', 'A']);
  });
  it('summary line says how many you have and how many are missing', () => {
    expect(scoreMeal(dish, ['chicken', 'rice', 'onion', 'ground cumin', 'paprika', 'salt']).summary).toBe('You have 6 of 6 ingredients, nothing missing');
    expect(scoreMeal(dish, ['rice', 'onion', 'ground cumin', 'paprika', 'salt']).summary).toBe('You have 5 of 6 ingredients, 1 missing (a main ingredient)');
    expect(scoreMeal(dish, ['chicken', 'rice', 'onion', 'paprika']).summary).toBe('You have 4 of 6 ingredients, 2 missing (only seasonings or basics)');
    expect(summaryLine(0, 0, 0, 0)).toBe('No ingredients listed.');
  });
});

describe('ingredient classification on real TheMealDB ingredient names (tests/fixtures/mealdb/list-i.json)', () => {
  it('bulk items with a seasoning-looking word stay main', () => {
    for (const name of ['Coconut Flakes', 'Oat flakes', 'Cocoa Powder', 'Baking Powder', 'Custard Powder', 'Coconut Milk', 'Cream Cheese', 'Chicken Breast', 'Chickpeas', 'Ground Beef', 'Rice', 'Potatoes']) {
      expect(ingredientKind(name), name).toBe('main');
    }
  });
  it('spices, herbs and seasonings missed before are seasoning', () => {
    for (const name of ['Cloves', 'Ground Cloves', 'Chives', 'Fresh Chives', 'Basil Leaves', 'Cilantro Leaves', 'Tarragon Leaves',
      'Freshly Chopped Parsley', 'Seasoning', 'Whole black peppercorns', 'Szechuan Peppercorns', 'Green Cardamom Pods',
      'Juniper Berries', 'Garlic Granules', 'Celery Salt', 'Red Chilli Flakes', 'Chilli Flakes', 'Dried Oregano']) {
      expect(ingredientKind(name), name).toBe('seasoning');
    }
  });
  it('"cloves" and "chives" are not singularised to "clof" / "chif"', () => {
    expect(normalise('Cloves')).toBe('clove');
    expect(normalise('Chives')).toBe('chive');
    expect(normalise('Garlic Cloves')).toBe('garlic');
    expect(match('clove', 'Cloves')).toBe('exact');
    expect(match('chive', 'Chives')).toBe('exact');
  });
  it('staples and mains from the fixture keep their kind', () => {
    expect(ingredientKind('Salt')).toBe('staple');
    expect(ingredientKind('Black Pepper')).toBe('staple');
    expect(ingredientKind('Water')).toBe('staple');
    expect(ingredientKind('Garlic')).toBe('main');
    expect(ingredientKind('Parmesan')).toBe('main');
  });
});
