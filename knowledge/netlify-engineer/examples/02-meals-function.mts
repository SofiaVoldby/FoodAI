// Worked example 2: a typed Netlify Function (modern API) and how to test it without the CLI.
// Shape from https://docs.netlify.com/build/functions/api/ : default export (Request, Context) => Response,
// `config.path` with a :param, `rateLimit` (one of the 2 Free-plan rules), headers set by the function itself.
// Run: node 02-meals-function.mts   (Node 22.18+ strips the types)
import assert from 'node:assert/strict';

// In the real file: import type { Config, Context } from "@netlify/functions";
type Context = { params: Record<string, string>; deploy: { context: string }; ip: string };
type Config = { path: string; method?: string | string[]; rateLimit?: { windowLimit: number; windowSize: number; aggregateBy: string[] } };

const ROUTES: Record<string, { file: string; params: string[]; cache: string }> = {
  lookup: { file: 'lookup.php', params: ['i'], cache: 'private, max-age=86400' },
  filter: { file: 'filter.php', params: ['i', 'c', 'a'], cache: 'private, max-age=3600' },
  categories: { file: 'categories.php', params: [], cache: 'private, max-age=86400' },
};
const SECURITY = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };

// Stand-in for _lib/auth.ts requireUser (D9). The real one calls supabase auth.getUser(token) (or getClaims with
// asymmetric signing keys) using SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY. No Supabase secret key is involved.
type VerifyToken = (token: string) => Promise<{ id: string } | null>;
const noUsers: VerifyToken = async () => null; // fail closed by default

export function makeHandler(fetchImpl: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, verifyToken: VerifyToken = noUsers) {
  return async (req: Request, context: Context): Promise<Response> => {
    const reply = (status: number, body: unknown, cache = 'no-store') =>
      Response.json(body, { status, headers: { 'cache-control': cache, ...SECURITY } });
    // D9/D11: any signed-in user (user or super_admin). Missing/malformed header or bad token -> 401.
    const m = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('authorization') ?? '');
    if (!m || !(await verifyToken(m[1]))) return reply(401, { error: 'unauthorized' });
    const route = ROUTES[context.params.route];
    const q = new URL(req.url).searchParams;
    if (!route || [...q.keys()].some((k) => !route.params.includes(k)) || [...q.keys()].length > 1) return reply(400, { error: 'bad_request' });
    // Deploy Previews use the test key even if production's key is configured for all contexts by mistake.
    const key = context.deploy.context === 'production' ? env.MEALDB_API_KEY ?? '1' : '1';
    const upstream = new URL(`https://www.themealdb.com/api/json/v1/${key}/${route.file}`);
    q.forEach((v, k) => upstream.searchParams.set(k, v));
    try {
      const res = await fetchImpl(upstream, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return reply(502, { error: 'upstream_error' });
      const body = await res.json();
      const field = context.params.route === 'categories' ? 'categories' : 'meals';
      return reply(200, { [field]: Array.isArray(body?.[field]) ? body[field] : [] }, route.cache);
    } catch {
      return reply(504, { error: 'upstream_timeout' });
    }
  };
}
export default makeHandler();

export const config: Config = {
  path: '/api/meals/:route',
  method: 'GET',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

// ---- Proof: invoke like Netlify would, with a real Request and a stub Context ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const seen: string[] = [];
  const fakeFetch = (async (url: URL) => { seen.push(String(url)); return Response.json({ meals: null }); }) as unknown as typeof fetch;
  const GOOD = 'aaa.bbb.ccc';
  const verify: VerifyToken = async (tok) => (tok === GOOD ? { id: 'u1' } : null);
  const handler = makeHandler(fakeFetch, { MEALDB_API_KEY: 'prod-key-123' }, verify);
  const auth = { headers: { authorization: `Bearer ${GOOD}` } };
  const ctx = (route: string, deploy = 'production'): Context => ({ params: { route }, deploy: { context: deploy }, ip: '203.0.113.9' });

  let res = await handler(new Request('https://foodai.netlify.app/api/meals/filter?i=salmon'), ctx('filter'));
  assert.equal(res.status, 401, 'no token -> 401');
  res = await handler(new Request('https://foodai.netlify.app/api/meals/filter?i=salmon', { headers: { authorization: 'Bearer x.y.z' } }), ctx('filter'));
  assert.equal(res.status, 401, 'invalid token -> 401');
  assert.equal(seen.length, 0, 'upstream is never called without a valid token');

  res = await handler(new Request('https://foodai.netlify.app/api/meals/filter?i=salmon', auth), ctx('filter'));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { meals: [] });
  assert.equal(res.headers.get('cache-control'), 'private, max-age=3600');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff', 'function sets its own security headers');
  assert.equal(seen[0], 'https://www.themealdb.com/api/json/v1/prod-key-123/filter.php?i=salmon');

  await handler(new Request('https://deploy-preview-7--foodai.netlify.app/api/meals/filter?i=salmon', auth), ctx('filter', 'deploy-preview'));
  assert.match(seen[1], /\/v1\/1\/filter\.php/, 'previews always use the test key');

  res = await handler(new Request('https://foodai.netlify.app/api/meals/filter?i=a&debug=1', auth), ctx('filter'));
  assert.equal(res.status, 400);
  res = await handler(new Request('https://foodai.netlify.app/api/meals/admin', auth), ctx('admin'));
  assert.equal(res.status, 400);

  assert.ok(config.rateLimit!.windowSize <= 180, 'windowSize max is 180 s');
  console.log('OK handler runs with Request + stub Context; key chosen by deploy context; headers set in-function; 401 without a valid bearer token');
}
