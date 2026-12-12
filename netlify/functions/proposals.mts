// GET  /api/proposals/:id            : the server-computed diff
// POST /api/proposals/:id/approve    : re-check allow-list → CAS pending→approved → one atomic commit on main (D3)
// POST /api/proposals/:id/reject
// super_admin (role re-checked with the APPROVER's token on this request) + Origin guard on POSTs.
// Owner: agent-console-engineer. Reviewer: security-expert.
import { requireRole } from './_lib/auth.ts';
import { consoleHidden, errorResponse, json, methodNotAllowed, originGuard, UUID_RE, type Ctx } from './_lib/http.ts';
import { casUpdate, store, STORES } from './_lib/blobs.ts';
import { checkFiles } from './_lib/allowlist.ts';
import { makeGitHub, type GitHub } from './_lib/github.ts';
import type { Proposal } from './_lib/jobs.ts';

const view = (p: Proposal) => ({
  id: p.id, jobId: p.jobId, agent: p.agent, summary: p.summary, baseCommitSha: p.baseCommitSha, status: p.status,
  createdAt: p.createdAt, decidedAt: p.decidedAt ?? null, commitSha: p.commitSha ?? null, commitUrl: p.commitUrl ?? null,
  files: p.files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions, isNew: f.isNew, warnings: f.warnings, patch: f.patch })),
  diff: p.diff,
});

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 72);

export function makeHandler(githubFactory: (ctx?: string) => GitHub = (ctx) => makeGitHub(process.env, ctx)) {
  return async (req: Request, context: Ctx): Promise<Response> => {
    const hidden = consoleHidden(context);
    if (hidden) return hidden;
    // Auth before the method/route check (stricter than 405-first): every caller who is not a super_admin gets
    // 401/403 on every route shape. This also keeps `netlify dev` honest: on a 403/404 the CLI retries
    // `…/approve.html` and `…/approve/index.html` against this function, which must not turn a 403 into a 405.
    const csrf = originGuard(req);
    if (csrf) return csrf;
    const auth = await requireRole(req, 'super_admin');
    if (!auth.ok) return auth.response;
    const action = context?.params?.action;
    if (action === undefined ? req.method !== 'GET' : req.method !== 'POST') return methodNotAllowed([action === undefined ? 'GET' : 'POST']);

    const id = context?.params?.id ?? '';
    if (!UUID_RE.test(id) || (action !== undefined && action !== 'approve' && action !== 'reject')) return errorResponse(400, 'bad_request');
    const proposals = store(STORES.proposals);
    const key = `proposal/${id}`;
    const current = (await proposals.get(key, { type: 'json' })) as Proposal | null;
    if (!current) return errorResponse(404, 'not_found');
    if (action === undefined) return json(200, view(current), { 'cache-control': 'private, no-store' });
    if (current.status !== 'pending') return json(409, { error: 'not_pending', status: current.status });

    const now = () => new Date().toISOString();
    if (action === 'reject') {
      const r = await casUpdate<Proposal>(proposals, key, (cur) => (cur?.status === 'pending' ? { ...cur, status: 'rejected', decidedAt: now(), decidedBy: auth.userId } : null));
      return r ? json(200, view(r)) : json(409, { error: 'not_pending' });
    }

    // approve: never trust the stored proposal: re-check paths and sizes now.
    const bad = checkFiles(current.files.map((f) => ({ path: f.path, new_content: f.newContent })));
    if (bad) {
      console.error('approve_refused_allowlist', id);
      return errorResponse(422, 'path_not_allowed');
    }
    let gh: GitHub;
    try { gh = githubFactory(context?.deploy?.context); } catch (err) {
      console.error('approve_github_config', (err as Error).message);
      return errorResponse(503, 'github_unavailable');
    }
    // Claim it BEFORE calling GitHub, so a double click can't create two commits.
    const claimed = await casUpdate<Proposal>(proposals, key, (cur) => (cur?.status === 'pending' ? { ...cur, status: 'approved', decidedAt: now(), decidedBy: auth.userId } : null));
    if (!claimed) return json(409, { error: 'not_pending' });

    const message = `agent(${current.agent}): ${oneLine(current.summary)}\n\nProposal: ${current.id}\nApproved-via: Agent Console`;
    try {
      const result = await gh.commitFiles(current.files.map((f) => ({ path: f.path, content: f.newContent })), message, current.baseCommitSha);
      if (result.status === 'stale') {
        const r = await casUpdate<Proposal>(proposals, key, (cur) => (cur ? { ...cur, status: 'stale' } : null));
        return json(409, { error: 'stale', proposal: r ? view(r) : null });
      }
      const r = await casUpdate<Proposal>(proposals, key, (cur) => (cur ? { ...cur, status: 'committed', commitSha: result.sha, commitUrl: gh.commitUrl(result.sha) } : null));
      console.log('approve_committed', id, result.sha, auth.userId);
      return json(200, view(r as Proposal));
    } catch (err) {
      console.error('approve_commit_failed', id, (err as { status?: number })?.status ?? (err as Error)?.name);
      await casUpdate<Proposal>(proposals, key, (cur) => (cur?.status === 'approved' ? { ...cur, status: 'pending', decidedAt: undefined, decidedBy: undefined } : null));
      return errorResponse(502, 'github_error');
    }
  };
}

export default makeHandler();
export const config = { path: ['/api/proposals/:id', '/api/proposals/:id/:action'], method: ['GET', 'POST'] };
