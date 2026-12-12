// GET /api/agents : list every agent from .claude/agents (no system prompts). super_admin only (D9).
// Order: 404 outside production → 405 → requireRole. Owner: agent-console-engineer. Reviewer: security-expert.
import { requireRole } from './_lib/auth.ts';
import { consoleHidden, json, methodNotAllowed, type Ctx } from './_lib/http.ts';
import { listAgents } from './_lib/agents.ts';

export default async (req: Request, context: Ctx): Promise<Response> => {
  const hidden = consoleHidden(context);
  if (hidden) return hidden;
  if (req.method !== 'GET') return methodNotAllowed(['GET']);
  const auth = await requireRole(req, 'super_admin');
  if (!auth.ok) return auth.response;
  return json(200, { agents: listAgents() }, { 'cache-control': 'private, no-store' });
};

export const config = { path: '/api/agents', method: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'] };
