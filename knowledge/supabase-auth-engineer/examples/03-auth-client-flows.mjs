// Worked example 3: the browser-side auth flows (D7) with the REAL @supabase/supabase-js against a local mock of
// Supabase Auth. The mock logs every request, so the paths and bodies below are what supabase-js really sends
// (checked, not assumed). An in-memory storage adapter stands in for localStorage.
// Sources: https://supabase.com/docs/reference/javascript (signUp, signInWithPassword, signOut, resetPasswordForEmail,
//          updateUser, signInWithOAuth, exchangeCodeForSession, onAuthStateChange),
//          https://supabase.com/docs/guides/auth/sessions/pkce-flow , https://supabase.com/docs/guides/auth/passwords
// Run (from a folder where @supabase/supabase-js is installed): node 03-auth-client-flows.mjs
import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'node:url';

/** One neutral message per situation; never reveals whether an account exists (signInWithPassword docs). */
export function friendlyAuthError(error) {
  if (!error) return null;
  if (error.status === 429 || /rate_limit/.test(error.code ?? '')) return 'Too many attempts. Wait a few minutes and try again.';
  if (error.code === 'weak_password') return 'Choose a longer password.';
  if (error.code === 'email_not_confirmed') return 'Confirm your email first. Check your inbox for the link.';
  if (error.code === 'invalid_credentials' || error.status === 400) return 'Email or password is incorrect.';
  return 'Something went wrong. Try again.';
}

/** FoodAI's auth module (public/js/auth/ in the real app). cfg comes from GET /api/config, never from page code. */
export function createFoodAuth({ supabaseUrl, supabasePublishableKey, siteOrigin }, { storage, fetch } = {}) {
  const supabase = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !storage, // in a browser the client exchanges ?code= itself on /auth/callback
      ...(storage ? { storage } : {}),
    },
    ...(fetch ? { global: { fetch } } : {}),
  });
  const callback = `${siteOrigin}/auth/callback`;
  const reset = `${siteOrigin}/auth/reset`;
  return {
    supabase,
    async signUp(email, password) {
      // No options.data: roles never travel in user metadata (D8). The signup trigger sets role 'user'.
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callback } });
      return error ? { ok: false, message: friendlyAuthError(error) }
        : { ok: true, needsEmailConfirmation: !data.session, message: 'Check your email to confirm your account.' };
    },
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return error ? { ok: false, message: friendlyAuthError(error) } : { ok: true };
    },
    async signOut() {
      // Default scope is 'global' (every device). A Sign out button should only end this device's session.
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      return { ok: !error };
    },
    async sendReset(email) {
      await supabase.auth.resetPasswordForEmail(email, { redirectTo: reset });
      return { ok: true, message: 'If an account exists for that email, we sent a reset link.' }; // same text either way
    },
    async setNewPassword(password) {
      const { error } = await supabase.auth.updateUser({ password });
      return error ? { ok: false, message: friendlyAuthError(error) } : { ok: true };
    },
    async googleUrl() {
      // In the browser omit skipBrowserRedirect: supabase-js then navigates to the URL itself.
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google', options: { redirectTo: callback, skipBrowserRedirect: true },
      });
      if (error) throw error;
      return data.url;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Proof (only when run directly)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const assert = (await import('node:assert/strict')).default;
  const http = await import('node:http');
  const { createHash } = await import('node:crypto');

  const PUB = 'sb_publishable_FAKE_local_test_only';
  const SITE = 'https://foodai.example';
  const user = { id: '00000000-0000-0000-0000-00000000000a', aud: 'authenticated', role: 'authenticated',
    email: 'a@example.test', app_metadata: { provider: 'email' }, user_metadata: {} };
  const session = (n) => ({ access_token: `at-${n}`, token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `rt-${n}`, user });
  const challenges = new Map(); // auth code -> { challenge, type }
  const log = [];

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const body = raw ? JSON.parse(raw) : null;
      log.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.authorization, apikey: req.headers.apikey, body });
      res.setHeader('content-type', 'application/json');
      const send = (status, obj) => { res.statusCode = status; res.end(obj === undefined ? '' : JSON.stringify(obj)); };
      const grant = url.searchParams.get('grant_type');
      switch (`${req.method} ${url.pathname}`) {
        case 'POST /auth/v1/signup': // Confirm email ON: a user, no session
          challenges.set('signup-code', { challenge: body.code_challenge, type: 'signup' });
          return send(200, { ...user, confirmation_sent_at: new Date().toISOString() });
        case 'POST /auth/v1/token':
          if (grant === 'password') {
            if (body.password === 'correct horse battery staple') return send(200, session(1));
            return send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
          }
          if (grant === 'pkce') { // the server checks S256(code_verifier) == the code_challenge it got earlier
            const c = challenges.get(body.auth_code);
            const s256 = createHash('sha256').update(body.code_verifier ?? '').digest('base64url');
            if (!c || c.challenge !== s256) return send(400, { code: 400, error_code: 'bad_code_verifier', msg: 'code challenge does not match' });
            challenges.delete(body.auth_code); // single use
            return send(200, session(c.type));
          }
          return send(400, {});
        case 'POST /auth/v1/logout': return send(204);
        case 'POST /auth/v1/recover':
          challenges.set('recovery-code', { challenge: body.code_challenge, type: 'recovery' });
          return send(200, {});
        case 'PUT /auth/v1/user': return send(200, { ...user, updated_at: new Date().toISOString() });
        default: return send(404, { msg: 'not mocked' });
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
  const auth = createFoodAuth({ supabaseUrl: base, supabasePublishableKey: PUB, siteOrigin: SITE }, { storage });
  const events = [];
  auth.supabase.auth.onAuthStateChange((event) => { events.push(event); });
  const last = () => log.at(-1);
  const sessionKey = () => [...mem.keys()].find((k) => k.endsWith('-auth-token'));

  try {
    // Sign up: POST /auth/v1/signup?redirect_to=<callback>, PKCE challenge in the body, no session until confirmed.
    const su = await auth.signUp('a@example.test', 'correct horse battery staple');
    assert.deepEqual([su.ok, su.needsEmailConfirmation], [true, true]);
    assert.equal(last().path, '/auth/v1/signup');
    assert.equal(last().query.redirect_to, `${SITE}/auth/callback`);
    assert.equal(last().body.code_challenge_method, 's256');
    assert.ok(last().body.code_challenge);
    assert.deepEqual(last().body.data, {}, 'supabase-js sends empty user metadata: no role travels with sign-up');
    assert.equal(last().apikey, PUB);

    // Wrong password: generic message, nothing stored.
    const bad = await auth.signIn('a@example.test', 'wrong');
    assert.deepEqual(bad, { ok: false, message: 'Email or password is incorrect.' });
    assert.equal(`${last().path}?grant_type=${last().query.grant_type}`, '/auth/v1/token?grant_type=password');
    assert.equal(sessionKey(), undefined);

    // Right password: session persisted in the storage adapter, SIGNED_IN emitted.
    assert.deepEqual(await auth.signIn('a@example.test', 'correct horse battery staple'), { ok: true });
    assert.ok(sessionKey() && JSON.parse(mem.get(sessionKey())).access_token === 'at-1');
    assert.ok(events.includes('SIGNED_IN'));

    // Sign out (local): POST /auth/v1/logout?scope=local with the user's token; session gone; SIGNED_OUT.
    assert.deepEqual(await auth.signOut(), { ok: true });
    assert.deepEqual([last().path, last().query.scope, last().auth], ['/auth/v1/logout', 'local', 'Bearer at-1']);
    assert.equal(sessionKey(), undefined);
    assert.equal((await auth.supabase.auth.getSession()).data.session, null);
    assert.equal(events.at(-1), 'SIGNED_OUT');

    // Forgot password: POST /auth/v1/recover?redirect_to=<reset page>, with a PKCE challenge; same message always.
    const rp = await auth.sendReset('a@example.test');
    assert.equal(rp.message, 'If an account exists for that email, we sent a reset link.');
    assert.deepEqual([last().path, last().query.redirect_to], ['/auth/v1/recover', `${SITE}/auth/reset`]);
    assert.ok(last().body.code_challenge);
    // The user clicks the email link and lands on /auth/reset?code=recovery-code in THIS browser.
    // (In the browser detectSessionInUrl does this exchange; here we call it like the docs' manual example.)
    const ex = await auth.supabase.auth.exchangeCodeForSession('recovery-code');
    assert.equal(ex.error, null, 'code_verifier matched the challenge sent with /recover');
    assert.equal(last().query.grant_type, 'pkce');
    assert.ok(last().body.code_verifier && last().body.auth_code === 'recovery-code');
    assert.equal(events.at(-1), 'PASSWORD_RECOVERY', 'recovery exchange emits PASSWORD_RECOVERY, not SIGNED_IN');
    assert.deepEqual(await auth.setNewPassword('a much better passphrase'), { ok: true });
    assert.deepEqual([last().method, last().path, last().auth, last().body.password],
      ['PUT', '/auth/v1/user', 'Bearer at-recovery', 'a much better passphrase']);
    assert.equal(events.at(-1), 'USER_UPDATED');
    // The code is single use.
    assert.ok((await auth.supabase.auth.exchangeCodeForSession('recovery-code')).error);
    await auth.signOut();

    // Continue with Google: an authorize URL on the Supabase Auth server, with provider, redirect_to and S256 challenge.
    const u = new URL(await auth.googleUrl());
    assert.equal(`${u.origin}${u.pathname}`, `${base}/auth/v1/authorize`);
    assert.equal(u.searchParams.get('provider'), 'google');
    assert.equal(u.searchParams.get('redirect_to'), `${SITE}/auth/callback`);
    assert.match(u.searchParams.get('code_challenge') ?? '', /^[A-Za-z0-9_-]{43}$/);
    assert.equal(u.searchParams.get('code_challenge_method'), 's256');
    // Google → Supabase /auth/v1/callback → our /auth/callback?code=… ; the exchange proves the verifier stayed local.
    challenges.set('google-code', { challenge: u.searchParams.get('code_challenge'), type: 'google' });
    const g = await auth.supabase.auth.exchangeCodeForSession('google-code');
    assert.equal(g.error, null);
    assert.equal(events.at(-1), 'SIGNED_IN');
    assert.ok(!u.search.includes(JSON.parse(mem.get(sessionKey())).access_token), 'no token in the authorize URL');

    // Contrast: without flowType 'pkce' (implicit flow, the JS default per the passwords guide) there is no challenge.
    const implicit = createClient(base, PUB, { auth: { storage, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const iu = new URL((await implicit.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${SITE}/auth/callback`, skipBrowserRedirect: true } })).data.url);
    assert.equal(iu.searchParams.get('code_challenge'), null);

    // Rate-limit and unknown errors map to neutral text.
    assert.equal(friendlyAuthError({ status: 429, code: 'over_request_rate_limit' }), 'Too many attempts. Wait a few minutes and try again.');
    assert.equal(friendlyAuthError({ status: 500 }), 'Something went wrong. Try again.');
    console.log('OK auth client flows (PKCE): signUp sends redirect_to + challenge, wrong password → generic message, signOut(local) clears storage, reset → PASSWORD_RECOVERY → updateUser, Google authorize URL has provider/redirect_to/S256 challenge and the code exchange verifies');
  } finally {
    server.close();
  }
}
