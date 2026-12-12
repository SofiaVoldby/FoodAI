// GET /api/config: public. Returns the two NON-secret Supabase values the browser needs (D9).
// Values come from Netlify env, never from a file in public/, so an agent edit can't repoint the app.
// Owner: supabase-auth-engineer. Reviewer: security-expert.
import { errorResponse, json, methodNotAllowed } from './_lib/http.ts';
import { assertSafeConfig } from './_lib/auth.ts';

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(['GET']);
  try {
    assertSafeConfig(process.env);
  } catch (err) {
    console.error('config_refused', (err as Error).message);
    return errorResponse(503, 'config_missing');
  }
  const supabaseUrl = new URL(process.env.SUPABASE_URL as string).origin;
  return json(200, { supabaseUrl, supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY }, {
    'cache-control': 'public, max-age=300',
  });
};

export const config = { path: '/api/config', method: ['GET', 'HEAD'] };
