// Local stand-in for a Supabase project: Auth (/auth/v1/*) + PostgREST (/rest/v1/profiles) + JWKS.
// Used by unit tests (server-side supabase-js) and E2E (browser supabase-js), never a real project, never a
// secret key (D9). Tokens are real ES256 JWTs, like Supabase's asymmetric signing keys, so getUser AND getClaims
// are exercised for real. The profiles endpoint imitates RLS: a caller only ever sees their OWN row.
// Test-only control endpoints live under /__test/* (not part of Supabase).
import http from 'node:http';
import crypto from 'node:crypto';

export const FAKE_PUBLISHABLE_KEY = 'sb_publishable_FAKE_local_test_only';

export async function startMockSupabase({ port = 0, host = '127.0.0.1' } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const KID = 'mock-key-1';
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const users = new Map(); // id -> { id, email, password, confirmed, role (profiles), hasProfile, anonymous }
  const byEmail = new Map();
  const refresh = new Map(); // refresh token -> user id
  const codes = new Map(); // auth code -> { challenge, userId, type }
  const requests = [];
  let authDown = false;

  const mint = (u, { exp = Math.floor(Date.now() / 1000) + 3600, extra = {} } = {}) => {
    const h = b64u({ alg: 'ES256', typ: 'JWT', kid: KID });
    const p = b64u({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, exp, iat: Math.floor(Date.now() / 1000), is_anonymous: !!u.anonymous, session_id: crypto.randomUUID(), ...extra });
    const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
    return `${h}.${p}.${sig.toString('base64url')}`;
  };
  const verify = (t) => {
    const parts = String(t ?? '').split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    let ok = false;
    try { ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')); } catch { ok = false; }
    if (!ok) return null;
    const claims = JSON.parse(Buffer.from(p, 'base64url'));
    return claims.exp > Date.now() / 1000 ? claims : null;
  };
  const userJson = (u) => ({
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, is_anonymous: !!u.anonymous,
    email_confirmed_at: u.confirmed ? new Date(0).toISOString() : null, app_metadata: { provider: 'email' },
    user_metadata: u.metadata ?? {}, identities: [], created_at: new Date(0).toISOString(), updated_at: new Date().toISOString(),
  });
  const session = (u) => {
    const rt = crypto.randomBytes(16).toString('hex');
    refresh.set(rt, u.id);
    return { access_token: mint(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: rt, user: userJson(u) };
  };
  function addUser({ email, password = 'correct horse battery', role = 'user', confirmed = true, hasProfile = true, id = crypto.randomUUID(), metadata, anonymous = false }) {
    const u = { id, email, password, role, confirmed, hasProfile, metadata, anonymous };
    users.set(id, u);
    byEmail.set(email.toLowerCase(), u);
    return u;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? (() => { try { return JSON.parse(raw); } catch { return {}; } })() : {};
    requests.push({ method: req.method, path: url.pathname, search: url.search, headers: req.headers, body });
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-credentials', 'true');
      res.setHeader('access-control-expose-headers', 'content-range, x-supabase-api-version');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] ?? '*');
      res.writeHead(204); return res.end();
    }
    const send = (status, obj, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
    const authErr = (status, code, msg) => send(status, { code: status, error_code: code, msg });
    const p = url.pathname;

    // ---- test controls ----
    if (p === '/__test/users' && req.method === 'POST') { const u = addUser(body); return send(200, { id: u.id }); }
    if (p === '/__test/role' && req.method === 'POST') { const u = byEmail.get(String(body.email).toLowerCase()); if (!u) return send(404, {}); if (body.role === null) u.hasProfile = false; else { u.role = body.role; u.hasProfile = true; } return send(200, { ok: true }); }
    if (p === '/__test/confirm' && req.method === 'POST') { const u = byEmail.get(String(body.email).toLowerCase()); if (u) u.confirmed = true; return send(200, { ok: !!u }); }
    if (p === '/__test/auth-down' && req.method === 'POST') { authDown = !!body.down; return send(200, { ok: true }); }
    if (p === '/__test/requests') return send(200, requests.map(({ method, path, search }) => ({ method, path, search })));

    // /authorize is a top-level browser navigation (no headers possible); real Supabase serves it without an apikey.
    if (p !== '/auth/v1/authorize' && req.headers.apikey !== FAKE_PUBLISHABLE_KEY) return send(401, { message: 'Invalid API key' });
    if (authDown && p.startsWith('/auth/v1/user')) return send(500, { code: 500, msg: 'mock outage' });

    if (p === '/auth/v1/.well-known/jwks.json') {
      return send(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] });
    }
    if (p === '/auth/v1/signup' && req.method === 'POST') {
      const email = String(body.email ?? '').toLowerCase();
      if (!email.includes('@')) return authErr(400, 'validation_failed', 'bad email');
      if (String(body.password ?? '').length < 8) return authErr(422, 'weak_password', 'weak');
      const existing = byEmail.get(email);
      // Confirm email is on: no session; an existing address gets an obfuscated user (no enumeration).
      if (existing) return send(200, { id: crypto.randomUUID(), aud: 'authenticated', role: '', email, identities: [] });
      const u = addUser({ email, password: body.password, confirmed: false, metadata: body.data }); // role always 'user' (signup trigger, D8)
      return send(200, userJson(u));
    }
    if (p === '/auth/v1/token' && req.method === 'POST') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const u = byEmail.get(String(body.email ?? '').toLowerCase());
        if (!u || u.password !== body.password) return authErr(400, 'invalid_credentials', 'Invalid login credentials');
        if (!u.confirmed) return authErr(400, 'email_not_confirmed', 'Email not confirmed');
        return send(200, session(u));
      }
      if (grant === 'refresh_token') {
        const id = refresh.get(body.refresh_token);
        if (!id) return authErr(400, 'refresh_token_not_found', 'Invalid Refresh Token');
        refresh.delete(body.refresh_token);
        return send(200, session(users.get(id)));
      }
      if (grant === 'pkce') {
        const c = codes.get(body.auth_code);
        codes.delete(body.auth_code);
        const challenge = c && crypto.createHash('sha256').update(String(body.code_verifier ?? '')).digest('base64url');
        if (!c || challenge !== c.challenge) return authErr(400, 'flow_state_not_found', 'invalid flow state');
        return send(200, session(users.get(c.userId)));
      }
      return authErr(400, 'unsupported_grant_type', 'bad grant');
    }
    if (p === '/auth/v1/authorize' && req.method === 'GET') {
      // "Continue with Google": skip Google; sign in (or create) the configured Google test user and return a PKCE code.
      if (url.searchParams.get('provider') !== 'google') return authErr(400, 'validation_failed', 'provider');
      const redirectTo = url.searchParams.get('redirect_to');
      const challenge = url.searchParams.get('code_challenge');
      const u = byEmail.get('google.user@example.test') ?? addUser({ email: 'google.user@example.test', password: crypto.randomUUID() });
      const code = crypto.randomUUID();
      codes.set(code, { challenge, userId: u.id });
      const to = new URL(redirectTo);
      to.searchParams.set('code', code);
      res.writeHead(302, { location: to.toString() }); return res.end();
    }
    if (p === '/__test/email-link' && req.method === 'POST') {
      // What the confirmation / recovery email would contain (PKCE): a code for the redirect URL.
      const u = byEmail.get(String(body.email).toLowerCase());
      const code = crypto.randomUUID();
      codes.set(code, { challenge: body.challenge, userId: u.id, type: body.type });
      if (body.type === 'signup') u.confirmed = true;
      return send(200, { code });
    }
    if (p === '/auth/v1/recover' && req.method === 'POST') return send(200, {});
    if (p === '/auth/v1/logout' && req.method === 'POST') { res.writeHead(204); return res.end(); }
    if (p === '/auth/v1/user') {
      const claims = verify((req.headers.authorization ?? '').replace(/^Bearer /, ''));
      const u = claims && users.get(claims.sub);
      if (!u) return authErr(403, 'bad_jwt', 'invalid JWT');
      if (req.method === 'PUT') { if (body.password) u.password = body.password; return send(200, userJson(u)); }
      return send(200, userJson(u));
    }
    if (p === '/rest/v1/profiles' && req.method === 'GET') {
      const claims = verify((req.headers.authorization ?? '').replace(/^Bearer /, ''));
      if (!claims) return send(401, { code: 'PGRST301', message: 'JWT invalid' });
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const u = users.get(claims.sub);
      // RLS: using ((select auth.uid()) = id). A user never sees another user's row.
      const rows = u && u.hasProfile && id === claims.sub ? [{ role: u.role }] : [];
      return send(200, rows, { 'content-range': `0-${rows.length - 1}/*` });
    }
    if (p.startsWith('/rest/v1/profiles')) return send(403, { code: '42501', message: 'permission denied for table profiles' });
    return send(404, { message: 'not found' });
  });
  await new Promise((r) => server.listen(port, host, r));
  const url = `http://${host}:${server.address().port}`;
  return {
    url, publishableKey: FAKE_PUBLISHABLE_KEY, requests, addUser, mint, users, byEmail,
    setRole(email, role) { const u = byEmail.get(email.toLowerCase()); if (role === null) u.hasProfile = false; else { u.role = role; u.hasProfile = true; } },
    setAuthDown(v) { authDown = v; },
    close: () => new Promise((r) => server.close(r)),
  };
}
