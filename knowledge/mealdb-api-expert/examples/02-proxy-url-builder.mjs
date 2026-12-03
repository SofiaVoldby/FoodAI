// Worked example 2: the core of the /api/meals/* proxy.
// - Only allow-listed endpoints and params reach TheMealDB (no open proxy).
// - The key comes from the environment and never appears in responses or logs.
// - Upstream failures map to the FoodAI error contract (docs/01 §1.7).
// Sources: https://www.themealdb.com/api.php, MDN AbortSignal.timeout().
// Run: node 02-proxy-url-builder.mjs   (uses a stubbed fetch; no network)
import assert from 'node:assert/strict';

const ROUTES = {
  search: { file: 'search.php', params: ['s', 'f'], cache: 'public, max-age=3600' },
  lookup: { file: 'lookup.php', params: ['i'], cache: 'public, max-age=86400' },
  random: { file: 'random.php', params: [], cache: 'no-store' },
  categories: { file: 'categories.php', params: [], cache: 'public, max-age=86400' },
  list: { file: 'list.php', params: ['c', 'a', 'i'], cache: 'public, max-age=86400' },
  filter: { file: 'filter.php', params: ['i', 'c', 'a'], cache: 'public, max-age=3600' },
};

export function buildUpstreamUrl(route, query, { key, tier }) {
  const r = ROUTES[route];
  if (!r) return null;
  const entries = [...query.entries()];
  if (entries.length > 1) return null;                       // exactly one filter at a time
  for (const [k, v] of entries) {
    if (!r.params.includes(k) || v.length === 0 || v.length > 100) return null;
    if (route === 'lookup' && !/^\d{1,8}$/.test(v)) return null;
    if (route === 'list' && v !== 'list') return null;
    if (route === 'search' && k === 'f' && !/^[a-z]$/i.test(v)) return null;
    if (route === 'filter' && k === 'i' && v.includes(',') && tier !== 'premium') return null;
  }
  if (r.params.length > 0 && entries.length === 0 && route !== 'random') return null;
  const version = tier === 'premium' ? 'v2' : 'v1';
  const url = new URL(`https://www.themealdb.com/api/json/${version}/${encodeURIComponent(key)}/${r.file}`);
  for (const [k, v] of entries) url.searchParams.set(k, v);
  return { url, cache: r.cache };
}

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export async function proxy(route, query, { env, fetchImpl = fetch }) {
  const built = buildUpstreamUrl(route, query, { key: env.MEALDB_API_KEY ?? '1', tier: env.MEALDB_TIER });
  if (!built) return json(400, { error: 'bad_request' }, { 'cache-control': 'no-store' });
  let upstream;
  try {
    upstream = await fetchImpl(built.url, { signal: AbortSignal.timeout(8000) });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return json(timeout ? 504 : 502, { error: timeout ? 'upstream_timeout' : 'upstream_error' }, { 'cache-control': 'no-store' });
  }
  if (upstream.status === 429) {
    const h = { 'cache-control': 'no-store' };
    const ra = upstream.headers.get('retry-after');
    if (ra) h['retry-after'] = ra;
    return json(503, { error: 'upstream_rate_limited' }, h);
  }
  if (!upstream.ok) return json(502, { error: 'upstream_error' }, { 'cache-control': 'no-store' });
  let body;
  try { body = await upstream.json(); } catch { return json(502, { error: 'upstream_error' }, { 'cache-control': 'no-store' }); }
  const key = route === 'categories' ? 'categories' : 'meals';
  const items = Array.isArray(body?.[key]) ? body[key] : [];  // null / legacy string / object => []
  return json(200, { [key]: items }, { 'cache-control': built.cache });
}

// ---- Proof with a stubbed fetch ----
const env = { MEALDB_API_KEY: 'test-secret-key', MEALDB_TIER: 'free' };
const seen = [];
const stub = (status, body, headers) => async (url) => { seen.push(String(url)); return new Response(body, { status, headers }); };

let res = await proxy('filter', new URLSearchParams('i=chicken_breast'), { env, fetchImpl: stub(200, '{"meals":null}') });
assert.equal(res.status, 200);
assert.deepEqual(await res.json(), { meals: [] });
assert.equal(seen.at(-1), 'https://www.themealdb.com/api/json/v1/test-secret-key/filter.php?i=chicken_breast');

res = await proxy('filter', new URLSearchParams('i=chicken,garlic'), { env, fetchImpl: stub(200, '{}') });
assert.equal(res.status, 400, 'multi-ingredient is premium-only');

res = await proxy('filter', new URLSearchParams('i=chicken,garlic'), { env: { ...env, MEALDB_TIER: 'premium' }, fetchImpl: stub(200, '{"meals":[]}') });
assert.equal(res.status, 200);
assert.match(seen.at(-1), /\/v2\/test-secret-key\/filter\.php\?i=chicken%2Cgarlic$/);

for (const [route, q] of [['lookup', 'i=1;drop'], ['admin', ''], ['lookup', 'i=1&s=x'], ['search', 'f=ab'], ['list', 'c=Beef']]) {
  res = await proxy(route, new URLSearchParams(q), { env, fetchImpl: stub(200, '{}') });
  assert.equal(res.status, 400, `${route}?${q} must be rejected`);
}

res = await proxy('lookup', new URLSearchParams('i=52772'), { env, fetchImpl: stub(429, 'slow down', { 'retry-after': '30' }) });
assert.equal(res.status, 503);
assert.equal(res.headers.get('retry-after'), '30');
const errText = await res.text();
assert.ok(!errText.includes('test-secret-key'), 'key never leaks into a response');

res = await proxy('lookup', new URLSearchParams('i=52772'), { env, fetchImpl: async () => { throw new DOMException('t', 'TimeoutError'); } });
assert.equal(res.status, 504);
res = await proxy('search', new URLSearchParams('s=x'), { env, fetchImpl: stub(200, '<html>oops') });
assert.equal(res.status, 502);
res = await proxy('random', new URLSearchParams(''), { env, fetchImpl: stub(200, '{"meals":[{"idMeal":"1"}]}') });
assert.equal(res.headers.get('cache-control'), 'no-store');

console.log('OK allow-list, tier switch, error mapping and key hygiene verified');
