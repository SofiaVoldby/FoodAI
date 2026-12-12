// F: /api/meals/* (owner mealdb-api-expert; reviewer security-expert). Real function handler + mock Supabase +
// local TheMealDB built from recorded fixtures.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import handler, { makeHandler } from '../../netlify/functions/meals.mts';
import { startMockSupabase } from '../helpers/mock-supabase.mjs';
import { startMockMealDB } from '../helpers/mock-mealdb.mjs';
import { setEnv, ctx, FAKE_SECRETS } from '../helpers/env.mjs';
import { baseUrl } from '../../netlify/functions/_lib/mealdb.ts';

let sb: any, db: any, token: string;
beforeAll(async () => {
  sb = await startMockSupabase();
  db = await startMockMealDB();
  token = sb.mint(sb.addUser({ email: 'cook@example.test' }));
});
afterAll(async () => { await sb.close(); await db.close(); });
beforeEach(() => {
  db.setMode('ok');
  setEnv({ SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: sb.publishableKey, MEALDB_BASE_URL: db.url, MEALDB_API_KEY: FAKE_SECRETS.MEALDB_API_KEY });
});
const get = (route: string, qs = '', auth: string | null = token) =>
  handler(new Request(`https://sof-foodai.netlify.app/api/meals/${route}${qs}`, { headers: auth ? { authorization: `Bearer ${auth}` } : {} }), ctx({ route }, 'dev'));

describe('meals proxy', () => {
  it('401 without a token, and TheMealDB is never called', async () => {
    const before = db.calls.length;
    expect((await get('filter', '?i=salmon', null)).status).toBe(401);
    expect(db.calls.length).toBe(before);
  });
  it('filter returns summaries with private caching', async () => {
    const r = await get('filter', '?i=salmon');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await r.json();
    expect(body.meals).toHaveLength(8);
    expect(Object.keys(body.meals[0]).sort()).toEqual(['idMeal', 'strMeal', 'strMealThumb']);
  });
  it('unknown ingredient → {meals: []}', async () => {
    expect(await (await get('filter', '?i=zzzzqq')).json()).toEqual({ meals: [] });
  });
  it('lookup returns a cleaned full record', async () => {
    const m = (await (await get('lookup', '?i=52772')).json()).meals[0];
    expect(m.strMeal).toBe('Teriyaki Chicken Casserole');
    expect(m.strIngredient1).toBe('soy sauce');
    expect(m.strMealThumb).toMatch(/^https:\/\/www\.themealdb\.com\/images\//);
  });
  it('allow-list: bad routes and params → 400', async () => {
    for (const [route, qs] of [['admin', ''], ['lookup', '?i=1;drop'], ['lookup', '?i=1&s=x'], ['search', '?f=ab'], ['list', '?type=x'], ['filter', '?i=a,b'], ['filter', '?i=salmon&debug=1'], ['match', ''], ['match', '?i=<script>'], ['match', '?i=a&staples=2'], ['__proto__', ''], ['constructor', '']]) {
      expect((await get(route, qs)).status, `${route}${qs}`).toBe(400);
    }
  });
  it('match: filter per ingredient, lookup top 12, score + reasons + have/missing', async () => {
    const before = db.calls.length;
    const r = await get('match', '?i=chicken,garlic,soy%20sauce');
    expect(r.status).toBe(200);
    const body = await r.json();
    const calls = db.calls.slice(before);
    expect(calls.filter((c: string) => c.includes('filter.php'))).toHaveLength(3);
    expect(calls.filter((c: string) => c.includes('lookup.php'))).toHaveLength(12);
    expect(calls.some((c: string) => c.includes('filter.php?i=soy_sauce'))).toBe(true);
    expect(body.results.length).toBe(12);
    const top = body.results[0];
    expect(top.score).toBeGreaterThanOrEqual(body.results.at(-1).score);
    expect(top.reasons[0]).toMatch(/^You have \d+ of \d+ ingredients\.$/);
    expect(Array.isArray(top.have) && Array.isArray(top.missing)).toBe(true);
    expect(body.meta).toMatchObject({ searched: ['chicken', 'garlic', 'soy sauce'], tier: 'free', partial: false });
    expect(r.headers.get('cache-control')).toBe('private, max-age=600');
  });
  it('match caps the filter calls at 5 ingredients', async () => {
    const before = db.calls.length;
    await get('match', '?i=chicken,garlic,rice,salmon,soy%20sauce,onion,carrot');
    expect(db.calls.slice(before).filter((c: string) => c.includes('filter.php'))).toHaveLength(5);
  });
  it('upstream failures map to typed errors, never leak the key or URL', async () => {
    for (const [mode, status, code] of [['500', 502, 'upstream_error'], ['429', 503, 'upstream_rate_limited'], ['html', 502, 'upstream_error']]) {
      db.setMode(mode);
      const r = await get('lookup', '?i=52772');
      expect(r.status).toBe(status);
      const text = await r.text();
      expect(JSON.parse(text)).toEqual({ error: code });
      expect(text).not.toContain(FAKE_SECRETS.MEALDB_API_KEY);
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
    db.setMode('429');
    expect((await get('lookup', '?i=52772')).headers.get('retry-after')).toBe('30');
  });
  it('timeout → 504 upstream_timeout', async () => {
    const h = makeHandler(async () => { throw new DOMException('t', 'TimeoutError'); });
    const r = await h(new Request('https://x/api/meals/lookup?i=1', { headers: { authorization: `Bearer ${token}` } }), ctx({ route: 'lookup' }, 'dev'));
    expect(r.status).toBe(504);
  });
  it('base URL: key only in production/dev; MEALDB_BASE_URL only in dev', () => {
    const env = { MEALDB_API_KEY: 'k', MEALDB_BASE_URL: 'http://127.0.0.1:1' };
    expect(baseUrl(env, 'production')).toBe('https://www.themealdb.com/api/json/v1/k/');
    expect(baseUrl(env, 'deploy-preview')).toBe('https://www.themealdb.com/api/json/v1/1/');
    expect(baseUrl(env, 'dev')).toBe('http://127.0.0.1:1/api/json/v1/k/');
    expect(baseUrl({ MEALDB_TIER: 'premium', MEALDB_API_KEY: 'k' }, 'production')).toContain('/v2/k/');
  });
});
