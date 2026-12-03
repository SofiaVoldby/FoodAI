// Worked example 3: Approve → one atomic commit on main via the Git data API.
// Flow from GitHub docs (refs → commit → trees → commits → refs), D3 (straight to main), D5 (fine-grained PAT).
// Re-checks the allow-list at approve time and refuses stale proposals instead of overwriting.
// Run: node 03-approve-commit.mjs   (mocked GitHub; no token)
import assert from 'node:assert/strict';
import { checkPath } from './02-proposal-tool-loop.mjs';

const GH = 'https://api.github.com/repos/sofiavoldby/foodai';
export async function approve(proposal, { token, fetchImpl = fetch }) {
  const gh = async (method, url, body) => {
    const res = await fetchImpl(`${GH}${url}`, { method, body: body && JSON.stringify(body), headers: {
      authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}) } });
    if (!res.ok) throw Object.assign(new Error(`github ${method} ${url} ${res.status}`), { status: res.status });
    return res.json();
  };
  for (const f of proposal.files) if (checkPath(f.path, 'write')) return { status: 'rejected', reason: `path not allowed: ${f.path}` };

  const head = (await gh('GET', '/git/ref/heads/main')).object.sha;
  if (head !== proposal.baseSha) {
    const cmp = await gh('GET', `/compare/${proposal.baseSha}...${head}`);
    const touched = new Set(cmp.files.map((f) => f.filename));
    if (proposal.files.some((f) => touched.has(f.path))) return { status: 'stale' };
  }
  const headTree = (await gh('GET', `/git/commits/${head}`)).tree.sha;
  const tree = await gh('POST', '/git/trees', { base_tree: headTree, tree: proposal.files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.new_content })) });
  const message = `agent(${proposal.agent}): ${proposal.summary}\n\nProposal: ${proposal.id}\nApproved-via: Agent Console`;
  const commit = await gh('POST', '/git/commits', { message, tree: tree.sha, parents: [head] });
  try {
    await gh('PATCH', '/git/refs/heads/main', { sha: commit.sha, force: false });
  } catch (err) {
    if (err.status === 422) return { status: 'stale' };   // main moved: never force
    throw err;
  }
  return { status: 'committed', sha: commit.sha };
}

// ---- Proof against a fake GitHub ----
function fakeGitHub({ head = 'base111', changedSinceBase = [], refUpdate = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = url.replace(GH, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, u, body, headers: init.headers });
    const ok = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (u === '/git/ref/heads/main') return ok({ object: { sha: head } });
    if (u.startsWith('/compare/')) return ok({ files: changedSinceBase.map((filename) => ({ filename })) });
    if (u.startsWith('/git/commits/')) return ok({ tree: { sha: 'tree000' } });
    if (u === '/git/trees') return ok({ sha: 'tree999' }, 201);
    if (u === '/git/commits') return ok({ sha: 'commit42' }, 201);
    if (u === '/git/refs/heads/main') return ok(refUpdate === 200 ? { object: { sha: body.sha } } : { message: 'Update is not a fast forward' }, refUpdate);
    return ok({ message: 'Not Found' }, 404);
  };
  return { calls, fetchImpl };
}
const proposal = { id: 'p_01', agent: 'frontend-engineer', summary: 'Search after 2 characters', baseSha: 'base111',
  files: [{ path: 'public/js/search.js', new_content: 'export const MIN_CHARS = 2;\n' }] };

let gh = fakeGitHub();
assert.deepEqual(await approve(proposal, { token: 'tkn', fetchImpl: gh.fetchImpl }), { status: 'committed', sha: 'commit42' });
assert.deepEqual(gh.calls.map((c) => `${c.method} ${c.u}`), ['GET /git/ref/heads/main', 'GET /git/commits/base111', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main']);
assert.deepEqual(gh.calls[2].body.base_tree, 'tree000');
assert.deepEqual(gh.calls[3].body.parents, ['base111']);
assert.match(gh.calls[3].body.message, /^agent\(frontend-engineer\): Search after 2 characters\n\nProposal: p_01\nApproved-via: Agent Console$/);
assert.equal(gh.calls[4].body.force, false);
assert.equal(gh.calls[0].headers['x-github-api-version'], '2022-11-28');

gh = fakeGitHub({ head: 'newer222', changedSinceBase: ['docs/README.md'] });           // main moved, other files only
assert.equal((await approve(proposal, { token: 'tkn', fetchImpl: gh.fetchImpl })).status, 'committed');
assert.deepEqual(gh.calls.find((c) => c.u === '/git/commits').body.parents, ['newer222']);

gh = fakeGitHub({ head: 'newer222', changedSinceBase: ['public/js/search.js'] });      // same file changed: stale
assert.deepEqual(await approve(proposal, { token: 'tkn', fetchImpl: gh.fetchImpl }), { status: 'stale' });
assert.ok(!gh.calls.some((c) => c.method !== 'GET'), 'nothing written for a stale proposal');

gh = fakeGitHub({ refUpdate: 422 });                                                   // race on ref update
assert.deepEqual(await approve(proposal, { token: 'tkn', fetchImpl: gh.fetchImpl }), { status: 'stale' });

gh = fakeGitHub();
const evil = { ...proposal, files: [{ path: '.github/workflows/x.yml', new_content: 'x' }] };
assert.equal((await approve(evil, { token: 'tkn', fetchImpl: gh.fetchImpl })).status, 'rejected');
assert.equal(gh.calls.length, 0, 'allow-list re-checked before any GitHub call');
console.log('OK approve: atomic commit, stale detection (compare + non-fast-forward), allow-list re-check');
