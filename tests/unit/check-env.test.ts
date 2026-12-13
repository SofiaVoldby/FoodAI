import { describe, it, expect } from 'vitest';
// @ts-ignore plain .mjs build script
import { checkSupabaseEnv } from '../../scripts/check-env.mjs';

const ok = { SUPABASE_URL: 'https://abcdefgh.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_TESTONLY123' };
const fakeSecret = 'sb_' + 'secret_TESTONLY';

describe('scripts/check-env.mjs', () => {
  it('accepts a valid URL and publishable key', () => expect(checkSupabaseEnv(ok)).toEqual([]));
  it('reports a missing SUPABASE_URL', () => expect(checkSupabaseEnv({ SUPABASE_PUBLISHABLE_KEY: ok.SUPABASE_PUBLISHABLE_KEY }).join()).toMatch(/SUPABASE_URL is not set/));
  it('reports quotes and spaces', () => {
    expect(checkSupabaseEnv({ ...ok, SUPABASE_URL: '"https://abcdefgh.supabase.co"' }).join()).toMatch(/quotes/);
    expect(checkSupabaseEnv({ ...ok, SUPABASE_PUBLISHABLE_KEY: ' sb_publishable_x ' }).join()).toMatch(/spaces/);
  });
  it('reports http and non-URLs', () => {
    expect(checkSupabaseEnv({ ...ok, SUPABASE_URL: 'http://abcdefgh.supabase.co' }).join()).toMatch(/https/);
    expect(checkSupabaseEnv({ ...ok, SUPABASE_URL: 'abcdefgh.supabase.co' }).join()).toMatch(/https/);
  });
  it('is never weaker than assertSafeConfig: rejects URLs new URL() accepts but the runtime refuses', () => {
    for (const u of ['https:abcdefgh.supabase.co', 'https:/abcdefgh.supabase.co', 'HTTPS://abcdefgh.supabase.co', 'https:\\\\abcdefgh.supabase.co']) {
      expect(checkSupabaseEnv({ ...ok, SUPABASE_URL: u }).length, u).toBeGreaterThan(0);
    }
  });
  it('reports a legacy anon JWT in place of the publishable key', () =>
    expect(checkSupabaseEnv({ ...ok, SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOi.x.y' }).join()).toMatch(/sb_publishable_/));
  it('reports forbidden secret variables by name only, never the value', () => {
    const name = 'SUPABASE_' + 'SERVICE_ROLE_KEY';
    const out = checkSupabaseEnv({ ...ok, [name]: fakeSecret }).join('\n');
    expect(out).toMatch(name);
    expect(out).not.toContain(fakeSecret);
  });
  it('never echoes the URL or key value', () => {
    const out = checkSupabaseEnv({ SUPABASE_URL: '"https://zzz.supabase.co"', SUPABASE_PUBLISHABLE_KEY: 'eyJsecretish' }).join('\n');
    expect(out).not.toContain('zzz.supabase.co');
    expect(out).not.toContain('eyJsecretish');
  });
});
