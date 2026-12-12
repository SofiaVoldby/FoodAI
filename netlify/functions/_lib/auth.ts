// FoodAI server-side authorization (D8, D9, D11). Owner: supabase-auth-engineer (Iris). Reviewer: security-expert.
// The ONLY module that knows how a request is authenticated. Call it first in every protected handler.
//
//  1. Authorization: Bearer <jwt> (≤ 8 KB, three base64url parts)           else 401 unauthorized
//  2. Verify the token: auth.getUser(token) (Auth server, authoritative) or
//     auth.getClaims(token) (local JWKS check with asymmetric keys; /api/meals/* only)
//     invalid / expired / anonymous / not "authenticated"                     → 401 unauthorized
//     Auth server unreachable or 5xx                                          → 503 auth_unavailable
//  3. select role from profiles where id = <verified sub>, WITH THE USER'S TOKEN (RLS: own row only)
//     PostgREST/network error → 503 · no row or unknown role → 403 forbidden
//  4. requireRole: role must equal the required role                         else 403 forbidden
// Nothing is cached between requests: a demotion in the SQL editor applies to the very next request.
// Only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are read. No Supabase secret / service_role key exists (D9).
// Never trusted: user_metadata, app_metadata, the JWT "role" claim as an app role, request bodies/headers naming a role.
// Sources: https://supabase.com/docs/reference/javascript (getUser, getClaims), docs/07 §7.7.
import { createClient } from '@supabase/supabase-js';
import { errorResponse } from './http.ts';

export type Role = 'user' | 'super_admin';
export type AuthOk = { ok: true; userId: string; role: Role };
export type AuthFail = { ok: false; response: Response };
export type AuthOpts = { verify?: 'getUser' | 'getClaims'; fetch?: typeof fetch; env?: Record<string, string | undefined> };

const MAX_TOKEN_LENGTH = 8192;
const BEARER = /^Bearer ([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*)$/;
const ROLES = new Set<Role>(['user', 'super_admin']);

/** "Bearer <jwt>" → jwt, else null. Pure; unit-tested. */
export function parseBearer(header: string | null | undefined): string | null {
  if (!header || header.length > MAX_TOKEN_LENGTH + 7) return null;
  const m = BEARER.exec(header);
  return m ? m[1] : null;
}

/** Refuse to run with a Supabase secret/service_role key in env, or a "publishable" key that isn't one. Names only in errors. */
export function assertSafeConfig(env: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries(env)) {
    if (value && /SERVICE_ROLE|SUPABASE_SECRET|SB_SECRET|JWT_SECRET/i.test(name)) {
      throw new Error(`auth config refused: env var ${name} must not exist in FoodAI (D9)`);
    }
    if (typeof value === 'string' && value.startsWith('sb_' + 'secret_')) {
      throw new Error(`auth config refused: env var ${name} holds a Supabase secret key`);
    }
  }
  if (!env.SUPABASE_URL || !/^https?:\/\/[^/]+/.test(env.SUPABASE_URL)) throw new Error('auth config refused: SUPABASE_URL missing');
  if (!String(env.SUPABASE_PUBLISHABLE_KEY ?? '').startsWith('sb_publishable_')) {
    throw new Error('auth config refused: SUPABASE_PUBLISHABLE_KEY must be an sb_publishable_ key');
  }
}

const unauthorized = () => errorResponse(401, 'unauthorized', { 'www-authenticate': 'Bearer' });
const forbidden = () => errorResponse(403, 'forbidden');
const unavailable = () => errorResponse(503, 'auth_unavailable');

function authFailure(error: { status?: number; name?: string } | null | undefined): Response {
  const status = error?.status;
  const retryable = status === 0 || error?.name === 'AuthRetryableFetchError' || (typeof status === 'number' && status >= 500);
  return retryable ? unavailable() : unauthorized();
}

export async function requireUser(req: Request, opts: AuthOpts = {}): Promise<AuthOk | AuthFail> {
  const env = opts.env ?? process.env;
  try {
    assertSafeConfig(env);
  } catch (err) {
    console.error('auth_config_refused', (err as Error).message); // names a variable, never a value
    return { ok: false, response: unavailable() };
  }
  const token = parseBearer(req.headers.get('authorization'));
  if (!token) return { ok: false, response: unauthorized() };

  // A new client per request; it carries only this caller's token.
  const supabase = createClient(env.SUPABASE_URL as string, env.SUPABASE_PUBLISHABLE_KEY as string, {
    global: { headers: { Authorization: `Bearer ${token}` }, ...(opts.fetch ? { fetch: opts.fetch } : {}) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  let userId: string;
  try {
    if (opts.verify === 'getClaims') {
      const { data, error } = await supabase.auth.getClaims(token);
      const claims = data?.claims as Record<string, unknown> | undefined;
      if (error || !claims?.sub) return { ok: false, response: authFailure(error) };
      if (claims.is_anonymous === true || claims.role !== 'authenticated') return { ok: false, response: unauthorized() };
      userId = String(claims.sub);
    } else {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user?.id) return { ok: false, response: authFailure(error) };
      if (data.user.is_anonymous === true || (data.user.role && data.user.role !== 'authenticated')) return { ok: false, response: unauthorized() };
      userId = data.user.id;
    }
  } catch (err) {
    console.error('auth_verify_failed', (err as Error)?.name);
    return { ok: false, response: unavailable() };
  }

  // The role, re-read on EVERY request, through RLS as this user.
  try {
    const { data: row, error } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
    if (error) {
      console.error('auth_profile_read_failed', userId);
      return { ok: false, response: unavailable() };
    }
    const role = (row as { role?: string } | null)?.role;
    if (!role || !ROLES.has(role as Role)) return { ok: false, response: forbidden() };
    return { ok: true, userId, role: role as Role };
  } catch {
    console.error('auth_profile_read_failed', userId);
    return { ok: false, response: unavailable() };
  }
}

export async function requireRole(req: Request, role: Role, opts: AuthOpts = {}): Promise<AuthOk | AuthFail> {
  const r = await requireUser(req, opts);
  if (!r.ok) return r;
  if (r.role !== role) return { ok: false, response: forbidden() };
  return r;
}
