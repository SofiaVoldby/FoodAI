// Worked example 2: check data against the contracts and the state machines.
// - real TheMealDB fixtures (from knowledge/mealdb-api-expert) must match meal / meal-summary schemas
// - sample Blobs records must match job / proposal schemas; bad records must fail
// - every allowed transition is legal; illegal ones (e.g. committed → pending) are refused
// Uses a tiny JSON Schema subset validator (type, enum, required, properties, patternProperties,
// additionalProperties:false, items, min/maxItems, min/maxLength, minimum/maximum, pattern) — no deps.
// Run: node 02-contract-check.mjs
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const here = (p) => new URL(p, import.meta.url);
const load = async (p) => JSON.parse(await readFile(here(p), 'utf8'));

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
export function validate(schema, v, path = '$') {
  const errs = [];
  if (schema.type) {
    const types = [].concat(schema.type);
    const t = typeOf(v);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) return [`${path}: expected ${types.join('|')}, got ${t}`];
  }
  if (schema.enum && !schema.enum.includes(v)) errs.push(`${path}: ${JSON.stringify(v)} not in enum`);
  if (typeof v === 'string') {
    if (schema.minLength != null && v.length < schema.minLength) errs.push(`${path}: too short`);
    if (schema.maxLength != null && v.length > schema.maxLength) errs.push(`${path}: too long`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(v)) errs.push(`${path}: does not match ${schema.pattern}`);
  }
  if (typeof v === 'number') {
    if (schema.minimum != null && v < schema.minimum) errs.push(`${path}: < ${schema.minimum}`);
    if (schema.maximum != null && v > schema.maximum) errs.push(`${path}: > ${schema.maximum}`);
  }
  if (Array.isArray(v)) {
    if (schema.minItems != null && v.length < schema.minItems) errs.push(`${path}: too few items`);
    if (schema.maxItems != null && v.length > schema.maxItems) errs.push(`${path}: too many items`);
    if (schema.items) v.forEach((x, i) => errs.push(...validate(schema.items, x, `${path}[${i}]`)));
  }
  if (typeOf(v) === 'object') {
    for (const k of schema.required ?? []) if (!(k in v)) errs.push(`${path}: missing ${k}`);
    for (const [k, x] of Object.entries(v)) {
      const direct = schema.properties?.[k];
      const pats = Object.entries(schema.patternProperties ?? {}).filter(([re]) => new RegExp(re).test(k));
      if (direct) errs.push(...validate(direct, x, `${path}.${k}`));
      for (const [, s] of pats) errs.push(...validate(s, x, `${path}.${k}`));
      if (!direct && !pats.length && schema.additionalProperties === false) errs.push(`${path}: unexpected ${k}`);
    }
  }
  return errs;
}

export const TRANSITIONS = {
  job: { queued: ['running', 'failed'], running: ['running', 'proposed', 'failed'], proposed: ['done'], done: [], failed: [] },
  proposal: { pending: ['approved', 'rejected', 'stale'], approved: ['committed', 'stale'], committed: [], rejected: [], stale: [] },
};
export const canMove = (kind, from, to) => TRANSITIONS[kind][from]?.includes(to) ?? false;

// ---- Proof ----
const [mealS, summaryS, jobS, propS] = await Promise.all(['meal', 'meal-summary', 'job', 'proposal'].map((n) => load(`./contracts/${n}.schema.json`)));
const fx = (n) => load(`../../mealdb-api-expert/examples/fixtures/${n}`);

const lookup = await fx('lookup-52772.json');
assert.deepEqual(validate(mealS, lookup.meals[0]), [], 'real lookup record matches the meal contract');
const filtered = await fx('filter-ingredient-salmon.json');
filtered.meals.forEach((m) => assert.deepEqual(validate(summaryS, m), []));
assert.equal((await fx('filter-no-match.json')).meals, null, 'empty result is meals:null, not []');

const job = await load('./samples/job-proposed.json');
const prop = await load('./samples/proposal-pending.json');
assert.deepEqual(validate(jobS, job), []);
assert.deepEqual(validate(propS, prop), []);

// Bad records the contract must refuse.
const badProp = structuredClone(prop);
badProp.files[0].path = 'netlify/functions/meals.mts';     // deny-listed path
badProp.status = 'merged';
badProp.secret = 'x';
const pe = validate(propS, badProp);
assert.ok(pe.some((e) => e.includes('files[0].path')) && pe.some((e) => e.includes('enum')) && pe.some((e) => e.includes('unexpected secret')), pe.join('\n'));
assert.ok(validate(propS, { ...prop, files: [{ ...prop.files[0], path: 'public/sw.js' }] }).length > 0, 'public/sw.js is deny-listed');
assert.ok(validate(propS, { ...prop, files: [{ ...prop.files[0], path: 'docs/../netlify.toml' }] }).length > 0, 'no .. segments');
assert.ok(validate(propS, { ...prop, files: [{ ...prop.files[0], path: 'src/.env.local' }] }).length > 0, 'no .env files');
assert.deepEqual(validate(propS, { ...prop, files: [{ ...prop.files[0], path: 'docs/README.md' }] }), [], 'docs/ is writable');
assert.ok(validate(jobS, { ...job, attempt: 4 }).length > 0, 'background retries stop at 3 attempts');
assert.ok(validate(mealS, { ...lookup.meals[0], idMeal: '../etc' }).length > 0, 'IDs are digits only');

// State machines.
assert.ok(canMove('proposal', 'pending', 'approved') && canMove('proposal', 'approved', 'committed'));
assert.ok(canMove('proposal', 'approved', 'stale'), 'main moved during approval');
assert.ok(!canMove('proposal', 'committed', 'pending') && !canMove('proposal', 'rejected', 'approved'));
assert.ok(canMove('job', 'running', 'running'), 'background retry keeps running');
assert.ok(!canMove('job', 'done', 'running'));
const terminals = (k) => Object.entries(TRANSITIONS[k]).filter(([, to]) => !to.length).map(([s]) => s);
assert.deepEqual(terminals('proposal').sort(), ['committed', 'rejected', 'stale']);
assert.deepEqual(new Set(propS.properties.status.enum), new Set(Object.keys(TRANSITIONS.proposal)), 'schema and state machine agree');
assert.deepEqual(new Set(jobS.properties.status.enum), new Set(Object.keys(TRANSITIONS.job)));
console.log(`OK real fixtures (1 meal, ${filtered.meals.length} summaries) and Blobs samples match contracts; ${pe.length} problems caught in a bad proposal; state machines consistent`);
