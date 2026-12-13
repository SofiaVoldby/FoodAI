// Build-time check of the Supabase settings (owner: netlify-engineer; reviewer: security-expert).
// Why it exists: /api/config and every protected function refuse to run (503 config_missing) when these settings
// are missing or unsafe, but the build used to succeed anyway. A broken site was then published, or a later build
// failed for another reason while Netlify kept serving the older, broken one. This check runs first in
// `npm run build`. It fails a production build with a clear message, so the deploy log says what is wrong.
// It mirrors assertSafeConfig in netlify/functions/_lib/auth.ts. Messages name variables, NEVER values.

const FORBIDDEN_NAME = /SERVICE_ROLE|SUPABASE_SECRET|SB_SECRET|JWT_SECRET/i;

/** Returns a list of problems (strings without values). Empty list = OK. */
export function checkSupabaseEnv(env) {
  const problems = [];
  for (const [name, value] of Object.entries(env)) {
    if (value && FORBIDDEN_NAME.test(name)) {
      problems.push(`${name} must not exist on this site (D9: no Supabase secret / service_role key). Delete it in Netlify; ` +
        'if a Netlify-Supabase integration created it, remove the integration\'s variables too.');
    }
    if (typeof value === 'string' && value.startsWith('sb_' + 'secret_')) {
      problems.push(`${name} holds a Supabase SECRET key. Use only the publishable key (sb_publishable_…).`);
    }
  }
  const url = env.SUPABASE_URL;
  if (!url) {
    problems.push('SUPABASE_URL is not set for this build. Check: Netlify > Project configuration > Environment variables ' +
      '(same value for all deploy contexts), then trigger a new deploy.');
  } else if (url !== url.trim() || /^["']|["']$/.test(url)) {
    problems.push('SUPABASE_URL has surrounding spaces or quotes. Paste the bare URL, e.g. https://<project-ref>.supabase.co');
  } else if (!/^https?:\/\/[^/]+/.test(url)) {
    // Same test as assertSafeConfig in _lib/auth.ts. new URL() alone is more lenient (accepts "https:host",
    // "https:/host", "HTTPS://host"), which would let the build pass while every function still answers 503.
    problems.push('SUPABASE_URL must start with https:// (lowercase, two slashes). Expected https://<project-ref>.supabase.co');
  } else {
    let u = null;
    try { u = new URL(url); } catch { /* reported below */ }
    if (!u) problems.push('SUPABASE_URL is not a valid URL. Expected https://<project-ref>.supabase.co');
    else if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) {
      problems.push('SUPABASE_URL must start with https://');
    }
  }
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!key) {
    problems.push('SUPABASE_PUBLISHABLE_KEY is not set for this build (same place as SUPABASE_URL).');
  } else if (key !== key.trim() || /^["']|["']$/.test(key)) {
    problems.push('SUPABASE_PUBLISHABLE_KEY has surrounding spaces or quotes. Paste the bare key.');
  } else if (!key.startsWith('sb_publishable_')) {
    problems.push('SUPABASE_PUBLISHABLE_KEY must be the publishable key that starts with sb_publishable_ ' +
      '(Supabase > Project Settings > API Keys). The legacy "anon" JWT (eyJ…) is not accepted.');
  }
  return problems;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const problems = checkSupabaseEnv(process.env);
  const onNetlify = process.env.NETLIFY === 'true';
  const context = process.env.CONTEXT ?? 'local';
  if (problems.length === 0) {
    console.log('check-env: Supabase settings OK (values not printed)');
  } else {
    const header = `check-env: Supabase settings problem(s) in the "${context}" build. Sign-in and recipes will show ` +
      '"Sign-in isn\'t set up yet" until fixed:';
    console.error([header, ...problems.map((p) => `  - ${p}`),
      '  Note: these two values are public by design. Do NOT flag them "Contains secret values": Netlify secret',
      '  scanning would then fail the build, because the CSP in public/_headers must contain the Supabase origin.'].join('\n'));
    // Fail the published (production) build so a broken site is never deployed; other contexts only warn.
    if (onNetlify && context === 'production') process.exit(1);
  }
}
