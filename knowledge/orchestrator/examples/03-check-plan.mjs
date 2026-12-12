// Worked example 3: machine-check an orchestrator plan against the team rules (CLAUDE.md).
// - dependencies exist and form a DAG; waves = longest-path layers (tasks in one wave can run in parallel)
// - every code task has a review by the right pair; tests are reviewed by the feature owner
// - the QA gate depends (transitively) on every code task and nothing depends on it
// - no task commits, pushes or deploys (agents propose, humans approve)
// Run: node 03-check-plan.mjs [plan.json]
//   - checks the given plan (default: 03-plan.json); prints its waves, or its errors and exits 1
//   - then self-tests the checker on the BUNDLED 03-plan.json (task ids T1..T9), whatever plan you passed
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const AGENTS = new Set(['orchestrator', 'meta-agent', 'software-architect', 'mealdb-api-expert', 'frontend-engineer', 'pwa-mobile-expert',
  'agent-console-engineer', 'netlify-engineer', 'security-expert', 'ui-designer-apple-liquid-glass', 'ux-designer-apple-hig', 'qa-engineer',
  'supabase-auth-engineer']);
const REVIEWERS = {                     // CLAUDE.md review pairs
  frontend: ['ux-designer-apple-hig', 'ui-designer-apple-liquid-glass'],
  functions: ['security-expert'], netlify: ['security-expert'],
  auth: ['security-expert'],            // auth, RLS and Supabase config (supabase-auth-engineer's work)
  agents: ['orchestrator'],
  matching: ['security-expert', 'qa-engineer'],   // pure logic: security only if it touches a function; QA otherwise
};
const FORBIDDEN = /\b(git (commit|push)|deploy to production|netlify deploy --prod)\b/i;

export function checkPlan(plan) {
  const errors = [];
  if (!Array.isArray(plan?.tasks)) return { errors: ['plan.tasks must be an array'], waves: [] };
  plan = { ...plan, tasks: plan.tasks.map((t) => ({ ...t, deps: t.deps ?? [] })) };   // a task without deps has none
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  for (const t of plan.tasks) {
    if (!AGENTS.has(t.agent)) errors.push(`${t.id}: unknown agent ${t.agent}`);
    for (const d of t.deps) if (!byId.has(d)) errors.push(`${t.id}: unknown dependency ${d}`);
    if (FORBIDDEN.test(JSON.stringify(t))) errors.push(`${t.id}: agents never commit, push or deploy`);
  }
  // Waves via longest path; detects cycles.
  const wave = new Map(), visiting = new Set();
  const depth = (id) => {
    if (wave.has(id)) return wave.get(id);
    if (visiting.has(id)) throw new Error(`cycle at ${id}`);
    visiting.add(id);
    const d = Math.max(-1, ...byId.get(id).deps.filter((x) => byId.has(x)).map(depth)) + 1;
    visiting.delete(id); wave.set(id, d); return d;
  };
  try { plan.tasks.forEach((t) => depth(t.id)); } catch (e) { errors.push(e.message); return { errors, waves: [] }; }

  for (const t of plan.tasks.filter((x) => x.kind === 'code')) {
    const reviews = plan.tasks.filter((r) => r.kind === 'review' && r.reviews === t.id);
    const allowed = REVIEWERS[t.area] ?? [];
    if (!reviews.some((r) => allowed.includes(r.agent))) errors.push(`${t.id}: needs a review by ${allowed.join(' or ') || '?'}`);
    if (reviews.some((r) => r.agent === t.agent)) errors.push(`${t.id}: an agent can't review its own work`);
  }
  const gates = plan.tasks.filter((t) => t.kind === 'qa-gate');
  if (gates.length !== 1) errors.push('exactly one QA gate required');
  else {
    const gate = gates[0];
    const reach = new Set();
    const walk = (id) => byId.get(id).deps.forEach((d) => { if (!reach.has(d)) { reach.add(d); walk(d); } });
    walk(gate.id);
    for (const t of plan.tasks) if (t.kind === 'code' && !reach.has(t.id)) errors.push(`QA gate doesn't cover ${t.id}`);
    if (plan.tasks.some((t) => t.deps.includes(gate.id))) errors.push('nothing may run after the QA gate');
  }
  const waves = [];
  for (const [id, d] of wave) (waves[d] ??= []).push(id);
  return { errors, waves };
}

const BUNDLED = new URL('./03-plan.json', import.meta.url);

// The self-test mutates the bundled plan by task id, so it must never run on a plan the caller passed in.
export async function selfTest() {
  const plan = JSON.parse(await readFile(BUNDLED, 'utf8'));
  assert.deepEqual(checkPlan(plan).errors, [], 'bundled plan must pass');
  const bad = structuredClone(plan);
  bad.tasks = bad.tasks.filter((t) => !['T6', 'T7'].includes(t.id));
  bad.tasks.find((t) => t.id === 'T9').deps = ['T8'];
  bad.tasks.push({ id: 'T10', agent: 'netlify-engineer', kind: 'ops', note: 'git push to main', deps: ['T9'] });
  bad.tasks.find((t) => t.id === 'T1').deps = ['T9'];
  assert.ok(checkPlan(bad).errors.some((e) => e.startsWith('cycle')));
  bad.tasks.find((t) => t.id === 'T1').deps = [];
  // Auth area: supabase-auth-engineer's work needs security-expert's review (never its own, never Wren/Sable).
  const authPlan = (reviewer) => ({ tasks: [
    { id: 'A1', agent: 'supabase-auth-engineer', kind: 'code', area: 'auth', deps: [] },
    { id: 'A2', agent: reviewer, kind: 'review', reviews: 'A1', deps: ['A1'] },
    { id: 'A3', agent: 'qa-engineer', kind: 'qa-gate', deps: ['A1', 'A2'] }] });
  assert.deepEqual(checkPlan(authPlan('security-expert')).errors, []);
  assert.ok(checkPlan(authPlan('ux-designer-apple-hig')).errors.some((e) => e.startsWith('A1: needs a review by security-expert')));
  assert.ok(checkPlan(authPlan('supabase-auth-engineer')).errors.some((e) => e.includes("can't review its own work")));
  return checkPlan(bad).errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ? process.argv[2] : fileURLToPath(BUNDLED);
  const { errors, waves } = checkPlan(JSON.parse(await readFile(file, 'utf8')));
  if (errors.length) {
    console.error(`FAIL ${file}:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
  waves.forEach((ids, i) => console.log(`wave ${i}: ${ids.join(', ')}${ids.length > 1 ? '  (parallel)' : ''}`));
  const caught = await selfTest();
  console.log('OK plan passes; a broken plan is caught:\n  - ' + caught.join('\n  - '));
}
