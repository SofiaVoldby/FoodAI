// R-tests: _lib/auth.ts (owner supabase-auth-engineer; reviewer security-expert). Real supabase-js against a local
// mock Auth + PostgREST with ES256 tokens. No real project, no secret key.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { requireUser, requireRole, parseBearer, assertSafeConfig } from '../../netlify/functions/_lib/auth.ts';
import { startMockSupabase } from '../helpers/mock-supabase.mjs';
import { setEnv } from '../helpers/env.mjs';

let sb: Awaited<ReturnType<typeof startMockSupabase>>;
let admin: any, user: any;
beforeAll(async () => {
  sb = await startMockSupabase();
  admin = sb.addUser({ email: 'admin@example.test', role: 'super_admin' });
  user = sb.addUser({ email: 'user@example.test', role: 'user', metadata: { role: 'super_admin' } }); // forged metadata
});
afterAll(() => sb.close());
beforeEach(() => { setEnv({ SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: sb.publishableKey }); sb.setRole('admin@example.test', 'super_admin'); sb.setAuthDown(false); });
const req = (auth?: string) => new Request('https://sof-foodai.netlify.app/api/agents', { headers: auth ? { authorization: auth } : {} });
const status = async (p: Promise<any>) => { const r = await p; return r.ok ? 200 : r.response.status; };

describe('parseBearer', () => {
  it('accepts exactly one JWT-shaped bearer token', () => {
    expect(parseBearer('Bearer a.b.c')).toBe('a.b.c');
    for (const h of [null, '', 'Basic a.b.c', 'Bearer abc', 'Bearer a.b.c d', 'bearer a.b.c', 'Bearer ' + 'a'.repeat(9000) + '.b.c']) expect(parseBearer(h)).toBe(null);
  });
});

describe('R1–R21 authorization matrix', () => {
  it('R1 no token → 401 with WWW-Authenticate, generic body', async () => {
    const r: any = await requireUser(req());
    expect(r.response.status).toBe(401);
    expect(r.response.headers.get('www-authenticate')).toBe('Bearer');
    expect(await r.response.json()).toEqual({ error: 'unauthorized' });
  });
  it('R2–R5 malformed, garbage, tampered, expired, forged → 401', async () => {
    expect(await status(requireUser(req('Bearer not-a-jwt')))).toBe(401);
    expect(await status(requireUser(req('Bearer aaa.bbb.ccc')))).toBe(401);
    const t = sb.mint(admin);
    expect(await status(requireUser(req(`Bearer ${t.slice(0, -4)}AAAA`)))).toBe(401);
    expect(await status(requireUser(req(`Bearer ${sb.mint(admin, { exp: 1000 })}`)))).toBe(401);
    const forged = sb.mint(user).split('.');
    forged[1] = Buffer.from(JSON.stringify({ sub: admin.id, role: 'authenticated', exp: 9e9 })).toString('base64url');
    expect(await status(requireRole(req(`Bearer ${forged.join('.')}`), 'super_admin'))).toBe(401);
    expect(await status(requireRole(req(`Bearer ${forged.join('.')}`), 'super_admin', { verify: 'getClaims' }))).toBe(401);
  });
  it('R6 user → any-user route 200, admin route 403 (user_metadata.role ignored)', async () => {
    const t = sb.mint(user);
    expect(await requireUser(req(`Bearer ${t}`))).toEqual({ ok: true, userId: user.id, role: 'user' });
    const r: any = await requireRole(req(`Bearer ${t}`), 'super_admin');
    expect(r.response.status).toBe(403);
    expect(await r.response.json()).toEqual({ error: 'forbidden' });
  });
  it('R7 super_admin → allowed (getUser and getClaims)', async () => {
    const t = sb.mint(admin);
    expect(await requireRole(req(`Bearer ${t}`), 'super_admin')).toEqual({ ok: true, userId: admin.id, role: 'super_admin' });
    expect((await requireRole(req(`Bearer ${t}`), 'super_admin', { verify: 'getClaims' })).ok).toBe(true);
  });
  it('R8 role claims in the JWT are ignored (role comes only from profiles)', async () => {
    const t = sb.mint(user, { extra: { app_role: 'super_admin', user_role: 'super_admin' } });
    expect(await status(requireRole(req(`Bearer ${t}`), 'super_admin'))).toBe(403);
  });
  it('R9 role re-read on every request: demotion applies to the very next call', async () => {
    const t = sb.mint(admin);
    const before = sb.requests.filter((r) => r.path === '/rest/v1/profiles').length;
    expect(await status(requireRole(req(`Bearer ${t}`), 'super_admin'))).toBe(200);
    sb.setRole('admin@example.test', 'user');
    expect(await status(requireRole(req(`Bearer ${t}`), 'super_admin'))).toBe(403);
    expect(sb.requests.filter((r) => r.path === '/rest/v1/profiles').length).toBe(before + 2);
  });
  it('R10 the profiles read uses the caller\'s token and the publishable key', async () => {
    const t = sb.mint(admin);
    await requireRole(req(`Bearer ${t}`), 'super_admin');
    const last = sb.requests.filter((r) => r.path === '/rest/v1/profiles').at(-1)!;
    expect(last.headers.authorization).toBe(`Bearer ${t}`);
    expect(last.headers.apikey).toBe(sb.publishableKey);
    expect(last.search).toContain(`id=eq.${admin.id}`);
  });
  it('R11 no profile row → 403', async () => {
    const u = sb.addUser({ email: 'norow@example.test', hasProfile: false });
    expect(await status(requireUser(req(`Bearer ${sb.mint(u)}`)))).toBe(403);
  });
  it('R12 anonymous users are rejected', async () => {
    const anon = sb.addUser({ email: 'anon@example.test', anonymous: true });
    expect(await status(requireUser(req(`Bearer ${sb.mint(anon)}`)))).toBe(401);
    expect(await status(requireUser(req(`Bearer ${sb.mint(anon)}`), { verify: 'getClaims' }))).toBe(401);
  });
  it('R13 getClaims verifies locally (no /auth/v1/user call)', async () => {
    const t = sb.mint(user);
    const before = sb.requests.filter((r) => r.path === '/auth/v1/user').length;
    expect(await status(requireUser(req(`Bearer ${t}`), { verify: 'getClaims' }))).toBe(200);
    expect(sb.requests.filter((r) => r.path === '/auth/v1/user').length).toBe(before);
  });
  it('R14 Auth outage → 503 auth_unavailable (fail closed, never 200)', async () => {
    sb.setAuthDown(true);
    const r: any = await requireRole(req(`Bearer ${sb.mint(admin)}`), 'super_admin');
    expect(r.response.status).toBe(503);
    expect(await r.response.json()).toEqual({ error: 'auth_unavailable' });
  });
  it('R15 missing config → 503; secret keys in env → refused (K4)', async () => {
    setEnv({ SUPABASE_URL: sb.url });
    expect(await status(requireUser(req(`Bearer ${sb.mint(admin)}`)))).toBe(503);
    const name = ['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_');
    setEnv({ SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: sb.publishableKey, [name]: 'x' });
    expect(await status(requireUser(req(`Bearer ${sb.mint(admin)}`)))).toBe(503);
    expect(() => assertSafeConfig({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: ['sb', 'secret', 'abc'].join('_') })).toThrow(/SUPABASE_PUBLISHABLE_KEY holds a Supabase secret key/);
    expect(() => assertSafeConfig({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', OTHER: ['sb', 'secret', 'TOPSECRETVALUE'].join('_') })).toThrow(/OTHER/);
  });
  it('R16 responses never echo the token', async () => {
    const t = sb.mint(admin);
    const r: any = await requireRole(req(`Bearer ${t.slice(0, -3)}xyz`), 'super_admin');
    expect(await r.response.text()).not.toContain(t.slice(0, 30));
  });
});
