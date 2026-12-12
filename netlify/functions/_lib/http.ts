// Shared response helpers and guards for every FoodAI function (owners: netlify-engineer + security-expert).
// Netlify custom headers don't apply to function responses, so each function sets its own
// (https://docs.netlify.com/manage/routing/headers/).

export type Ctx = {
  params?: Record<string, string>;
  deploy?: { context?: string };
  ip?: string;
  waitUntil?: (p: Promise<unknown>) => void;
};

export const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
};

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...headers },
  });
}

export const errorResponse = (status: number, code: string, headers: Record<string, string> = {}) => json(status, { error: code }, headers);

export function methodNotAllowed(allowed: string[]): Response {
  return errorResponse(405, 'method_not_allowed', { allow: allowed.join(', ') });
}

/**
 * R8: console functions answer 404 outside the production deploy context, before any other check.
 * Local exception for `netlify dev` only: context "dev" AND CONSOLE_ALLOW_DEV=1. Deploy Previews and branch
 * deploys are always 404, whatever the env says.
 */
export function consoleHidden(context: Ctx, env: Record<string, string | undefined> = process.env): Response | null {
  const c = context?.deploy?.context;
  if (c === 'production') return null;
  if (c === 'dev' && env.CONSOLE_ALLOW_DEV === '1') return null;
  return errorResponse(404, 'not_found');
}

/**
 * R9: Origin / Sec-Fetch-Site / X-Requested-With guard for state-changing console requests
 * (knowledge/security-expert/examples/02-csrf-origin-guard.mjs). Returns a 403 Response or null.
 */
export function originGuard(req: Request, env: Record<string, string | undefined> = process.env): Response | null {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return null;
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return errorResponse(403, 'forbidden');
  const origin = req.headers.get('origin');
  const allowed = new Set<string>([new URL(req.url).origin]);
  for (const u of [env.URL, env.DEPLOY_PRIME_URL]) {
    try { if (u) allowed.add(new URL(u).origin); } catch { /* ignore malformed env */ }
  }
  if (!origin || !allowed.has(origin)) return errorResponse(403, 'forbidden');
  if (req.headers.get('x-requested-with') !== 'fetch') return errorResponse(403, 'forbidden');
  return null;
}

/** Reads a JSON body with a hard size cap. Returns undefined on anything that isn't a JSON object. */
export async function readJson(req: Request, maxBytes = 64_000): Promise<Record<string, unknown> | undefined> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > maxBytes) return undefined;
  let text: string;
  try { text = await req.text(); } catch { return undefined; }
  if (text.length > maxBytes) return undefined;
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
