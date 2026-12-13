// FoodAI recipe matching (owner: mealdb-api-expert). Pure functions, no network, no DOM.
// SOURCE OF TRUTH. `node scripts/build.mjs` copies this file to public/js/matching.js for the recipe page;
// tests/unit/matching.test.ts fails if the two differ. The server never imports the public/ copy.
//
// TheMealDB does not compare a recipe with a pantry (docs/01 §1.6). AGENTS.md: "pair strIngredientN with
// strMeasureN for the same value of N, keep the original order, trim whitespace, and ignore null or empty
// ingredient slots" and "Never imply that an ingredient-filter response proves a user has everything needed;
// perform a full meal lookup first." https://www.themealdb.com/AGENTS.md

export const MAX_PANTRY = 20; // ingredients used for scoring
export const MAX_FILTER_INGREDIENTS = 5; // filter.php calls per search (free tier: one ingredient per call)
export const MAX_LOOKUPS = 12; // lookup.php calls per search
export const MAIN_WEIGHT = 1; // a main ingredient (meat, fish, vegetables, pasta, dairy, …)
export const SEASONING_WEIGHT = 0.4; // spices, dried herbs and seasonings: missing one lowers the score far less
export const STAPLE_WEIGHT = 0.25; // salt, pepper, water, oil count a quarter of a main ingredient
export const PROBABLY_CREDIT = 0.75; // a fuzzy ("probably have") match earns 75 % of the credit of an exact one

const SINGULAR = [[/ies$/, 'y'], [/(ch|sh|ss|x)es$/, '$1'], [/oes$/, 'o'], [/ves$/, 'f'], [/([^s])s$/, '$1']];
// "-ves" nouns that don't end in "-f": the naive rule would turn "cloves" into "clof" and "chives" into "chif".
const NO_SINGULAR = new Set(['asparagus', 'couscous', 'hummus', 'molasses', 'swiss', 'grass', 'harissa', 'bass', 'brussels', 'lemongrass', 'peas', 'cloves', 'chives']);

// Common spellings and names for the same thing (left: what people type or recipes say, right: canonical form).
export const SYNONYMS = new Map([
  ['corn starch', 'cornstarch'], ['corn flour', 'cornstarch'], ['cornflour', 'cornstarch'],
  ['minced garlic', 'garlic'], ['garlic clove', 'garlic'], ['garlic cloves', 'garlic'], ['clove garlic', 'garlic'],
  ['ground ginger', 'ginger'], ['fresh ginger', 'ginger'], ['ginger root', 'ginger'],
  ['spring onion', 'scallion'], ['green onion', 'scallion'],
  ['coriander leaf', 'cilantro'], ['fresh coriander', 'cilantro'],
  ['aubergine', 'eggplant'], ['courgette', 'zucchini'], ['capsicum', 'bell pepper'],
  ['prawn', 'shrimp'], ['king prawn', 'shrimp'], ['minced beef', 'ground beef'], ['beef mince', 'ground beef'],
  ['caster sugar', 'sugar'], ['granulated sugar', 'sugar'], ['white sugar', 'sugar'],
  ['plain flour', 'flour'], ['all purpose flour', 'flour'], ['all-purpose flour', 'flour'],
  ['double cream', 'heavy cream'], ['whipping cream', 'heavy cream'],
  ['chick pea', 'chickpea'], ['garbanzo bean', 'chickpea'], ['tomato puree', 'tomato paste'],
  ['soya sauce', 'soy sauce'], ['egg yolk', 'egg'], ['egg white', 'egg'], ['free-range egg', 'egg'],
  ['extra virgin olive oil', 'olive oil'], ['sea salt', 'salt'], ['kosher salt', 'salt'], ['table salt', 'salt'],
  ['black pepper', 'pepper'], ['ground black pepper', 'pepper'], ['white pepper', 'pepper'],
  ['cold water', 'water'], ['warm water', 'water'], ['boiling water', 'water'],
  ['cloves', 'clove'], ['chives', 'chive'],
]);

// Pantry staples: weighted lower, and treated as "have" when the user ticks "Assume I have the basics".
export const STAPLES = new Set(['salt', 'pepper', 'water', 'oil', 'olive oil', 'vegetable oil', 'sunflower oil', 'canola oil']);

// Spices, herbs and seasonings (canonical, singular names after normalise()). Weighted SEASONING_WEIGHT.
export const SEASONINGS = new Set([
  'allspice', 'basil', 'bay leaf', 'caraway', 'caraway seed', 'cardamom', 'cayenne', 'cayenne pepper', 'chili powder',
  'chilli powder', 'chili flake', 'chilli flake', 'red pepper flake', 'chive', 'cilantro', 'cinnamon', 'cinnamon stick',
  'clove', 'coriander', 'coriander seed', 'cumin', 'cumin seed', 'curry powder', 'dill', 'fennel seed', 'fenugreek',
  'five spice', 'chinese five spice', 'garam masala', 'garlic powder', 'herbes de provence', 'italian seasoning',
  'marjoram', 'mint', 'mixed herb', 'mixed spice', 'mustard seed', 'nutmeg', 'onion powder', 'oregano', 'paprika',
  'parsley', 'peppercorn', 'ras el hanout', 'rosemary', 'saffron', 'sage', 'star anise', 'sumac', 'tarragon', 'thyme',
  'turmeric', 'vanilla', 'vanilla extract', 'za atar', 'zaatar', 'cajun', 'cajun seasoning', 'jerk seasoning',
  'smoked paprika', 'msg', 'stock cube', 'bouillon cube', 'soy sauce', 'fish sauce', 'worcestershire sauce',
  'seasoning', 'chives', 'cloves', 'basil leaf', 'cilantro leaf', 'tarragon leaf', 'red chilli flake',
  'black peppercorn', 'szechuan peppercorn', 'sichuan peppercorn', 'sichuan pepper', 'green cardamom pod',
  'black cardamom pod', 'juniper berry', 'allspice berry', 'garlic granule', 'pul biber', 'summer savoury',
  'biryani masala', 'celery salt', 'onion salt',
]);
// Descriptive words that don't change what the seasoning is ("ground cumin", "dried oregano", "fresh thyme", "freshly chopped parsley").
const SEASONING_PREFIX = /^(?:(?:ground|dried|fresh|freshly|smoked|sweet|hot|crushed|whole|chopped)\s+)+/;
// Names ending in these are seasonings ("taco seasoning", "chipotle powder"). "flake" is not here: "coconut flakes" and "oat flakes" are bulk.
const SEASONING_SUFFIX = /(?:\s(?:seasoning|spice|powder)|(?:^|\s)(?:soy sauce|fish sauce|worcestershire sauce|stock cube|bouillon cube))$/;
const NOT_SEASONING = new Set(['baking powder', 'cocoa powder', 'cocoa', 'custard powder', 'milk powder', 'chili', 'chilli', 'red chilli', 'green chilli']);

const singular = (w) => (NO_SINGULAR.has(w) || w.length <= 3 ? w : SINGULAR.reduce((acc, [re, rep]) => (acc === w ? w.replace(re, rep) : acc), w));

/** lowercase, "_" → space, strip punctuation (keep internal hyphens), collapse spaces, naive singular, synonyms. */
export function normalise(s) {
  const t = baseForm(s);
  return SYNONYMS.get(t) ?? t;
}

/** normalise() without the synonym step ("ground ginger" stays "ground ginger"). */
function baseForm(s) {
  const t = String(s ?? '').toLowerCase().replace(/_/g, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return t.split(' ').map(singular).join(' ');
}

export const isStaple = (ingredient) => STAPLES.has(normalise(ingredient));

/** True for spices, herbs and seasonings (not staples, not main ingredients). */
export function isSeasoning(ingredient) {
  const n = normalise(ingredient);
  if (!n || STAPLES.has(n)) return false;
  // Check the name as written and after synonyms: "ground ginger" is a spice even though it merges with "ginger".
  return [baseForm(ingredient), n].some((form) => {
    if (NOT_SEASONING.has(form)) return false;
    if (SEASONINGS.has(form) || SEASONING_SUFFIX.test(form)) return true;
    const bare = form.replace(SEASONING_PREFIX, '');
    return bare !== form && (SEASONINGS.has(bare) || SEASONING_SUFFIX.test(bare) || (bare === 'ginger' && /^(?:ground|dried) /.test(form)));
  });
}

/** 'staple' | 'seasoning' | 'main': how much a missing ingredient costs. */
export function ingredientKind(ingredient) {
  if (isStaple(ingredient)) return 'staple';
  return isSeasoning(ingredient) ? 'seasoning' : 'main';
}

const WEIGHTS = { main: MAIN_WEIGHT, seasoning: SEASONING_WEIGHT, staple: STAPLE_WEIGHT };

/** 'exact' | 'probably' | null. Fuzzy = every word of one name appears in the other ("chicken" ⊂ "chicken breast"). */
export function match(pantryItem, ingredient) {
  const a = normalise(pantryItem);
  const b = normalise(ingredient);
  if (!a || !b) return null;
  if (a === b) return 'exact';
  const wa = a.split(' ');
  const wb = b.split(' ');
  const contains = (big, small) => small.every((w) => big.includes(w));
  return contains(wb, wa) || contains(wa, wb) ? 'probably' : null;
}

/** [{ name, measure }] in recipe order; skips "" and null slots; never invents a measure. */
export function ingredients(meal) {
  const out = [];
  if (!meal || typeof meal !== 'object') return out;
  for (let n = 1; n <= 20; n++) {
    const name = String(meal[`strIngredient${n}`] ?? '').trim();
    if (!name) continue;
    out.push({ name, measure: String(meal[`strMeasure${n}`] ?? '').trim() });
  }
  return out;
}

/** Instruction lines: split on CR/LF, trim, drop empties and a leading "STEP 3:" (we number steps ourselves). */
export function steps(instructions) {
  return String(instructions ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^step\s*\d+\s*[:.)-]?\s*/i, ''))
    .filter((line) => line && !/^\d+\.?$/.test(line));
}

/** Clean, de-duplicated pantry list (max MAX_PANTRY), original spelling kept for display. */
export function cleanPantry(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const item = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const key = normalise(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= MAX_PANTRY) break;
  }
  return out;
}

const listNames = (items, max = 4) => {
  const names = items.map((i) => i.name);
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
};

/**
 * Score a full meal record against the pantry. Score 0–100:
 *   weight w = MAIN_WEIGHT (1) for main ingredients, SEASONING_WEIGHT (0.4) for spices, herbs and seasonings,
 *              STAPLE_WEIGHT (0.25) for salt/pepper/water/oil, so a missing main ingredient costs the most
 *   credit c = 1 (have), PROBABLY_CREDIT (probably have), 1 (staple assumed), 0 (missing)
 *   score = round(100 × Σ(w × c) / Σ w)
 */
export function scoreMeal(meal, pantry, { assumeStaples = false } = {}) {
  const list = ingredients(meal);
  const have = [];
  const missing = [];
  let earned = 0;
  let possible = 0;
  for (const { name, measure } of list) {
    const kind = ingredientKind(name);
    const staple = kind === 'staple';
    const seasoning = kind === 'seasoning';
    const weight = WEIGHTS[kind];
    possible += weight;
    let how = null;
    let matchedBy = null;
    for (const p of pantry) {
      const m = match(p, name);
      if (m === 'exact') { how = 'exact'; matchedBy = p; break; }
      if (m === 'probably' && !how) { how = 'probably'; matchedBy = p; }
    }
    if (!how && staple && assumeStaples) how = 'staple';
    if (how) {
      earned += weight * (how === 'probably' ? PROBABLY_CREDIT : 1);
      have.push({ name, measure, how, matchedBy, staple, seasoning });
    } else {
      missing.push({ name, measure, staple, seasoning });
    }
  }
  const score = possible ? Math.round((100 * earned) / possible) : 0;
  const total = list.length;
  const mainMissing = missing.filter((m) => !m.staple && !m.seasoning).length;
  const minorMissing = missing.length - mainMissing;
  const reasons = [];
  if (total === 0) {
    reasons.push('This recipe lists no ingredients, so it can\'t be scored.');
  } else {
    reasons.push(`You have ${have.length} of ${total} ingredients.`);
    const realMissing = missing.filter((m) => !m.staple);
    const stapleMissing = missing.filter((m) => m.staple);
    if (realMissing.length) reasons.push(`Missing: ${listNames(realMissing)}.`);
    else if (!stapleMissing.length) reasons.push('Nothing is missing.');
    else reasons.push('Only pantry basics are missing.');
    const probably = have.filter((h) => h.how === 'probably');
    if (probably.length) reasons.push(`Probably have: ${probably.map((h) => `${h.name} (you entered ${h.matchedBy})`).slice(0, 3).join(', ')}. Fuzzy matches count ${Math.round(PROBABLY_CREDIT * 100)} %.`);
    const seasoningMissing = missing.filter((m) => m.seasoning);
    if (seasoningMissing.length) reasons.push(`Spices and seasonings like ${listNames(seasoningMissing, 3)} count less.`);
    if (stapleMissing.length) reasons.push(`Basics like ${listNames(stapleMissing, 3)} count less.`);
    if (have.some((h) => h.how === 'staple')) reasons.push('Salt, pepper, water and oil are assumed.');
  }
  return {
    id: String(meal?.idMeal ?? ''),
    title: String(meal?.strMeal ?? ''),
    thumb: meal?.strMealThumb ?? null,
    category: meal?.strCategory ?? null,
    area: meal?.strArea ?? null,
    score,
    haveCount: have.length,
    missingCount: missing.length,
    mainMissing,
    total,
    summary: summaryLine(have.length, missing.length, mainMissing, total),
    have,
    missing,
    reasons,
  };
}

/** One line for under the score: "You have 6 of 9 ingredients, 3 missing (1 main, 2 seasonings or basics)". */
export function summaryLine(haveCount, missingCount, mainMissing, total) {
  if (!total) return 'No ingredients listed.';
  const have = `You have ${haveCount} of ${total} ${total === 1 ? 'ingredient' : 'ingredients'}`;
  if (!missingCount) return `${have}, nothing missing`;
  const minor = missingCount - mainMissing;
  const split = mainMissing && minor ? ` (${mainMissing} main, ${minor} ${minor === 1 ? 'seasoning or basic' : 'seasonings or basics'})`
    : mainMissing ? (missingCount === 1 ? ' (a main ingredient)' : ' (all main ingredients)')
      : (missingCount === 1 ? ' (a seasoning or basic)' : ' (only seasonings or basics)');
  return `${have}, ${missingCount} missing${split}`;
}

/** Highest score first, then fewest missing main ingredients, then title. */
export function rank(scored) {
  const realMissing = (s) => s.missing.filter((m) => !m.staple && !m.seasoning).length;
  return [...scored].sort((x, y) => y.score - x.score || realMissing(x) - realMissing(y) || x.title.localeCompare(y.title));
}

/**
 * Candidate order after the per-ingredient filter calls: meals returned for more of the pantry ingredients first,
 * then in the order they were first seen. `hits` is [[ingredient, summaries[]], …].
 */
export function rankCandidates(hits, max = MAX_LOOKUPS) {
  const byId = new Map();
  let order = 0;
  for (const [ingredient, summaries] of hits) {
    for (const s of Array.isArray(summaries) ? summaries : []) {
      const id = String(s?.idMeal ?? '');
      if (!/^\d{1,8}$/.test(id)) continue;
      const cur = byId.get(id) ?? { id, title: String(s.strMeal ?? ''), thumb: s.strMealThumb ?? null, matched: [], order: order++ };
      if (!cur.matched.includes(ingredient)) cur.matched.push(ingredient);
      byId.set(id, cur);
    }
  }
  return [...byId.values()].sort((a, b) => b.matched.length - a.matched.length || a.order - b.order).slice(0, max);
}
