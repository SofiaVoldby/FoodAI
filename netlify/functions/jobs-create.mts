// POST /api/jobs {agent, prompt, revisesProposalId?, feedback?} : start a change-proposal job (background).
// super_admin + Origin guard + caps. Only {jobId} is sent to the background function (256 KB limit).
// Owner: agent-console-engineer. Reviewer: security-expert.
import { randomUUID } from 'node:crypto';
import { requireRole } from './_lib/auth.ts';
import { consoleHidden, errorResponse, json, methodNotAllowed, originGuard, readJson, UUID_RE, type Ctx } from './_lib/http.ts';
import { getAgent } from './_lib/agents.ts';
import { store, STORES } from './_lib/blobs.ts';
import { takeBudget } from './_lib/usage.ts';
import { jobInvokeSecret, type Job } from './_lib/jobs.ts';

export function makeHandler(fetchImpl: typeof fetch = fetch) {
  return async (req: Request, context: Ctx): Promise<Response> => {
    const hidden = consoleHidden(context);
    if (hidden) return hidden;
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    const csrf = originGuard(req);
    if (csrf) return csrf;
    const auth = await requireRole(req, 'super_admin');
    if (!auth.ok) return auth.response;

    const body = await readJson(req);
    const agent = getAgent(typeof body?.agent === 'string' ? body.agent : undefined);
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const revises = body?.revisesProposalId ?? null;
    if (!agent || prompt.length < 1 || prompt.length > 8000 || (revises !== null && (typeof revises !== 'string' || !UUID_RE.test(revises)))) {
      return errorResponse(400, 'bad_request');
    }
    const invokeSecret = jobInvokeSecret(); // null if missing or shorter than 32 characters (N4: fail closed)
    if (!invokeSecret || !process.env.ANTHROPIC_API_KEY || !process.env.GITHUB_TOKEN) return errorResponse(503, 'jobs_unavailable');
    const budget = await takeBudget('jobs', auth.userId);
    if (!budget.ok) return errorResponse(429, budget.reason);

    const now = new Date().toISOString();
    const job: Job = {
      id: randomUUID(), agent: agent.name, prompt, userId: auth.userId, status: 'queued',
      progress: [{ t: now, msg: 'Queued' }], createdAt: now, updatedAt: now, attempt: 0, revisesProposalId: revises as string | null,
    };
    const jobs = store(STORES.jobs);
    await jobs.setJSON(`job/${job.id}`, job, { onlyIfNew: true });

    try {
      const res = await fetchImpl(new URL('/.netlify/functions/jobs-run-background', req.url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-job-secret': invokeSecret },
        body: JSON.stringify({ jobId: job.id }),
      });
      if (res.status !== 202 && !res.ok) throw new Error(`invoke ${res.status}`);
    } catch (err) {
      console.error('jobs_invoke_failed', job.id, (err as Error).message);
      await jobs.setJSON(`job/${job.id}`, { ...job, status: 'failed', error: 'start_failed', updatedAt: new Date().toISOString() });
      return errorResponse(502, 'start_failed');
    }
    return json(202, { jobId: job.id });
  };
}

export default makeHandler();
export const config = { path: '/api/jobs', method: ['POST', 'GET'] };
