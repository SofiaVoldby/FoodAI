// Server-enforced allow/deny list for agent-proposed edits (docs/04 §4.5.4, docs/07 §7.11.2).
// Checked in propose_change AND again at approve. Deny wins. Owner: agent-console-engineer. Reviewer: security-expert.
// Changes to this list need security-expert + agent-console-engineer sign-off and the lead's approval.
import path from 'node:path';

const WRITE_ALLOW = [/^public\//, /^src\//, /^docs\//, /^tests\//];
const WRITE_DENY = [
  /^\.claude\//, /^netlify\//, /^netlify\.toml$/, /^package(-lock)?\.json$/, /^scripts\//, /^\.github\//,
  /(^|\/)\.env/, /^public\/sw\.js$/,
  // D7: auth, roles, the console UI approvals go through, and the vendored auth library are human-only
  /^supabase\//, /^public\/auth\//, /^public\/js\/auth\//, /^public\/console\//, /^public\/js\/console\//, /^public\/vendor\//,
  // docs/07 F4: Netlify reads _headers/_redirects from the publish dir (routing + CSP); generated at build anyway
  /(^|\/)_headers$/, /(^|\/)_redirects$/,
  // generated copy of the server's matching module, and the PWA manifest's install identity
  /^public\/js\/matching\.js$/,
];
const READ_ALLOW = [...WRITE_ALLOW, /^README\.md$/, /^netlify\.toml$/, /^package\.json$/, /^CLAUDE\.md$/, /^knowledge\//];
const READ_DENY = [/(^|\/)\.env/];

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
  [/https?:\/\/(?!www\.themealdb\.com)[a-z0-9.-]+\.[a-z]{2,}/i, 'references an external URL'],
  [/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/, 'writes HTML from strings'],
  [/serviceWorker\.register|navigator\.serviceWorker/, 'touches the service worker'],
];
export function riskFlags(newContent: string, oldContent = ''): string[] {
  const out: string[] = [];
  for (const [re, why] of RISKS) if (re.test(newContent) && !re.test(oldContent)) out.push(why);
  return out;
}
