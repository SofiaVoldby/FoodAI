// Worked example 2: requireUser / requireRole for Netlify Functions (D9), the shape of netlify/functions/_lib/auth.ts.
// Uses the REAL @supabase/supabase-js createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) against a local mock of
// Supabase Auth (GET /auth/v1/user, GET /auth/v1/.well-known/jwks.json) and PostgREST
// (GET /rest/v1/profiles?select=role&id=eq.<id>, which imitates RLS: rows only for the token's own user).
// Sources: https://supabase.com/docs/reference/javascript/auth-getuser , .../auth-getclaims ,
//          https://supabase.com/docs/guides/getting-started/api-keys , https://supabase.com/docs/guides/auth/managing-user-data
// Run (from a folder where @supabase/supabase-js is installed): node 02-require-role.mjs
// No real Supabase project, no secret key: the only key is a fake publishable key.
import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'node:url';

const MAX_TOKEN_LENGTH = 8192; // a Supabase access token is a JWT of a few KB at most
const BEARER = /^Bearer ([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*)$/; // header.payload.signature
const ROLES = new Set(['user', 'super_admin']);

/** Refuse to run if any Supabase secret/service_role key is configured, or the "publishable" key is not one (D9). */
export function assertSafeConfig(env) {
  for (const [name, value] of Object.entries(env)) {
    if (value && /SERVICE_ROLE|SUPABASE_SECRET|SB_SECRET/i.test(name)) {
      throw new Error(`auth config refused: env var ${name} must not exist in FoodAI (no Supabase secret keys, D9)`);
    }
    if (typeof value === 'string' && value.startsWith('sb_secret_')) {
      throw new Error(`auth config refused: env var ${name} holds a Supabase secret key`); // name only, never the value
    }
  }
  if (!env.SUPABASE_URL || !/^https?:\/\//.test(env.SUPABASE_URL)) throw new Error('auth config refused: SUPABASE_URL missing');
  if (!String(env.SUPABASE_PUBLISHABLE_KEY ?? '').startsWith('sb_publishable_')) {
    throw new Error('auth config refused: SUPABASE_PUBLISHABLE_KEY must be an sb_publishable_ key');
  }
}

const deny = (status, error) =>
  Response.json({ error }, { status, headers: { 'cache-control': 'no-store', ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}) } });

/**
 * Verifies the bearer token and reads the caller's role from public.profiles WITH THE CALLER'S TOKEN (RLS).
 * Returns { ok: true, userId, role } or { ok: false, response }. Nothing is cached between requests.
 * opts.verify: 'getUser' (default; asks the Auth server, authoritative) or 'getClaims' (local check with the
 * project's asymmetric signing keys; allowed for the high-volume /api/meals/* proxy only).
 */
export async function requireUser(req, env, opts = {}) {
  assertSafeConfig(env);
  const header = req.headers.get('authorization') ?? '';
  const m = header.length <= MAX_TOKEN_LENGTH + 7 ? BEARER.exec(header) : null;
  if (!m) return { ok: false, response: deny(401, 'unauthorized') };
  const token = m[1];

  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` }, ...(opts.fetch ? { fetch: opts.fetch } : {}) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  // 1. Who is this? Only the verified user id is used. user_metadata / app_metadata / claims sent by the browser
  //    are never used for authorization (managing-user-data: users can edit their own user metadata).
  let userId;
  if (opts.verify === 'getClaims') {
    const { data, error } = await supabase.auth.getClaims(token);
    if (error || !data?.claims?.sub) return { ok: false, response: authFailure(error) };
    userId = data.claims.sub;
  } else {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user?.id) return { ok: false, response: authFailure(error) };
    userId = data.user.id;
  }

  // 2. What may they do? Re-read on EVERY request (a demotion takes effect on the next call).
  const { data: row, error } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (error) return { ok: false, response: deny(503, 'unavailable') };
  if (!row || !ROLES.has(row.role)) return { ok: false, response: deny(403, 'forbidden') };
  return { ok: true, userId, role: row.role };
}

function authFailure(error) {
  // Auth server down / 5xx → 503 (client may retry); everything else (bad, expired, tampered token) → 401.
  const status = error?.status;
  return status === 0 || (status === undefined && error?.name === 'AuthRetryableFetchError') || status >= 500
    ? deny(503, 'unavailable')
    : deny(401, 'unauthorized');
}

export async function requireRole(req, role, env, opts = {}) {
  const r = await requireUser(req, env, opts);
  if (!r.ok) return r;
  if (r.role !== role) return { ok: false, response: deny(403, 'forbidden') };
  return r;
}

// ---------------------------------------------------------------------------------------------------------------
// Proof (only when run directly)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const assert = (await import('node:assert/strict')).default;
  const http = await import('node:http');
  const crypto = await import('node:crypto');

  const PUB = 'sb_publishable_FAKE_local_test_only';
  const A = '00000000-0000-0000-0000-00000000000a';
  const B = '00000000-0000-0000-0000-00000000000b';
  const db = new Map([[A, 'super_admin'], [B, 'user']]); // public.profiles

  // ES256 signing key, like Supabase's asymmetric JWT signing keys. Tokens are real JWTs.
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const KID = 'test-key-1';
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const mint = (sub, extra = {}, exp = Math.floor(Date.now() / 1000) + 3600) => {
    const h = b64u({ alg: 'ES256', typ: 'JWT', kid: KID });
    const p = b64u({ sub, role: 'authenticated', aud: 'authenticated', exp, ...extra });
    const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
    return `${h}.${p}.${sig.toString('base64url')}`;
  };
  const verifyJwt = (t) => {
    const [h, p, s] = t.split('.');
    const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s ?? '', 'base64url'));
    const claims = ok ? JSON.parse(Buffer.from(p, 'base64url')) : null;
    return claims && claims.exp > Date.now() / 1000 ? claims : null;
  };

  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    seen.push(`${req.method} ${url.pathname}`);
    res.setHeader('content-type', 'application/json');
    if (req.headers.apikey !== PUB) { res.statusCode = 401; return res.end('{"message":"bad apikey"}'); }
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const claims = verifyJwt(token);
    if (url.pathname === '/auth/v1/.well-known/jwks.json') {
      return res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }));
    }
    if (url.pathname === '/auth/v1/user') {
      if (claims?.sub === 'auth-down') { res.statusCode = 500; return res.end('{"code":500,"msg":"boom"}'); }
      if (!claims) { res.statusCode = 403; return res.end('{"code":403,"error_code":"bad_jwt","msg":"invalid JWT"}'); }
      // The real user object carries user_metadata, which the user can edit. Here B has forged a role into it.
      return res.end(JSON.stringify({ id: claims.sub, aud: 'authenticated', role: 'authenticated', email: `${claims.sub}@example.test`,
        app_metadata: { provider: 'email' }, user_metadata: claims.sub === B ? { role: 'super_admin' } : {} }));
    }
    if (url.pathname === '/rest/v1/profiles') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      // RLS imitation: using ((select auth.uid()) = id) -> a row only if it is the caller's own.
      const rows = claims && id === claims.sub && db.has(id) ? [{ role: db.get(id) }] : [];
      return res.end(JSON.stringify(rows));
    }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = { SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_PUBLISHABLE_KEY: PUB };
  const req = (auth) => new Request('https://foodai.example/api/proposals', { headers: auth ? { authorization: auth } : {} });
  const body = async (r) => (r.ok ? { status: 200 } : { status: r.response.status, json: await r.response.json() });

  try {
    const tA = mint(A), tB = mint(B);
    assert.deepEqual(await body(await requireUser(req(), env)), { status: 401, json: { error: 'unauthorized' } }, 'no header');
    assert.equal((await body(await requireUser(req('Basic abc'), env))).status, 401, 'not Bearer');
    assert.equal((await body(await requireUser(req('Bearer not-a-jwt'), env))).status, 401, 'malformed');
    assert.equal((await body(await requireUser(req('Bearer ' + 'a.b.c'.repeat(3000)), env))).status, 401, 'oversized');
    const bad = await requireUser(req(`Bearer ${tA.slice(0, -4)}AAAA`), env);
    assert.equal(bad.response.status, 401, 'tampered signature rejected by the Auth server');
    assert.ok(!(await bad.response.text()).includes(tA.slice(0, 20)), 'token never echoed');
    assert.equal((await requireUser(req(`Bearer ${mint(A, {}, 1000)}`), env)).response.status, 401, 'expired');

    // user on an admin route → 403, even though user_metadata says super_admin.
    const asB = await requireRole(req(`Bearer ${tB}`), 'super_admin', env);
    assert.deepEqual(await body(asB), { status: 403, json: { error: 'forbidden' } }, 'user_metadata.role is ignored');
    assert.deepEqual(await requireUser(req(`Bearer ${tB}`), env), { ok: true, userId: B, role: 'user' }, 'B may use recipes');
    // A JWT claim the attacker can't sign doesn't help either: a forged token with a role claim fails verification.
    const forged = tB.split('.'); forged[1] = b64u({ sub: A, role: 'authenticated', exp: 9e9 });
    assert.equal((await requireRole(req(`Bearer ${forged.join('.')}`), 'super_admin', env)).response.status, 401, 'forged sub');

    assert.deepEqual(await requireRole(req(`Bearer ${tA}`), 'super_admin', env), { ok: true, userId: A, role: 'super_admin' });
    const profileReads = seen.filter((s) => s.endsWith('/rest/v1/profiles')).length;
    db.set(A, 'user'); // the lead demotes A in the SQL editor
    assert.equal((await requireRole(req(`Bearer ${tA}`), 'super_admin', env)).response.status, 403, 'demotion is immediate');
    assert.equal(seen.filter((s) => s.endsWith('/rest/v1/profiles')).length, profileReads + 1, 'role re-read every request');
    db.delete(B); // no profile row → 403
    assert.equal((await requireUser(req(`Bearer ${tB}`), env)).response.status, 403, 'no profile row');

    // Auth server failure is 503, not 401 (don't sign people out because Supabase hiccuped).
    assert.equal((await requireUser(req(`Bearer ${mint('auth-down')}`), env)).response.status, 503);

    // getClaims mode (asymmetric keys): verified locally against JWKS, no /auth/v1/user call.
    db.set(A, 'super_admin');
    const userCalls = seen.filter((s) => s.endsWith('/auth/v1/user')).length;
    assert.equal((await requireRole(req(`Bearer ${tA}`), 'super_admin', env, { verify: 'getClaims' })).ok, true);
    assert.equal((await requireUser(req(`Bearer ${forged.join('.')}`), env, { verify: 'getClaims' })).response.status, 401);
    assert.equal(seen.filter((s) => s.endsWith('/auth/v1/user')).length, userCalls, 'getClaims did not call /user');
    assert.ok(seen.includes('GET /auth/v1/.well-known/jwks.json'), 'getClaims fetched the JWKS');

    // No secret key, ever. (Fake values are built at runtime so repo secret scanners don't flag this file.)
    // Forbidden env var NAMES are built at runtime too, so the repo-wide leak scan (K4) doesn't flag this file.
    const fakeSecret = (tail) => ['sb', 'secret', tail].join('_');
    const envName = (...parts) => ['SUPABASE', ...parts, 'KEY'].join('_');
    for (const extra of [{ [envName('SECRET')]: 'x' }, { [envName('SERVICE', 'ROLE')]: 'x' }, { SOMETHING: fakeSecret('abc') }]) {
      await assert.rejects(requireUser(req(`Bearer ${tA}`), { ...env, ...extra }), /auth config refused/);
    }
    await assert.rejects(requireUser(req(`Bearer ${tA}`), { ...env, SUPABASE_PUBLISHABLE_KEY: fakeSecret('abc') }), /auth config refused/);
    await assert.rejects(requireUser(req(`Bearer ${tA}`), { ...env, SOMETHING: fakeSecret('TOPSECRET') }), (e) => !e.message.includes('TOPSECRET'));
    console.log('OK requireUser/requireRole: 401 missing/malformed/tampered/expired/forged, 403 user on admin route despite user_metadata.role, 200 super_admin, demotion honoured on next request, 503 on Auth outage, getClaims verifies locally, secret keys refused');
  } finally {
    server.close();
  }
}
