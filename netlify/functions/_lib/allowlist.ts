// Server-enforced allow/deny list for agent-proposed edits (docs/04 §4.5.4, docs/07 §7.11.2).
// Checked in propose_change AND again at approve. Deny wins. Owner: agent-console-engineer. Reviewer: security-expert.
// Changes to this list need security-expert + agent-console-engineer sign-off and the lead's approval.
import path from 'node:path';

const WRITE_ALLOW = [/^public\//, /^src\//, /^docs\//, /^tests\//];
// Every DENY regex is case-insensitive (Argus S4): `public/Console/x.js` must not slip past `public/console/`
// on a case-insensitive checkout or host. WRITE_ALLOW stays case-sensitive (it only ever narrows).
export const WRITE_DENY: readonly RegExp[] = Object.freeze([
  /^\.claude\//i, /^netlify\//i, /^netlify\.toml$/i, /^package(-lock)?\.json$/i, /^scripts\//i, /^\.github\//i,
  /(^|\/)\.env/i, /^public\/sw\.js$/i,
  // D7: auth, roles, the console UI approvals go through, and the vendored auth library are human-only
  /^supabase\//i, /^public\/auth\//i, /^public\/js\/auth\//i, /^public\/console\//i, /^public\/js\/console\//i, /^public\/vendor\//i,
  // docs/07 F4: Netlify reads _headers/_redirects from the publish dir (routing + CSP); generated at build anyway
  /(^|\/)_headers$/i, /(^|\/)_redirects$/i,
  // generated copy of the server's matching module
  /^public\/js\/matching\.js$/i,
  // N1: the PWA manifest carries the app's install identity (id, start_url, scope)
  /^public\/manifest\.webmanifest$/i,
  // B1 (Argus 2026-12-12): shared UI code and styles loaded by the auth and console pages too, so an edit here
  // runs (or restyles) the approval UI as if it were deny-listed console code
  /^public\/js\/ui\.js$/i, /^public\/js\/app-shell\.js$/i, /^public\/css\//i,
  // S2: test helpers and the Vitest config run automatically in CI and locally (global-setup), next to env vars
  /^tests\/helpers\//i, /^vitest\.config\./i,
  // B1 follow-up (Argus 2026-12-12, re-review): a service worker's default and maximum scope is its own directory.
  // A new script at the site root could be registered with scope "/" and replace /sw.js, then serve any response
  // for /console/ and /auth/ pages and their deny-listed scripts. Only public/sw.js lives there, and it is denied.
  /^public\/[^/]+\.[cm]?js$/i,
]);
const READ_ALLOW = [...WRITE_ALLOW, /^README\.md$/, /^netlify\.toml$/, /^package\.json$/, /^CLAUDE\.md$/, /^knowledge\//];
const READ_DENY = [/(^|\/)\.env/i];

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 100_000;

/** null if allowed, else a short reason (safe to show to the model and the admin). */
export function checkPath(p: unknown, mode: 'read' | 'write'): string | null {
  if (typeof p !== 'string' || p.length < 1 || p.length > 200 || /[\x00-\x1f\x7f\\]/.test(p)) return 'invalid path';
  if (p.startsWith('/') || /^[a-z]:/i.test(p) || p.split('/').some((s) => s === '.' || s === '..' || s === '') || path.posix.normalize(p) !== p) {
    return 'path must be repo-relative and normalised';
  }
  const [allow, deny] = mode === 'read' ? [READ_ALLOW, READ_DENY] : [WRITE_ALLOW, WRITE_DENY];
  if (deny.some((re) => re.test(p))) return 'path is on the deny list';
  return allow.some((re) => re.test(p)) ? null : 'path is not on the allow list';
}

/** Validates a whole proposal's files. null if fine, else a reason. */
export function checkFiles(files: unknown): string | null {
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_FILES) return `between 1 and ${MAX_FILES} files`;
  const seen = new Set<string>();
  for (const f of files) {
    if (!f || typeof f !== 'object') return 'invalid file entry';
    const { path: p, new_content: c } = f as { path?: unknown; new_content?: unknown };
    const why = checkPath(p, 'write');
    if (why) return `${why}: ${String(p).slice(0, 200)}`;
    if (seen.has(p as string)) return `duplicate path: ${p}`;
    seen.add(p as string);
    if (typeof c !== 'string') return `content must be text: ${p}`;
    if (Buffer.byteLength(c, 'utf8') > MAX_FILE_BYTES) return `file over 100 KB: ${p}`;
    if (c.includes('\u0000') || c.includes('�')) return `content must be UTF-8 text: ${p}`;
  }
  return null;
}

// docs/07 F5 mitigation (b): flag patterns in proposed same-origin code that could read the admin's session,
// call console APIs or load foreign code. Shown next to the diff; the human still decides.
const RISKS: [RegExp, string][] = [
  [/localStorage|sessionStorage|indexedDB/, 'reads or writes browser storage (the Supabase session lives in localStorage)'],
  [/\bsb-[\w-]*auth-token|supabase/i, 'mentions the Supabase session or client'],
  [/\/api\/(proposals|jobs|agents)/, 'calls Agent Console APIs'],
  [/document\.cookie/, 'touches cookies'],
  [/\b(?:window\.|document\.)?location\s*(?:\.href)?\s*=|location\.(assign|replace)\(/, 'navigates the page programmatically'],
  [/<script\b|<iframe\b|<object\b|<embed\b/i, 'adds a script, iframe or embed tag'],
  [/\beval\s*\(|new\s+Function\s*\(|import\s*\(/, 'evaluates or imports code dynamically'],
  // Absolute URLs to any host but TheMealDB, including IP literals (`http://10.0.0.1`, `http://[::1]`), single-label
  // hosts and the WHATWG-tolerated `https:\\evil` / `https:/evil` spellings. The host must END at `www.themealdb.com`,
  // so `www.themealdb.com.evil.example` and `www.themealdb.com@evil.example` are flagged too.
  [/\b(?:https?|wss?|ftp):[\/\\]*(?!www\.themealdb\.com(?=[\/?#'"`\s)\]]|$))[\w[]/i, 'references an external URL'],
  // Protocol-relative `//host` inside a string, template or url(...). Anchored on the opening quote or bracket so
  // ordinary `//` comments are not flagged.
  [/(?:['"`(]\s*|=)[\/\\]{2,}(?!www\.themealdb\.com(?=[\/?#'"`\s)\]]|$))[\w[]/i, 'references an external URL (protocol-relative //host)'],
  [/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/, 'writes HTML from strings'],
  [/serviceWorker\.register|navigator\.serviceWorker/, 'touches the service worker'],
  // B1 follow-up: /sw.js serves cached same-origin files cache-first, including the deny-listed scripts the auth and
  // console pages load. Any page script can write Cache Storage, so a write there can replace them.
  // Covers caches.open / caches?.open / self.caches['open'] / window["caches"] / const { caches } = self.
  [/\bcaches\s*(?:\?\.|\.|\[)|\.\s*caches\b|['"`]caches['"`]|\{[^}]*\bcaches\b[^}]*\}\s*=|\bCacheStorage\b/, 'writes or reads Cache Storage (the service worker serves the auth and console scripts from it)'],
];
// S3 (Argus 2026-12-12): characters that render as nothing (or reorder text) in the diff, so the code a reviewer
// reads is not the code that runs ("Trojan Source", CVE-2021-42574). Flagged when the change ADDS any, with the
// first line, because an unchanged BOM or ZWJ in the old file is not news.
const INVISIBLES: [RegExp, string][] = [
  [/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g,
    'contains bidirectional text control characters or marks (U+061C, U+200E, U+200F, U+202A–202E, U+2066–2069) that can make the diff show different code than what runs'],
  // S3 gaps (Argus re-review): soft hyphen, Mongolian vowel separator, invisible math operators, and the tag block
  // U+E0000–E007F, which is outside the BMP, so it is matched as its UTF-16 surrogate pair (no `u` flag here).
  [/[\u00AD\u180E\u200B-\u200D\u2060-\u2064\uFEFF]|\uDB40[\uDC00-\uDC7F]/g,
    'contains zero-width characters and other invisible characters (U+00AD, U+180E, U+200B–200D, U+2060–2064, U+FEFF, tags U+E0000–E007F) that are invisible in the diff'],
  // Hangul fillers render as blank space but are valid JavaScript identifier characters: an "invisible" variable.
  [/[\u115F\u1160\u3164\uFFA0]/g,
    'contains Hangul filler characters (U+115F, U+1160, U+3164, U+FFA0) that look like blank space but can be JavaScript identifiers'],
];
const count = (re: RegExp, s: string) => s.match(re)?.length ?? 0;

// Test files run automatically (`vitest run` in CI and on developer machines) next to env vars and the developer's
// home directory, so for tests/** we also flag process, environment, file-system, OS and network access.
const TEST_RISKS: [RegExp, string][] = [
  [/\bchild_process\b|(?<![.\w])(?:execSync|execFileSync|execFile|spawnSync|spawn|fork)\s*\(/, 'test runs shell commands or child processes (child_process)'],
  [/\bprocess\s*(?:\?\.|\.)\s*env\b|\bprocess\s*\[\s*['"`]env['"`]\s*\]|\{[^}]*\benv\b[^}]*\}\s*=\s*(?:globalThis\.)?process\b/, 'test reads environment variables (process.env holds secrets in CI)'],
  [/['"`](?:node:)?fs(?:\/promises)?['"`]/, 'test imports the file system module (node:fs)'],
  [/\b(?:writeFile|appendFile|createWriteStream|copyFile|rename|unlink|rmdir|rm|mkdir|symlink|chmod|truncate|cp)(?:Sync)?\s*\(/, 'test writes, moves or deletes files'],
  [/['"`](?:node:)?os['"`]|\bhomedir\s*\(|\buserInfo\s*\(/, 'test reads the home directory or OS user details (where local credentials live)'],
  // fetch with a literal same-origin path or a literal loopback URL is fine; any other target is flagged.
  [/\bfetch\s*\(\s*(?!['"`](?:\/(?![\/\\])|https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?![\w.-])))|\b(?:https?|http2|net|tls|dgram)\s*\.\s*(?:request|get|connect|createConnection)\s*\(|['"`](?:node:)?(?:net|tls|dgram|http2|dns)['"`]|\bundici\b|\bnew\s+WebSocket\s*\(|\bXMLHttpRequest\b|\bsendBeacon\b/,
    'test makes network requests to a host that is not a literal loopback or same-origin path (check every target is a local mock)'],
];

/** Risk flags shown next to the diff. `filePath` (repo-relative) enables the extra checks for tests/**. */
export function riskFlags(newContent: string, oldContent = '', filePath = ''): string[] {
  const out: string[] = [];
  const rules = /^tests\//.test(filePath) ? [...RISKS, ...TEST_RISKS] : RISKS;
  for (const [re, why] of rules) if (re.test(newContent) && !re.test(oldContent)) out.push(why);
  const oldLines = new Set(oldContent.split('\n'));
  for (const [re, why] of INVISIBLES) {
    if (count(re, newContent) <= count(re, oldContent)) continue;
    const one = new RegExp(re.source);
    const lines = newContent.split('\n');
    let i = lines.findIndex((l) => one.test(l) && !oldLines.has(l));
    if (i < 0) i = lines.findIndex((l) => one.test(l));
    out.push(`${why}; first on line ${i + 1}`);
  }
  return out;
}
