#!/usr/bin/env node
// Secret-leak scan (security-expert K1–K3, after knowledge/security-expert/examples/03-secret-leak-scan.mjs).
//   K1  public/ (everything the browser can download) holds no secret by PATTERN and no secret env NAME.
//   K2  the repo's tracked-to-be files (public/, netlify/, scripts/, tests/, supabase/, root config) hold no real
//       secret by PATTERN: Anthropic keys, GitHub tokens, Supabase secret keys, service_role JWTs, private keys.
//       The obviously-fake test values (they contain "FAKE"/"fake") are allowed in tests/ only.
//   K3  if real secret VALUES are present in this process's env (e.g. a CI run with them set), none appears in
//       public/ or the repo files (raw, base64 or URL-encoded). Values are never printed.
// Exit 1 on findings. Findings are redacted to a short prefix.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', '.git', '.netlify', 'test-results', 'playwright-report', '_generated']);
const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.json', '.toml', '.html', '.css', '.sql', '.sh', '.yml', '.yaml', '.md', '.txt', '.webmanifest', '.svg', '']);

// Prefixes are split so this file never matches itself.
const PATTERNS = [
  ['anthropic_key', new RegExp('sk-' + 'ant-[A-Za-z0-9_-]{16,}', 'g')],
  ['github_pat', new RegExp('github_' + 'pat_[A-Za-z0-9_]{20,}', 'g')],
  ['github_token', new RegExp('\\bgh' + '[pousr]_[A-Za-z0-9]{30,}', 'g')],
  ['supabase_secret_key', new RegExp('sb_' + 'secret_[A-Za-z0-9_-]{16,}', 'g')],
  ['private_key', new RegExp('-----BEGIN ' + '[A-Z ]*PRIVATE KEY-----', 'g')],
  ['aws_key', new RegExp('\\bAK' + 'IA[0-9A-Z]{16}\\b', 'g')],
];
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const FORBIDDEN_ENV_RE = new RegExp('\\bSUPABASE_' + '(SECRET_KEYS?|SERVICE_ROLE_KEY|JWT_SECRET)\\b', 'g');
// Names of server-only secrets: they must not even be named in browser code (K1). Docs pages may name them.
const SECRET_NAMES = ['ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'MEALDB_API_KEY', 'JOB_INVOKE_SECRET'];
const isFake = (s) => /fake|FAKE|test_only|example/.test(s);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) yield* walk(p);
    else if (s.size < 2_000_000 && TEXT_EXT.has(extname(name))) yield p;
  }
}
const payload = (jwt) => { try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')); } catch { return null; } };

const findings = [];
const add = (rule, file, kind, sample) => findings.push(`${rule} ${relative(ROOT, file)}: ${kind}${sample ? ` (${sample.slice(0, 12)}…)` : ''}`);

const targets = ['public', 'netlify', 'scripts', 'tests', 'supabase', 'docs', 'knowledge', '.claude']
  .map((d) => join(ROOT, d)).filter(existsSync);
const rootFiles = readdirSync(ROOT).filter((f) => statSync(join(ROOT, f)).isFile() && TEXT_EXT.has(extname(f))).map((f) => join(ROOT, f));
const self = fileURLToPath(import.meta.url);

const secretValues = SECRET_NAMES.map((n) => [n, process.env[n]]).filter(([, v]) => v && v.length >= 8 && !isFake(v));
let files = 0;
for (const file of [...rootFiles, ...targets.flatMap((t) => [...walk(t)])]) {
  if (file === self || /(^|\/)\.env/.test(relative(ROOT, file))) continue;
  files++;
  const text = readFileSync(file, 'utf8');
  const rel = relative(ROOT, file);
  const inPublic = rel.startsWith('public/');
  const inTests = rel.startsWith('tests/');
  const isDocs = rel.endsWith('.md') || rel.startsWith('docs/') || rel.startsWith('knowledge/') || rel.startsWith('.claude/');
  // K2: secret-shaped strings.
  for (const [kind, re] of PATTERNS) for (const m of text.matchAll(re)) if (!(inTests && isFake(m[0]))) add(inPublic ? 'K1' : 'K2', file, kind, m[0]);
  for (const m of text.matchAll(JWT_RE)) {
    const p = payload(m[0]);
    if (p?.role === 'service_role') add(inPublic ? 'K1' : 'K2', file, 'service_role_jwt', m[0]);
    else if (inPublic) add('K1', file, 'jwt_in_public', m[0]);
  }
  if (!isDocs) for (const m of text.matchAll(FORBIDDEN_ENV_RE)) if (!/scan-secrets|leak|scan/.test(rel)) add('K2', file, `forbidden env name ${m[0]}`);
  // K1: browser code must not even name server secrets.
  if (inPublic && !rel.endsWith('.html')) for (const n of SECRET_NAMES) if (text.includes(n)) add('K1', file, `server secret name ${n} in browser code`);
  // K3: real values from this process's env.
  for (const [n, v] of secretValues) {
    if (text.includes(v) || text.includes(Buffer.from(v).toString('base64')) || text.includes(encodeURIComponent(v))) add('K3', file, `value of ${n}`);
  }
}

console.log(`scan-secrets: ${files} files scanned (public/, netlify/, scripts/, tests/, supabase/, docs/, knowledge/, .claude/, root); ${secretValues.length} real env values checked`);
if (findings.length) {
  console.error(`FAIL: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log('PASS: no secrets by pattern, no server secret names in browser code, no env values in files');
