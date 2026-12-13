// Worked example 2: check data against the contracts and the state machines.
// - real TheMealDB fixtures (from knowledge/mealdb-api-expert) must match meal / meal-summary schemas
// - sample Blobs records must match job / proposal schemas; bad records must fail
// - every allowed transition is legal; illegal ones (e.g. committed → pending) are refused
// - the access matrix (D9): public /api/config, any signed-in user for /api/meals/*, super_admin for the console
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

// D9 access matrix. `need`: null = public, 'user' = any signed-in role, 'super_admin' = admin only.
export const ACCESS = [
  { route: 'GET /api/config', need: null },
  { route: 'GET /api/meals/*', need: 'user' },
  { route: 'GET /api/agents', need: 'super_admin' },
  { route: 'POST /api/agents/:name/chat', need: 'super_admin' },
  { route: 'POST /api/jobs', need: 'super_admin' },
  { route: 'GET /api/jobs/:id', need: 'super_admin' },
  { route: 'GET /api/proposals/:id', need: 'super_admin' },
  { route: 'POST /api/proposals/:id/approve', need: 'super_admin' },
  { route: 'POST /api/proposals/:id/reject', need: 'super_admin' },
];
// Mirrors _lib/auth.ts: no/invalid token → 401, no profile row or wrong role → 403. `who` is what the server
// verified: null (no valid token) or { role } read from public.profiles (role null = no row).
export function decide(need, who) {
  if (need === null) return 200;
  if (!who) return 401;
  if (!['user', 'super_admin'].includes(who.role)) return 403;
  if (need === 'super_admin' && who.role !== 'super_admin') return 403;
  return 200;
}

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
for (const p of ['public/auth/index.html', 'public/js/auth/session.js', 'public/console/index.html', 'public/js/console/diff.js', 'public/vendor/supabase-js/index.mjs', 'supabase/migrations/0001_profiles.sql']) {
  assert.ok(validate(propS, { ...prop, files: [{ ...prop.files[0], path: p }] }).length > 0, `${p} is deny-listed (auth, console, vendor, migrations)`);
}
assert.deepEqual(validate(propS, { ...prop, files: [{ ...prop.files[0], path: 'public/js/authors-note.js' }] }), [], 'only the js/auth/ folder is denied, not names starting with auth');
for (const p of ['public/js/ui.js', 'public/js/app-shell.js', 'public/js/matching.js', 'public/css/app.css', 'public/manifest.webmanifest', 'public/_headers', 'public/_redirects', 'tests/helpers/env.mjs']) {
  assert.ok(validate(propS, { ...prop, files: [{ ...prop.files[0], path: p }] }).length > 0, `${p} is deny-listed (shared UI, styles, manifest, routing, test helpers)`);
}
for (const p of ['public/evil-sw.js', 'public/x.mjs', 'public/x.cjs']) {
  assert.ok(validate(propS, { ...prop, files: [{ ...prop.files[0], path: p }] }).length > 0, `${p} is deny-listed (a root-level script could be a service worker for scope /)`);
}
for (const p of ['public/js/new.js', 'public/js/ui-helpers.js', 'public/cssx/a.css', 'tests/unit/x.test.ts', 'public/manifest.json']) {
  assert.deepEqual(validate(propS, { ...prop, files: [{ ...prop.files[0], path: p }] }), [], `${p} stays writable (exact names, not prefixes)`);
}
assert.ok(validate(propS, { ...prop, files: Array(11).fill(prop.files[0]) }).length > 0, 'at most 10 files per proposal');
assert.ok(validate(jobS, { ...job, userId: 'admin' }).length > 0, 'job.userId is the verified token sub (UUID)');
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
// Access matrix (D9).
const STRANGER = null, USER = { role: 'user' }, ADMIN = { role: 'super_admin' }, NO_ROW = { role: null };
for (const { route, need } of ACCESS) {
  if (route.includes('/api/agents') || route.includes('/api/jobs') || route.includes('/api/proposals')) assert.equal(need, 'super_admin', `${route} is admin-only`);
  assert.equal(decide(need, ADMIN), 200, `${route}: super_admin allowed`);
  assert.equal(decide(need, NO_ROW), need === null ? 200 : 403, `${route}: no profile row → 403`);
}
assert.equal(decide('user', STRANGER), 401);
assert.equal(decide('user', USER), 200);
assert.equal(decide('super_admin', USER), 403, 'a normal user gets 403, not 401, on the console');
assert.equal(decide('super_admin', STRANGER), 401);
assert.equal(decide(null, STRANGER), 200, '/api/config is public');
assert.equal(decide('super_admin', { role: 'admin' }), 403, 'unknown role strings never pass');
assert.equal(ACCESS.filter((a) => a.need === null).length, 1, 'only /api/config is public');
console.log(`OK real fixtures (1 meal, ${filtered.meals.length} summaries) and Blobs samples match contracts; ${pe.length} problems caught in a bad proposal; state machines consistent; access matrix (${ACCESS.length} routes) holds`);
