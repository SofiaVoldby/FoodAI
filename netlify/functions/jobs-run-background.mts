// Background function (≤ 15 min): runs one change-proposal job. Invoked only by jobs-create with x-job-secret
// (JOB_INVOKE_SECRET, timing-safe). No user token reaches it; the job record holds the creator's userId.
// Idempotent: Netlify retries failed background runs after 1 and 2 minutes, so it exits unless the job is
// queued/running and caps attempts. Owner: agent-console-engineer. Reviewer: security-expert.
import type Anthropic from '@anthropic-ai/sdk';
import { timingSafeEqual, createHash } from 'node:crypto';
import { consoleHidden, UUID_RE, type Ctx } from './_lib/http.ts';
import { getAgent } from './_lib/agents.ts';
import { casUpdate, store, STORES } from './_lib/blobs.ts';
import { makeClient } from './_lib/claude.ts';
import { makeGitHub, type GitHub } from './_lib/github.ts';
import { jobInvokeSecret, MAX_JOB_TOKENS, MIN_JOB_SECRET_LENGTH, ProposalLoopError, runProposalLoop, type Job, type Proposal } from './_lib/jobs.ts';

const sha = (s: string) => createHash('sha256').update(s).digest();
/** Timing-safe compare. A configured secret shorter than MIN_JOB_SECRET_LENGTH never matches (N4: fail closed). */
export const secretOk = (given: string | null, expected: string | null | undefined) =>
  !!given && !!expected && expected.length >= MIN_JOB_SECRET_LENGTH && timingSafeEqual(sha(given), sha(expected));

export function makeHandler(deps: { client?: (ctx?: string) => Anthropic; github?: (ctx?: string) => GitHub; budgetMs?: number } = {}) {
  const clientFactory = deps.client ?? ((ctx?: string) => makeClient({ timeout: 10 * 60_000, maxRetries: 2 }, ctx));
  const githubFactory = deps.github ?? ((ctx?: string) => makeGitHub(process.env, ctx));
  return async (req: Request, context: Ctx): Promise<Response> => {
    // Same 404-outside-production gate as every console route (D4: no env scopes, so the secret exists in previews).
    if (consoleHidden(context)) return new Response(null, { status: 404 });
    if (req.method !== 'POST' || !secretOk(req.headers.get('x-job-secret'), jobInvokeSecret())) {
      return new Response(null, { status: 404 });
    }
    let jobId = '';
    try { jobId = String((await req.json())?.jobId ?? ''); } catch { /* fallthrough */ }
    if (!UUID_RE.test(jobId)) return new Response(null, { status: 400 });

    const jobs = store(STORES.jobs);
    const key = `job/${jobId}`;
    const started = await casUpdate<Job>(jobs, key, (cur) => {
      if (!cur || !['queued', 'running'].includes(cur.status)) return null;
      const attempt = cur.attempt + 1;
      const now = new Date().toISOString();
      if (attempt > 3) return { ...cur, status: 'failed', error: 'too_many_attempts', updatedAt: now, attempt };
      return { ...cur, status: 'running', attempt, updatedAt: now, progress: [...cur.progress, { t: now, msg: attempt > 1 ? `Retrying (attempt ${attempt})` : 'Started' }] };
    });
    if (!started || started.status !== 'running') return new Response(null, { status: 202 });
    const job = started;

    const update = (patch: Partial<Job>, msg?: string) => casUpdate<Job>(jobs, key, (cur) => {
      if (!cur) return null;
      const now = new Date().toISOString();
      return { ...cur, ...patch, updatedAt: now, progress: msg ? [...cur.progress, { t: now, msg }].slice(-100) : cur.progress };
    });
    const fail = async (error: string, msg: string) => { await update({ status: 'failed', error }, msg); return new Response(null, { status: 202 }); };

    const agent = getAgent(job.agent);
    if (!agent) return fail('unknown_agent', 'Unknown agent');
    let gh: GitHub;
    try { gh = githubFactory(context?.deploy?.context); } catch (err) {
      console.error('jobs_github_config', (err as Error).message);
      return fail('github_unavailable', 'GitHub is not configured');
    }

    // Cost trail: one `jobs_tokens <jobId> <count>` line per attempt, on success, failure AND throw (Argus note),
    // so spend from a run that crashed midway is still visible. Ids and counts only.
    let tokensLogged = false;
    const logTokens = (n: number) => { if (!tokensLogged) { tokensLogged = true; console.log('jobs_tokens', job.id, n); } };
    try {
      const baseSha = await gh.headSha();
      await update({}, `Base commit ${baseSha.slice(0, 7)} on ${gh.branch}`);
      let task = job.prompt;
      if (job.revisesProposalId) {
        const prev = (await store(STORES.proposals).get(`proposal/${job.revisesProposalId}`, { type: 'json' })) as Proposal | null;
        if (prev) {
          task = `Revise your earlier proposal "${prev.summary}" (files: ${prev.files.map((f) => f.path).join(', ')}). ` +
            `Read the current files again before changing them.\n\nFeedback from the reviewer:\n${job.prompt}`;
        }
      }
      const result = await runProposalLoop({
        client: clientFactory(context?.deploy?.context), agent, baseSha, userId: job.userId, jobId: job.id, task,
        readFile: (p) => gh.readFile(p, baseSha),
        onProgress: async (msg) => { await update({}, msg); },
        deadline: Date.now() + (deps.budgetMs ?? 13 * 60_000),
      });
      logTokens(result.tokens);
      if (result.status === 'failed') {
        const text = {
          agent_declined: 'The agent declined this request', truncated: 'The reply was cut off', timeout: 'Ran out of time',
          no_proposal: 'The agent finished without proposing a change',
          token_budget: `Stopped: the job used its token budget (${MAX_JOB_TOKENS.toLocaleString('en-US')} tokens)`,
        }[result.error] ?? 'Failed';
        return fail(result.error, text);
      }
      await store(STORES.proposals).setJSON(`proposal/${result.proposal.id}`, result.proposal, { onlyIfNew: true });
      await update({ status: 'proposed', proposalId: result.proposal.id }, 'Proposal ready for review');
    } catch (err) {
      logTokens(err instanceof ProposalLoopError ? err.tokens : 0);
      const cause = err instanceof ProposalLoopError ? err.cause : err;
      console.error('jobs_run_failed', job.id, (cause as { status?: number })?.status ?? (cause as Error)?.name);
      return fail('job_failed', 'The job failed');
    }
    return new Response(null, { status: 202 });
  };
}

export default makeHandler();
