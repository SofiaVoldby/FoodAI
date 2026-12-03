// Worked example 1: table-driven Vitest unit tests for the matching rules (docs/01 §1.6).
// Tests the real implementation from the mealdb-api-expert knowledge example.
// Run: npx vitest run 01-normalise.test.mjs
import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { normalise, match, score, rank } from '../../mealdb-api-expert/examples/03-have-missing-ranking.mjs';
import { ingredients, toRecipeView } from '../../mealdb-api-expert/examples/01-parse-meal-record.mjs';

const fixture = async (name) =>
  JSON.parse(await readFile(new URL(`../../mealdb-api-expert/examples/fixtures/${name}`, import.meta.url)));

describe('normalise', () => {
  it.each([
    ['Chicken_Breasts', 'chicken breast'],
    ['  Tomatoes ', 'tomato'],
    ['Bay Leaves', 'bay leaf'],
    ['Corn Starch', 'cornstarch'],
    ['crème fraîche', 'crème fraîche'],     // keeps accented letters
  ])('%s -> %s', (input, expected) => expect(normalise(input)).toBe(expected));
});

describe('match', () => {
  it.each([
    ['garlic', 'minced garlic', 'exact'],      // synonym table
    ['chicken', 'chicken breasts', 'probably'],
    ['rice', 'soy sauce', null],
    ['pepper', 'peppermint', null],             // whole words only, no substring matches
  ])('pantry %s vs %s', (p, i, expected) => expect(match(p, i)).toBe(expected));
});

describe('recipe parsing on recorded fixtures', () => {
  it('skips "" and null ingredient slots, keeps order and blank measures', async () => {
    const meal = (await fixture('lookup-52772.json')).meals[0];
    const list = ingredients(meal);
    expect(list).toHaveLength(9);
    expect(list.at(-1)).toEqual({ name: 'brown rice', measure: '3 cups' });
  });
  it.each([[{ meals: null }], [{ meals: 'Invalid API key' }], [{ meals: {} }], [{}]])('treats %j as no result', (body) => {
    expect(toRecipeView(body)).toBeNull();
  });
});

describe('ranking', () => {
  it('puts fewest missing first, then highest share', async () => {
    const teriyaki = (await fixture('lookup-52772.json')).meals[0];
    const plain = { idMeal: '1', strMeal: 'Plain Rice', strIngredient1: 'brown rice', strMeasure1: '1 cup' };
    const ranked = rank([score(teriyaki, ['brown rice']), score(plain, ['brown rice'])]);
    expect(ranked.map((r) => r.title)).toEqual(['Plain Rice', 'Teriyaki Chicken Casserole']);
    expect(ranked[1].missing.length).toBe(8);
  });
});
