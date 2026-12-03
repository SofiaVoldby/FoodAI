// Worked example 1: turn a TheMealDB lookup.php response into what the recipe page shows.
// Rules from https://www.themealdb.com/AGENTS.md (pair strIngredientN with strMeasureN,
// keep order, trim, skip null/empty, never invent measures) and the observed "\r\n" in instructions.
// Run: node 01-parse-meal-record.mjs
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

/** Returns the first meal, or null for {"meals":null} and legacy string/object shapes. */
export function firstMeal(body) {
  return Array.isArray(body?.meals) && body.meals.length > 0 ? body.meals[0] : null;
}

export function ingredients(meal) {
  const out = [];
  for (let n = 1; n <= 20; n++) {
    const name = (meal[`strIngredient${n}`] ?? '').trim();
    if (!name) continue;                                  // "" and null both mean "empty slot"
    const measure = (meal[`strMeasure${n}`] ?? '').trim(); // may be "" even if the ingredient exists
    out.push({ name, measure });
  }
  return out;
}

export function steps(instructions) {
  return (instructions ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^step\s*\d+[:.)]?\s*/i, ''))
    .filter(Boolean);
}

export function imageSrcset(thumb) {
  if (!thumb) return null;
  return `${thumb}/small 200w, ${thumb}/medium 350w, ${thumb}/large 500w`;
}

export function toRecipeView(body) {
  const meal = firstMeal(body);
  if (!meal) return null;
  return {
    id: String(meal.idMeal),
    title: meal.strMeal,
    category: meal.strCategory ?? null,
    area: meal.strArea ?? null,
    ingredients: ingredients(meal),
    steps: steps(meal.strInstructions),
    srcset: imageSrcset(meal.strMealThumb),
    youtube: meal.strYoutube || null,
    source: meal.strSource || null,
    sourcePage: `https://www.themealdb.com/meal/${meal.idMeal}`,
    attribution: 'Recipe data and imagery: TheMealDB (https://www.themealdb.com/)',
  };
}

// ---- Proof on the real recorded response (observed 2026-12-03); runs only when executed directly ----
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const body = JSON.parse(await readFile(new URL('./fixtures/lookup-52772.json', import.meta.url)));
  const view = toRecipeView(body);

  assert.equal(view.title, 'Teriyaki Chicken Casserole');
  assert.equal(view.ingredients.length, 9);                 // slots 10-15 are "", 16-20 are null
  assert.deepEqual(view.ingredients[0], { name: 'soy sauce', measure: '3/4 cup' });
  assert.deepEqual(view.ingredients[7], { name: 'stir-fry vegetables', measure: '1 (12 oz.)' });
  assert.ok(view.steps.length > 3 && view.steps.every((s) => !s.includes('\r')));
  assert.match(view.srcset, /\/small 200w, .*\/medium 350w, .*\/large 500w$/);
  assert.equal(toRecipeView({ meals: null }), null);
  assert.equal(toRecipeView({ meals: 'Invalid API key' }), null); // legacy string shape
  assert.deepEqual(ingredients({ strIngredient1: ' Salt ', strMeasure1: null }), [{ name: 'Salt', measure: '' }]);

  console.log('OK parsed', view.ingredients.length, 'ingredients and', view.steps.length, 'steps');
  console.log('OK first step:', view.steps[0]);
}
