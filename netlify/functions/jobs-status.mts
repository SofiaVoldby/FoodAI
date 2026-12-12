// GET /api/jobs/:id : poll a job. super_admin only. Owner: agent-console-engineer. Reviewer: security-expert.
import { requireRole } from './_lib/auth.ts';
import { consoleHidden, errorResponse, json, methodNotAllowed, UUID_RE, type Ctx } from './_lib/http.ts';
import { store, STORES } from './_lib/blobs.ts';
import type { Job } from './_lib/jobs.ts';

const STUCK_MS = 16 * 60_000;

export default async (req: Request, context: Ctx): Promise<Response> => {
  const hidden = consoleHidden(context);
  if (hidden) return hidden;
  if (req.method !== 'GET') return methodNotAllowed(['GET']);
  const auth = await requireRole(req, 'super_admin');
  if (!auth.ok) return auth.response;
  const id = context?.params?.id ?? '';
  if (!UUID_RE.test(id)) return errorResponse(400, 'bad_request');
  const job = (await store(STORES.jobs).get(`job/${id}`, { type: 'json' })) as Job | null;
  if (!job) return errorResponse(404, 'not_found');
  let { status, error } = job;
  if ((status === 'queued' || status === 'running') && Date.now() - Date.parse(job.createdAt) > STUCK_MS) { status = 'failed'; error = 'timeout'; }
  return json(200, {
    id: job.id, agent: job.agent, status, progress: job.progress.slice(-50), proposalId: job.proposalId ?? null,
    error: error ?? null, createdAt: job.createdAt, updatedAt: job.updatedAt,
  });
};

export const config = { path: '/api/jobs/:id', method: ['GET', 'POST'] };
