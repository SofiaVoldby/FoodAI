// Worked example 3: tests that fail if a secret shows up in a response, header, log or file.
// OWASP Secrets Management: detect leaks in logs and output. FoodAI rule: refer to secrets by name only.
// Supabase (docs/07 §7.10): FoodAI holds NO secret key, so any `sb_secret_…` value, any legacy JWT whose payload
// says "role":"service_role", or any use of the env names for them is a finding, even without knowing the value.
// Sources: https://supabase.com/docs/guides/getting-started/api-keys ("Publishable and secret keys are short strings,
// not JWTs"; legacy keys are "JWT (long-lived)"; "log no more than 6 characters from the random part after its prefix").
//
// Run:  node 03-secret-leak-scan.mjs                  (self-test with fake values, never real secrets)
//       node 03-secret-leak-scan.mjs <file|dir> ...   (scan files for Supabase key patterns; exit 1 on findings)
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- Part A: known secret VALUES (we hold these in Netlify env) ----------------------------------------------
// SESSION_SECRET and CONSOLE_PASSWORD_HASH no longer exist (D7).
const SECRET_NAMES = ['ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'MEALDB_API_KEY', 'JOB_INVOKE_SECRET'];

/** Returns the names of secrets whose values (raw, base64 or URL-encoded) appear in the text. */
export function findLeaks(text, env) {
  return SECRET_NAMES.filter((name) => {
    const v = env[name];
    if (!v || v.length < 8) return false; // short values (e.g. MEALDB key "1") can't be scanned reliably
    return text.includes(v) || text.includes(Buffer.from(v).toString('base64')) || text.includes(encodeURIComponent(v));
  });
}

// ---- Part B: Supabase key PATTERNS (we must not hold these at all) ------------------------------------------
// Prefixes are split so this file never matches its own scan. ⚠️ The exact length and charset of the random part
// of sb_secret_ keys isn't documented in the pages we read; 16+ key-like characters avoids matching doc mentions
// such as `sb_secret_…` or `sb_secret_xxx`.
const SB_SECRET = 'sb_' + 'secret_';
const SB_SECRET_RE = new RegExp(SB_SECRET + '[A-Za-z0-9_-]{16,}', 'g');
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const FORBIDDEN_ENV_RE = new RegExp('\\bSUPABASE_' + '(SECRET_KEYS?|SERVICE_ROLE_KEY|JWT_SECRET)\\b', 'g');

const decodePayload = (jwt) => {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
};
/** Redact like the Supabase docs advise: keep at most 6 characters after the prefix. */
const redact = (s, prefix) => `${prefix}${s.slice(prefix.length, prefix.length + 6)}…`;

/**
 * Finds Supabase credentials by pattern. kinds:
 *   sb_secret_key       – a new-style secret key (blocking: none may exist)
 *   service_role_jwt    – a legacy service_role key (blocking)
 *   access_token        – a user's access token (blocking in responses and logs; R10)
 *   legacy_anon_jwt     – a legacy anon key (not secret, but FoodAI uses only sb_publishable_; should fix)
 *   unknown_jwt         – any other JWT (review)
 *   forbidden_env_name  – code reads the Supabase secret-key, service-role-key or JWT-secret env names (see FORBIDDEN_ENV_RE)
 * Options: { envNames: false } to skip the env-name rule (e.g. for Markdown docs, which may name them).
 */
export function findSupabaseKeyLeaks(text, { envNames = true } = {}) {
  const out = [];
  for (const m of text.matchAll(SB_SECRET_RE)) out.push({ kind: 'sb_secret_key', sample: redact(m[0], SB_SECRET) });
  for (const m of text.matchAll(JWT_RE)) {
    const p = decodePayload(m[0]);
    const kind = !p ? 'unknown_jwt'
      : p.role === 'service_role' ? 'service_role_jwt'
      : p.role === 'anon' ? 'legacy_anon_jwt'
      : p.role === 'authenticated' || p.sub ? 'access_token'
      : 'unknown_jwt';
    out.push({ kind, sample: redact(m[0], 'eyJ') });
  }
  if (envNames) for (const m of text.matchAll(FORBIDDEN_ENV_RE)) out.push({ kind: 'forbidden_env_name', sample: m[0] });
  return out;
}

export async function scanResponse(res, env, logs = []) {
  const parts = [await res.clone().text(), ...[...res.headers].map(([k, v]) => `${k}: ${v}`), ...logs];
  const text = parts.join('\n');
  return [...findLeaks(text, env), ...findSupabaseKeyLeaks(text).map((f) => f.kind)];
}

// ---- CLI mode: scan files (K1/K2-style) ----
const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.json', '.toml', '.html', '.sql', '.sh', '.yml', '.yaml']);
function* walk(p) {
  let s;
  try { s = statSync(p); } catch { console.log(`skip (missing): ${p}`); return; }
  if (s.isFile()) { yield p; return; }
  for (const e of readdirSync(p)) if (!['node_modules', '.git'].includes(e)) yield* walk(join(p, e));
}
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain && process.argv.length > 2) {
  let n = 0;
  for (const root of process.argv.slice(2)) for (const f of walk(root)) {
    if (statSync(f).size > 2_000_000) continue;
    const found = findSupabaseKeyLeaks(readFileSync(f, 'utf8'), { envNames: CODE_EXT.has(extname(f)) });
    for (const x of found) { n++; console.log(`${f}: ${x.kind} ${x.sample}`); }
  }
  console.log(n ? `${n} finding(s)` : 'OK no Supabase secret keys, service_role JWTs, tokens or forbidden env names');
  process.exit(n ? 1 : 0);
}

// ---- Proof ----
const env = {
  ANTHROPIC_API_KEY: 'sk-ant-FAKE-0123456789',
  GITHUB_TOKEN: 'github_pat_FAKE_abcdefghij',
  MEALDB_API_KEY: '1',
  JOB_INVOKE_SECRET: 'fake-job-invoke-secret-xyz',
};

// A bad handler that forwards an upstream URL containing a key into its error body.
const leaky = new Response(JSON.stringify({ error: 'fetch failed: https://api.example/v1/sk-ant-FAKE-0123456789' }));
assert.deepEqual(await scanResponse(leaky, env), ['ANTHROPIC_API_KEY']);
// A bad log line with an Authorization header.
assert.deepEqual(await scanResponse(new Response('{}'), env, ['GET /git/ref auth=Bearer github_pat_FAKE_abcdefghij']), ['GITHUB_TOKEN']);
// Base64-encoded leaks are caught too.
assert.deepEqual(findLeaks(Buffer.from('fake-job-invoke-secret-xyz').toString('base64'), env), ['JOB_INVOKE_SECRET']);
// The good handler returns a generic code.
assert.deepEqual(await scanResponse(Response.json({ error: 'upstream_error' }), env, ['meals_upstream_failed status=502']), []);

// Supabase fixtures are built at run time, so the repo-wide scan (K1) stays clean.
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => [b64u({ alg: 'HS256', typ: 'JWT' }), b64u(payload), 'FAKEsignatureFAKE'].join('.');
const fakeSecret = SB_SECRET + 'FAKE0123456789abcdefFAKE';
const fakeServiceRole = jwt({ iss: 'supabase', ref: 'fakeref', role: 'service_role', iat: 0, exp: 1 });
const fakeAnon = jwt({ iss: 'supabase', ref: 'fakeref', role: 'anon', iat: 0, exp: 1 });
const fakeAccess = jwt({ sub: '22222222-2222-2222-2222-222222222222', role: 'authenticated', exp: 1 });
const kinds = (t, o) => findSupabaseKeyLeaks(t, o).map((f) => f.kind);

assert.deepEqual(kinds(`const k = "${fakeSecret}"`), ['sb_secret_key']);
assert.deepEqual(kinds(`SUPABASE_KEY=${fakeServiceRole}`), ['service_role_jwt']);
assert.deepEqual(kinds(fakeAnon), ['legacy_anon_jwt']);
assert.deepEqual(kinds('process.env.' + 'SUPABASE_' + 'SERVICE_ROLE_KEY'), ['forbidden_env_name']);
assert.deepEqual(kinds('use ' + 'SUPABASE_' + 'SECRET_KEY nowhere', { envNames: false }), [], 'docs may name the variable');
// Docs mention prefixes without a key: not a finding. The publishable key is public by design.
assert.deepEqual(kinds('Secret keys look like `' + SB_SECRET + '…` or `' + SB_SECRET + 'xxx`; publishable: sb_publishable_ABCDEFGHIJKLMNOPQRST'), []);
// Findings are redacted to at most 6 characters after the prefix.
assert.equal(findSupabaseKeyLeaks(fakeSecret)[0].sample, SB_SECRET + 'FAKE01…');
// A function that logs the caller's Authorization header leaks an access token (docs/05 K6).
assert.deepEqual(await scanResponse(Response.json({ error: 'unauthorized' }), env, [`auth failed for Bearer ${fakeAccess}`]), ['access_token']);
// A service_role key echoed in an error body.
assert.deepEqual(await scanResponse(new Response(`bad key ${fakeServiceRole}`), env), ['service_role_jwt']);

console.log('OK leak scan: env values (raw/base64/log), sb_secret_ keys, service_role/anon JWTs, access tokens, forbidden env names');
