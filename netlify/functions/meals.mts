// GET /api/meals/:route : TheMealDB proxy. requireUser (D11: any signed-in role), rate-limit rule 1 of 2 (D4).
// Owner: mealdb-api-expert. Reviewer: security-expert.
// D11 note: to allow public browsing later, remove the requireUser call below and switch Cache-Control to public.
import { requireUser } from './_lib/auth.ts';
import { ROUTES, UpstreamError, baseUrl } from './_lib/mealdb.ts';
import { errorResponse, json, methodNotAllowed, type Ctx } from './_lib/http.ts';

export function makeHandler(fetchImpl: typeof fetch = fetch) {
  return async (req: Request, context: Ctx): Promise<Response> => {
    if (req.method !== 'GET') return methodNotAllowed(['GET']);
    const auth = await requireUser(req, { verify: 'getClaims' });
    if (!auth.ok) return auth.response;

    const name = context?.params?.route ?? '';
    const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined;
    if (!route) return errorResponse(400, 'bad_request');
    const q = new URL(req.url).searchParams;
    try {
      const body = await route.run(q, baseUrl(process.env, context?.deploy?.context), process.env, fetchImpl);
      return json(200, body, { 'cache-control': route.cache, vary: 'Authorization' });
    } catch (err) {
      if (err instanceof UpstreamError) {
        if (err.status >= 500) console.error('meals_upstream_failed', name, err.code); // never the URL: it holds the key
        return errorResponse(err.status, err.code, err.retryAfter ? { 'retry-after': err.retryAfter } : {});
      }
      console.error('meals_failed', name, (err as Error)?.name);
      return errorResponse(502, 'upstream_error');
    }
  };
}

export default makeHandler();

export const config = {
  path: '/api/meals/:route',
  method: ['GET'],
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
