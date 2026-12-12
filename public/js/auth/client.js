// FoodAI browser auth (owner: supabase-auth-engineer / Iris; reviewer: security-expert). Deny-listed for agents.
// - URL + publishable key come from GET /api/config (env), never from a file in public/.
// - supabase-js v2, vendored and pinned (public/vendor/), flowType 'pkce', session in localStorage.
// - authFetch adds the bearer token, refreshes once on 401, then sends the user to sign in.
// - The role shown in the UI is read from public.profiles under RLS. It is UX ONLY: the functions are the gate (D9, R11).
import { createClient } from '/vendor/supabase-js/supabase.mjs';

let clientPromise = null;

export async function getConfig() {
  const res = await fetch('/api/config', { headers: { accept: 'application/json' } });
  if (!res.ok) throw Object.assign(new Error('config_unavailable'), { code: res.status === 503 ? 'config_missing' : 'config_unavailable' });
  const cfg = await res.json();
  if (!cfg?.supabaseUrl || !cfg?.supabasePublishableKey) throw Object.assign(new Error('config_missing'), { code: 'config_missing' });
  return cfg;
}

export function getSupabase() {
  clientPromise ??= getConfig().then((cfg) => createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  })).catch((err) => { clientPromise = null; throw err; });
  return clientPromise;
}

export async function getSession() {
  const sb = await getSupabase();
  const { data } = await sb.auth.getSession(); // fine for SENDING the token; the server verifies it
  return data.session ?? null;
}

export function signInUrl(next = location.pathname + location.search) {
  return `/auth/?next=${encodeURIComponent(next)}`;
}

export class AuthRequiredError extends Error { constructor() { super('auth_required'); this.code = 'auth_required'; } }

/** fetch with Authorization: Bearer <access_token>. 401 → refresh once → retry → else sign-in. 403 is returned as is. */
export async function authFetch(url, opts = {}, { redirect = true } = {}) {
  const sb = await getSupabase();
  let session = (await sb.auth.getSession()).data.session;
  if (!session) {
    if (redirect) location.assign(signInUrl());
    throw new AuthRequiredError();
  }
  const go = (s) => fetch(url, { ...opts, headers: { ...(opts.headers ?? {}), authorization: `Bearer ${s.access_token}` } });
  let res = await go(session);
  if (res.status === 401) {
    const { data, error } = await sb.auth.refreshSession();
    if (!error && data.session) res = await go(data.session);
    if (res.status === 401) {
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      if (redirect) location.assign(signInUrl());
      throw new AuthRequiredError();
    }
  }
  return res;
}

/** The caller's app role from public.profiles (RLS: own row only). UX only; never an authorization decision. */
export async function getRole() {
  const sb = await getSupabase();
  const session = (await sb.auth.getSession()).data.session;
  if (!session) return null;
  const { data, error } = await sb.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
  if (error) return null;
  return data?.role ?? null;
}

/** Sign out of THIS device only (docs/07: 'global' is for incident response), then clear private offline data. */
export async function signOut() {
  const sb = await getSupabase();
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('foodai.saved') || k.startsWith('foodai.console')) localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('foodai.')) sessionStorage.removeItem(k);
  } catch { /* storage unavailable */ }
  navigator.serviceWorker?.controller?.postMessage('CLEAR_USER_DATA');
}

/** Neutral messages: never reveal whether an account exists (supabase-js docs; docs/07 T11). */
export function friendlyAuthError(error) {
  if (!error) return null;
  const code = error.code ?? '';
  if (error.status === 429 || /rate_limit/.test(code)) return 'Too many attempts. Wait a few minutes and try again.';
  if (code === 'weak_password' || error.status === 422) return 'Choose a longer password: at least 8 characters.';
  if (code === 'email_not_confirmed') return 'Confirm your email first. Check your inbox for the link.';
  if (code === 'invalid_credentials' || error.status === 400) return 'Email or password is incorrect.';
  return 'Something went wrong. Try again.';
}
