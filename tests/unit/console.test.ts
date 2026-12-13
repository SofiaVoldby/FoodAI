// F + AP: Agent Console functions (owner agent-console-engineer; reviewer security-expert).
// Real handlers; mock Supabase (auth), in-memory Blobs, mock Anthropic (real SDK), mock GitHub (in-memory repo).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import agentsFn from '../../netlify/functions/agents.mts';
import { makeHandler as chatFactory, validateChat } from '../../netlify/functions/agent-chat.mts';
import { makeHandler as jobsCreateFactory } from '../../netlify/functions/jobs-create.mts';
import { makeHandler as jobsRunFactory, secretOk } from '../../netlify/functions/jobs-run-background.mts';
import jobsStatus from '../../netlify/functions/jobs-status.mts';
import { makeHandler as proposalsFactory } from '../../netlify/functions/proposals.mts';
import { setStoreFactory, memoryStore } from '../../netlify/functions/_lib/blobs.ts';
import { makeGitHub, repoConfig } from '../../netlify/functions/_lib/github.ts';
import { anthropicBaseURL } from '../../netlify/functions/_lib/claude.ts';
import { runProposalLoop, usageTokens, jobInvokeSecret, ProposalLoopError, MAX_JOB_TOKENS, MAX_TURN_OUTPUT_TOKENS } from '../../netlify/functions/_lib/jobs.ts';
import { getAgent } from '../../netlify/functions/_lib/agents.ts';
import { startMockSupabase } from '../helpers/mock-supabase.mjs';
import { startMockAnthropic } from '../helpers/mock-anthropic.mjs';
import { startMockGitHub } from '../helpers/mock-github.mjs';
import { setEnv, ctx, SITE, sameOrigin, FAKE_SECRETS } from '../helpers/env.mjs';

let sb: any, ai: any, gh: any, adminT: string, userT: string;
let stores: Map<string, any>;
const BASE_FILES = { 'public/js/home.js': 'export const MIN_CHARS = 3;\n', 'public/index.html': '<h1>Cook</h1>\n', 'netlify.toml': '[build]\n' };

beforeAll(async () => {
  sb = await startMockSupabase();
  ai = await startMockAnthropic();
  adminT = sb.mint(sb.addUser({ email: 'admin@example.test', role: 'super_admin' }));
  userT = sb.mint(sb.addUser({ email: 'user@example.test', role: 'user' }));
});
afterAll(async () => { await sb.close(); await ai.close(); await gh?.close(); });
beforeEach(async () => {
  await gh?.close();
  gh = await startMockGitHub({ files: BASE_FILES, token: FAKE_SECRETS.GITHUB_TOKEN });
  stores = new Map();
  setStoreFactory((name) => { if (!stores.has(name)) stores.set(name, memoryStore()); return stores.get(name); });
  setEnv({ SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: sb.publishableKey, ...FAKE_SECRETS, GITHUB_API_URL: gh.url, GITHUB_REPO: 'sofiavoldby/foodai', URL: SITE });
});

const client = () => new Anthropic({ apiKey: FAKE_SECRETS.ANTHROPIC_API_KEY, baseURL: ai.baseURL, maxRetries: 0 });
const github = () => makeGitHub(process.env, 'dev'); // the local mock is plain http, accepted only in the dev context
const chat = chatFactory(client);
const proposals = proposalsFactory(github);
const jobsRun = jobsRunFactory({ client, github });
const jobsCreate = jobsCreateFactory((async (url: URL | string, init: RequestInit) => {
  // stands in for Netlify invoking the background function: run it to completion, answer 202
  await jobsRun(new Request(String(url), init as RequestInit), ctx({}, 'production'));
  return new Response(null, { status: 202 });
}) as typeof fetch);

const r = (path: string, { method = 'GET', token = adminT as string | null, body, headers = {} as Record<string, string> } = {}) =>
  new Request(`${SITE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method === 'POST' ? sameOrigin : {}), ...headers } });

describe('console gate: 404 outside production (R8), 401/403 (D9)', () => {
  it('every console route is 404 on deploy previews and branch deploys, before auth', async () => {
    const c4 = (params: any, c: string | undefined) => (c === undefined ? { params } : ctx(params, c));
    for (const c of ['deploy-preview', 'branch-deploy', 'dev', undefined]) {
      expect((await agentsFn(r('/api/agents'), c4({}, c))).status, String(c)).toBe(404);
      expect((await chat(r('/api/agents/orchestrator/chat', { method: 'POST', body: { messages: [] } }), c4({ name: 'orchestrator' }, c))).status).toBe(404);
      expect((await proposals(r('/api/proposals/x'), c4({ id: 'x' }, c))).status).toBe(404);
      expect((await jobsStatus(r('/api/jobs/x'), c4({ id: 'x' }, c))).status).toBe(404);
      expect((await jobsCreate(r('/api/jobs', { method: 'POST', body: {} }), c4({}, c))).status).toBe(404);
    }
    process.env.CONSOLE_ALLOW_DEV = '1';
    expect((await agentsFn(r('/api/agents'), ctx({}, 'dev'))).status).toBe(200);
    expect((await agentsFn(r('/api/agents'), ctx({}, 'deploy-preview'))).status).toBe(404);
  });
  it('jobs-run-background is 404 outside production even with the right secret (D4: secret exists in previews)', async () => {
    const run = (c: string) => jobsRun(new Request(`${SITE}/.netlify/functions/jobs-run-background`, {
      method: 'POST', body: JSON.stringify({ jobId: '00000000-0000-4000-8000-000000000000' }), headers: { 'x-job-secret': FAKE_SECRETS.JOB_INVOKE_SECRET },
    }), ctx({}, c));
    for (const c of ['deploy-preview', 'branch-deploy']) expect((await run(c)).status, c).toBe(404);
  });
  it('proposals: a non-admin gets 401/403 on every route shape, never a 405 that reveals routing', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [action, method] of [[undefined, 'POST'], ['approve', 'GET'], ['approve.html', 'POST'], [undefined, 'GET'], ['approve', 'POST']] as const) {
      const path = `/api/proposals/${id}${action ? `/${action}` : ''}`;
      const params = action ? { id, action } : { id };
      expect((await proposals(r(path, { method, token: userT, body: method === 'POST' ? {} : undefined }), ctx(params))).status, `${method} ${path}`).toBe(403);
      expect((await proposals(r(path, { method, token: null, body: method === 'POST' ? {} : undefined }), ctx(params))).status, `${method} ${path}`).toBe(401);
    }
    expect((await proposals(r(`/api/proposals/${id}/approve`, { method: 'GET' }), ctx({ id, action: 'approve' }))).status).toBe(405); // admin: real 405
  });
  it('no token → 401, user → 403, super_admin → 200 on GET /api/agents', async () => {
    expect((await agentsFn(r('/api/agents', { token: null }), ctx())).status).toBe(401);
    expect((await agentsFn(r('/api/agents', { token: userT }), ctx())).status).toBe(403);
    const res = await agentsFn(r('/api/agents'), ctx());
    expect(res.status).toBe(200);
    const { agents } = await res.json();
    expect(agents).toHaveLength(13);
    const basil = agents.find((a: any) => a.name === 'mealdb-api-expert');
    expect(basil).toMatchObject({ displayName: 'Basil', modelAlias: 'haiku', modelId: 'claude-haiku-5-5' });
    expect(basil.personality).toMatch(/^Basil:/);
    expect(basil.knowledge.folder).toBe('knowledge/mealdb-api-expert/');
    expect(basil.knowledge.files.length).toBeGreaterThan(3);
    expect(JSON.stringify(agents)).not.toContain('You are **Basil**'); // system prompts never leave the server
  });
  it('user gets 403 on every console route; anonymous gets 401', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const routes: [any, string, any, string?, any?][] = [
      [chat, '/api/agents/orchestrator/chat', { name: 'orchestrator' }, 'POST', { messages: [{ role: 'user', content: 'hi' }] }],
      [jobsCreate, '/api/jobs', {}, 'POST', { agent: 'orchestrator', prompt: 'x' }],
      [jobsStatus, `/api/jobs/${id}`, { id }],
      [proposals, `/api/proposals/${id}`, { id }],
      [proposals, `/api/proposals/${id}/approve`, { id, action: 'approve' }, 'POST', {}],
      [proposals, `/api/proposals/${id}/reject`, { id, action: 'reject' }, 'POST', {}],
    ];
    for (const [fn, path, params, method, body] of routes) {
      expect((await fn(r(path, { method, body, token: userT }), ctx(params))).status, `user ${path}`).toBe(403);
      expect((await fn(r(path, { method, body, token: null }), ctx(params))).status, `anon ${path}`).toBe(401);
    }
    expect(gh.calls).toHaveLength(0);
    expect(ai.requests).toHaveLength(0);
  });
  it('R9 Origin guard on state-changing requests (cross-site, sibling netlify.app, missing header)', async () => {
    const body = { messages: [{ role: 'user', content: 'hi' }] };
    for (const headers of [
      { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      { origin: 'https://other.netlify.app', 'sec-fetch-site': 'same-site' },
      { 'x-requested-with': '' },
      { origin: '' },
    ]) {
      const req = new Request(`${SITE}/api/agents/orchestrator/chat`, { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${adminT}`, ...sameOrigin, ...headers } });
      expect((await chat(req, ctx({ name: 'orchestrator' }))).status).toBe(403);
    }
  });
});

describe('chat', () => {
  it('streams SSE using the agent\'s own model, system prompt and knowledge', async () => {
    ai.setScript([{ content: [{ type: 'text', text: 'Hi, I am Basil. Filter one ingredient at a time.' }], stop_reason: 'end_turn' }]);
    const res = await chat(r('/api/agents/mealdb-api-expert/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'Who are you?' }] } }), ctx({ name: 'mealdb-api-expert' }));
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    const events = (await res.text()).trim().split('\n\n').map((l) => JSON.parse(l.slice(6)));
    expect(events.filter((e) => e.text).map((e) => e.text).join('')).toBe('Hi, I am Basil. Filter one ingredient at a time.');
    expect(events.at(-1)).toMatchObject({ done: true, stop_reason: 'end_turn', model: 'claude-haiku-5-5' });
    const sent = ai.requests.at(-1).body;
    expect(sent.model).toBe('claude-haiku-5-5');
    expect(sent.output_config).toEqual({ effort: 'low' });
    expect(sent.thinking).toBeUndefined();
    const system = sent.system.map((b: any) => b.text).join('\n');
    expect(system).toContain('You are **Basil**');
    expect(system).toContain('knowledge/mealdb-api-expert/docs/endpoints-and-search.md');
    expect(system).toContain('## Skill: themealdb-api');
    expect(sent.system[1].cache_control).toEqual({ type: 'ephemeral' });
    // N3: the stream carries the same security headers as every JSON response
    expect(res.headers.get('content-security-policy')).toMatch(/default-src 'none'/);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const h = ai.requests.at(-1).headers; // SDK 1.x sends the key as a bearer token
    expect([h['x-api-key'], h.authorization]).toContain(h['x-api-key'] ? FAKE_SECRETS.ANTHROPIC_API_KEY : `Bearer ${FAKE_SECRETS.ANTHROPIC_API_KEY}`);
  });
  it('opus agents get adaptive thinking; max_tokens and refusal surface a notice', async () => {
    ai.setScript([{ content: [{ type: 'text', text: 'Partial' }], stop_reason: 'max_tokens' }]);
    const res = await chat(r('/api/agents/orchestrator/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'Plan' }] } }), ctx({ name: 'orchestrator' }));
    const last = (await res.text()).trim().split('\n\n').map((l) => JSON.parse(l.slice(6))).at(-1);
    expect(last.notice).toMatch(/cut off/);
    expect(ai.requests.at(-1).body.model).toBe('claude-opus-5-5');
    expect(ai.requests.at(-1).body.thinking).toEqual({ type: 'adaptive' });
  });
  it('upstream error → generic agent_unavailable event, no internal details', async () => {
    ai.setScript([{ status: 500 }]);
    const text = await (await chat(r('/api/agents/orchestrator/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'x' }] } }), ctx({ name: 'orchestrator' }))).text();
    expect(text).toContain('agent_unavailable');
    expect(text).not.toContain('internal details');
  });
  it('validates messages (alternation, no prefill, sizes) and unknown agents', async () => {
    expect(validateChat({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] })).toBe(null);
    expect(validateChat({ messages: [{ role: 'assistant', content: 'a' }] })).toBe(null);
    expect(validateChat({ messages: [{ role: 'user', content: 'x'.repeat(8001) }] })).toBe(null);
    expect((await chat(r('/api/agents/nope/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'x' }] } }), ctx({ name: 'nope' }))).status).toBe(404);
    expect((await chat(r('/api/agents/orchestrator/chat', { method: 'POST', body: { messages: 'x' } }), ctx({ name: 'orchestrator' }))).status).toBe(400);
  });
  it('per-user cap: 20 chats per 10 minutes → 429', async () => {
    ai.setScript([{ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }]);
    let last = 0;
    for (let i = 0; i < 21; i++) {
      const res = await chat(r('/api/agents/orchestrator/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'x' }] } }), ctx({ name: 'orchestrator' }));
      last = res.status; await res.text();
    }
    expect(last).toBe(429);
  });
});

const proposeTurns = (files: any[], summary = 'Search after 2 characters') => [
  { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Reading.' }, { type: 'tool_use', id: 'tu_1', name: 'read_file', input: { path: 'public/js/home.js' } }, { type: 'tool_use', id: 'tu_x', name: 'read_file', input: { path: '../.env' } }] },
  { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_2', name: 'propose_change', input: { summary: 'evil', files: [{ path: 'netlify/functions/meals.mts', new_content: 'leak()' }] } }] },
  { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_3', name: 'propose_change', input: { summary, files } }] },
];

async function makeProposal(files = [{ path: 'public/js/home.js', new_content: 'export const MIN_CHARS = 2;\n' }]) {
  ai.setScript(proposeTurns(files));
  const res = await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'frontend-engineer', prompt: 'Search after 2 characters.' } }), ctx());
  expect(res.status).toBe(202);
  const { jobId } = await res.json();
  const st = await (await jobsStatus(r(`/api/jobs/${jobId}`), ctx({ id: jobId }))).json();
  expect(st.status).toBe('proposed');
  return { jobId, status: st, proposalId: st.proposalId as string };
}

describe('jobs + proposals + approve (AP1–AP9)', () => {
  it('AP1 job runs the tool loop: refused paths get is_error, the server computes the diff', async () => {
    const { status, proposalId } = await makeProposal();
    expect(status.progress.map((p: any) => p.msg)).toEqual(expect.arrayContaining(['Queued', 'Started', 'Read public/js/home.js', 'Drafted a change to 1 file', 'Proposal ready for review']));
    const turn3 = ai.requests.at(-1).body;
    const results = turn3.messages.at(-1).content;
    expect(results[0]).toMatchObject({ tool_use_id: 'tu_2', is_error: true });
    expect(results[0].content).toMatch(/deny list/);
    const firstResults = ai.requests.at(-2).body.messages.at(-1).content;
    expect(firstResults.find((x: any) => x.tool_use_id === 'tu_x')).toMatchObject({ is_error: true });
    expect(turn3.tool_choice).toEqual({ type: 'auto' });
    expect(turn3.tools.every((t: any) => t.strict === true)).toBe(true);
    expect(turn3.output_config).toEqual({ effort: 'high' });
    const p = await (await proposals(r(`/api/proposals/${proposalId}`), ctx({ id: proposalId }))).json();
    expect(p.status).toBe('pending');
    expect(p.baseCommitSha).toBe(gh.head());
    expect(p.diff).toMatch(/^-export const MIN_CHARS = 3;$/m);
    expect(p.diff).toMatch(/^\+export const MIN_CHARS = 2;$/m);
    expect(p.files[0]).toMatchObject({ path: 'public/js/home.js', additions: 1, deletions: 1, isNew: false });
    expect(gh.writes()).toHaveLength(0); // nothing is committed by the job
  });
  it('AP2 approve commits ONE atomic commit to main with the reviewed content', async () => {
    const { proposalId } = await makeProposal([{ path: 'public/js/home.js', new_content: 'export const MIN_CHARS = 2;\n' }, { path: 'docs/notes.md', new_content: '# New\n' }]);
    const before = gh.head();
    const res = await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }));
    expect(res.status).toBe(200);
    const p = await res.json();
    expect(p.status).toBe('committed');
    expect(p.commitSha).toBe(gh.head());
    expect(p.commitUrl).toBe(`https://github.com/sofiavoldby/foodai/commit/${gh.head()}`);
    expect(gh.head()).not.toBe(before);
    expect(gh.file('public/js/home.js')).toBe('export const MIN_CHARS = 2;\n');
    expect(gh.file('docs/notes.md')).toBe('# New\n');
    expect(gh.message()).toBe(`agent(frontend-engineer): Search after 2 characters\n\nProposal: ${proposalId}\nApproved-via: Agent Console`);
    expect(gh.writes().map((c: any) => `${c.method} ${c.path.replace(/^\/repos\/sofiavoldby\/foodai/, '')}`)).toEqual(['POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main']);
    expect(gh.writes().at(-1).body.force).toBe(false);
    expect(gh.calls.every((c: any) => c.version === '2022-11-28')).toBe(true);
  });
  it('AP3 double approve → one commit (CAS before GitHub)', async () => {
    const { proposalId } = await makeProposal();
    const go = () => proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }));
    const results = await Promise.all([go(), go(), go()]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409, 409]);
    expect(gh.writes().filter((c: any) => c.method === 'PATCH')).toHaveLength(1);
  });
  it('AP4 stale: main changed the same file → 409 stale, nothing written', async () => {
    const { proposalId } = await makeProposal();
    gh.push({ 'public/js/home.js': 'export const MIN_CHARS = 4;\n' });
    const res = await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('stale');
    expect(gh.writes()).toHaveLength(0);
    expect(gh.file('public/js/home.js')).toBe('export const MIN_CHARS = 4;\n');
  });
  it('AP5 main moved on other files only → commit on top of the new head', async () => {
    const { proposalId } = await makeProposal();
    const other = gh.push({ 'docs/other.md': 'x' });
    const res = await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }));
    expect(res.status).toBe(200);
    expect(gh.writes().find((c: any) => c.path.endsWith('/git/commits')).body.parents).toEqual([other]);
  });
  it('AP6 reject → rejected, no GitHub writes; then approve → 409 not_pending', async () => {
    const { proposalId } = await makeProposal();
    expect((await proposals(r(`/api/proposals/${proposalId}/reject`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'reject' }))).status).toBe(200);
    expect((await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }))).status).toBe(409);
    expect(gh.writes()).toHaveLength(0);
  });
  it('AP7 the allow-list is re-checked at approve (a tampered stored proposal is refused)', async () => {
    const { proposalId } = await makeProposal();
    const s = stores.get('proposals');
    const cur = (await s.getWithMetadata(`proposal/${proposalId}`, { type: 'json' })).data;
    for (const bad of ['.claude/agents/x.md', 'netlify.toml', 'supabase/migrations/x.sql', 'public/auth/index.html', 'public/vendor/x.mjs', 'public/sw.js', 'public/_headers', '../x',
      // Argus 2026-12-12: B1, S2, N1 and S4 entries are refused at approve too, not only in propose_change
      'public/js/ui.js', 'public/js/app-shell.js', 'public/css/app.css', 'tests/helpers/env.mjs', 'public/manifest.webmanifest', 'public/Console/x.js', 'public/JS/auth/x.js']) {
      await s.setJSON(`proposal/${proposalId}`, { ...cur, status: 'pending', files: [{ ...cur.files[0], path: bad }] });
      const res = await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }));
      expect(res.status, bad).toBe(422);
    }
    expect(gh.writes()).toHaveLength(0);
  });
  it('AP8 role is re-checked with the approver\'s token: demoted admin → 403, zero GitHub calls', async () => {
    const { proposalId } = await makeProposal();
    const before = gh.calls.length;
    sb.setRole('admin@example.test', 'user');
    try {
      const res = await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }));
      expect(res.status).toBe(403);
    } finally { sb.setRole('admin@example.test', 'super_admin'); }
    expect(gh.calls.length).toBe(before);
  });
  it('AP9 approve / reject / revise as user → 403 and zero GitHub calls', async () => {
    const { proposalId } = await makeProposal();
    const before = gh.calls.length;
    for (const action of ['approve', 'reject']) {
      expect((await proposals(r(`/api/proposals/${proposalId}/${action}`, { method: 'POST', body: {}, token: userT }), ctx({ id: proposalId, action }))).status).toBe(403);
    }
    expect((await jobsCreate(r('/api/jobs', { method: 'POST', token: userT, body: { agent: 'frontend-engineer', prompt: 'revise', revisesProposalId: proposalId } }), ctx())).status).toBe(403);
    expect(gh.calls.length).toBe(before);
  });
  it('revise starts a new job that references the earlier proposal', async () => {
    const { proposalId } = await makeProposal();
    ai.setScript(proposeTurns([{ path: 'public/js/home.js', new_content: 'export const MIN_CHARS = 1;\n' }]));
    const res = await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'frontend-engineer', prompt: 'Use 1 instead.', revisesProposalId: proposalId } }), ctx());
    expect(res.status).toBe(202);
    expect(ai.requests.at(-3).body.messages[0].content).toMatch(/Revise your earlier proposal "Search after 2 characters"[\s\S]*Use 1 instead\./);
  });
  it('risky patterns in proposed code are flagged next to the diff (docs/07 F5)', async () => {
    const { proposalId } = await makeProposal([{ path: 'public/js/home.js', new_content: 'fetch("/api/proposals/x/approve"); localStorage.getItem("sb-x-auth-token");\n' }]);
    const p = await (await proposals(r(`/api/proposals/${proposalId}`), ctx({ id: proposalId }))).json();
    expect(p.files[0].warnings.join(' ')).toMatch(/browser storage/);
    expect(p.files[0].warnings.join(' ')).toMatch(/Agent Console APIs/);
  });
  it('agent that never proposes → failed; refusal → agent_declined', async () => {
    ai.setScript([{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'I would rather not.' }] }]);
    let { jobId } = await (await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'orchestrator', prompt: 'x' } }), ctx())).json();
    expect((await (await jobsStatus(r(`/api/jobs/${jobId}`), ctx({ id: jobId }))).json()).error).toBe('no_proposal');
    ai.setScript([{ stop_reason: 'refusal', content: [] }]);
    ({ jobId } = await (await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'orchestrator', prompt: 'x' } }), ctx())).json());
    expect((await (await jobsStatus(r(`/api/jobs/${jobId}`), ctx({ id: jobId }))).json()).error).toBe('agent_declined');
  });
  it('jobs-run: wrong secret → 404, a finished job is not re-run (idempotent retries)', async () => {
    expect(secretOk('a', 'b')).toBe(false);
    expect(secretOk(null, 'b')).toBe(false);
    expect(secretOk('x', undefined)).toBe(false);
    const res = await jobsRun(new Request(`${SITE}/.netlify/functions/jobs-run-background`, { method: 'POST', body: '{}', headers: { 'x-job-secret': 'wrong' } }), ctx());
    expect(res.status).toBe(404);
    const { jobId } = await makeProposal();
    const n = ai.requests.length;
    await jobsRun(new Request(`${SITE}/x`, { method: 'POST', body: JSON.stringify({ jobId }), headers: { 'x-job-secret': FAKE_SECRETS.JOB_INVOKE_SECRET } }), ctx());
    expect(ai.requests.length).toBe(n);
  });
  it('N4 a JOB_INVOKE_SECRET shorter than 32 characters fails closed (create 503, run 404), logging a code only', async () => {
    const short = 'x'.repeat(31);
    expect(secretOk(short, short)).toBe(false);
    expect(secretOk('y'.repeat(32), 'y'.repeat(32))).toBe(true);
    const logs: unknown[][] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { logs.push(a); };
    try {
      expect(jobInvokeSecret({ JOB_INVOKE_SECRET: short })).toBe(null);
      expect(jobInvokeSecret({})).toBe(null);
      process.env.JOB_INVOKE_SECRET = short;
      expect((await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'orchestrator', prompt: 'x' } }), ctx())).status).toBe(503);
      const run = await jobsRun(new Request(`${SITE}/x`, { method: 'POST', body: JSON.stringify({ jobId: '00000000-0000-4000-8000-000000000000' }), headers: { 'x-job-secret': short } }), ctx());
      expect(run.status).toBe(404);
    } finally { console.error = orig; }
    expect(logs.some((a) => a[0] === 'job_invoke_secret_too_short')).toBe(true);
    expect(JSON.stringify(logs)).not.toContain(short);
  });
  it('jobs refuse to start without the secrets configured (503) and validate input', async () => {
    expect((await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'nope', prompt: 'x' } }), ctx())).status).toBe(400);
    expect((await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'orchestrator', prompt: '' } }), ctx())).status).toBe(400);
    delete process.env.GITHUB_TOKEN;
    expect((await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'orchestrator', prompt: 'x' } }), ctx())).status).toBe(503);
  });
  it('GITHUB_API_URL / GITHUB_WEB_URL are honoured only in the local dev context; production is pinned to github.com', async () => {
    // Attack (Argus 2026-12-12): a stray GITHUB_API_URL in production (D4: no env scopes) would send GITHUB_TOKEN to it.
    expect(repoConfig({ ...process.env, GITHUB_API_URL: 'https://evil.example', GITHUB_WEB_URL: 'javascript:alert(1)' }, 'production'))
      .toMatchObject({ api: 'https://api.github.com', webBase: 'https://github.com' });
    expect(repoConfig({ ...process.env, GITHUB_API_URL: 'https://evil.example' }, 'deploy-preview').api).toBe('https://api.github.com');
    expect(repoConfig(process.env, 'dev').api).toBe(gh.url.replace(/\/+$/, ''));
    expect(() => repoConfig({ ...process.env, GITHUB_API_URL: 'http://evil.example' }, 'dev')).toThrow(/https/);
    expect(() => makeGitHub({ ...process.env, GITHUB_REPO: 'evil/../x' }, 'dev')).toThrow(/GITHUB_REPO/);
    expect(() => makeGitHub({ ...process.env, GITHUB_REPO: 'sofiavoldby/..' }, 'dev')).toThrow(/GITHUB_REPO/);
    expect(() => makeGitHub({ ...process.env, GITHUB_BRANCH: 'main/../x' }, 'dev')).toThrow(/GITHUB_BRANCH/);
    // The token goes to api.github.com in production, never to the override.
    const seen: string[] = [];
    const prodGh = makeGitHub({ ...process.env, GITHUB_API_URL: 'https://evil.example' }, 'production',
      (async (u: string) => { seen.push(String(u)); return Response.json({ object: { sha: 'a'.repeat(40) } }); }) as unknown as typeof fetch);
    await prodGh.headSha();
    expect(seen).toEqual(['https://api.github.com/repos/sofiavoldby/foodai/git/ref/heads/main']);
  });
  it('ANTHROPIC_BASE_URL is honoured only in the local dev context', () => {
    const env = { ANTHROPIC_BASE_URL: 'https://evil.example' };
    for (const c of ['production', 'deploy-preview', 'branch-deploy', undefined]) expect(anthropicBaseURL(env, c), String(c)).toBe('https://api.anthropic.com');
    expect(anthropicBaseURL(env, 'dev')).toBe('https://evil.example');
    expect(anthropicBaseURL({}, 'dev')).toBe('https://api.anthropic.com');
  });
  it('S1–S3 no secret value appears in any console response', async () => {
    const { proposalId, jobId } = await makeProposal();
    const bodies = [
      await (await agentsFn(r('/api/agents'), ctx())).text(),
      await (await jobsStatus(r(`/api/jobs/${jobId}`), ctx({ id: jobId }))).text(),
      await (await proposals(r(`/api/proposals/${proposalId}/approve`, { method: 'POST', body: {} }), ctx({ id: proposalId, action: 'approve' }))).text(),
    ].join('\n');
    for (const v of Object.values(FAKE_SECRETS)) expect(bodies).not.toContain(v);
    expect(gh.calls.every((c: any) => c.auth === `Bearer ${FAKE_SECRETS.GITHUB_TOKEN}`)).toBe(true);
  });
});

describe('S1 job cost caps (read bytes, tokens, per-turn output)', () => {
  const agent = getAgent('frontend-engineer')!;
  const FILE = 'x'.repeat(60) + '\n';
  const readTurn = (id: string, path = 'public/js/home.js', usage?: Record<string, number>) =>
    ({ stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id, name: 'read_file', input: { path } }] });
  const run = (extra: Record<string, unknown> = {}) => runProposalLoop({
    client: client(), agent, baseSha: 'a'.repeat(40), userId: 'u', jobId: 'j', task: 'Change something.',
    readFile: async () => ({ text: FILE, sha: 'b'.repeat(40) }), onProgress: async () => {}, deadline: Date.now() + 60_000, ...extra,
  });

  it('usageTokens sums input, output, cache writes and cache reads; junk counts as 0', () => {
    expect(usageTokens({ input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 } as any)).toBe(1115);
    expect(usageTokens({ input_tokens: -3, output_tokens: NaN, cache_read_input_tokens: null } as any)).toBe(0);
    expect(usageTokens(undefined)).toBe(0);
  });
  it('per-turn max_tokens is 24k (was 32k) and the default job budget is 400k tokens', async () => {
    expect(MAX_TURN_OUTPUT_TOKENS).toBe(24_000);
    expect(MAX_JOB_TOKENS).toBe(400_000);
    ai.setScript([{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'nothing to do' }] }]);
    expect((await run()).status).toBe('failed');
    expect(ai.requests.at(-1).body.max_tokens).toBe(24_000);
  });
  it('stops with token_budget once the summed usage passes the cap, nudging the model before that', async () => {
    const usage = { input_tokens: 140_000, output_tokens: 1_000, cache_read_input_tokens: 10_000 }; // 151k per turn
    ai.setScript([readTurn('t1', undefined, usage), readTurn('t2', undefined, usage), readTurn('t3', undefined, usage), readTurn('t4', undefined, usage)]);
    const n = ai.requests.length;
    const res = await run();
    expect(res).toMatchObject({ status: 'failed', error: 'token_budget', tokens: 453_000 });
    expect(ai.requests.length - n).toBe(3); // a 4th call would start at 453k > 400k
    const third = ai.requests.at(-1).body.messages.at(-1).content;
    expect(third.at(-1)).toMatchObject({ type: 'text', text: expect.stringMatching(/token budget/) }); // 302k ≥ 75%
    expect(ai.requests.at(-2).body.messages.at(-1).content.some((b: any) => b.type === 'text')).toBe(false); // 151k < 75%
  });
  it('clamps max_tokens to what is left, and a cut-off caused by the clamp is reported as token_budget', async () => {
    ai.setScript([readTurn('t1', undefined, { input_tokens: 8_000, output_tokens: 0 }), readTurn('t2', undefined, { input_tokens: 8_000, output_tokens: 0 }),
      { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'cut' }] }]);
    const n = ai.requests.length;
    const res = await run({ maxJobTokens: 20_000 });
    expect(ai.requests.slice(n).map((q: any) => q.body.max_tokens)).toEqual([20_000, 12_000, 4_000]);
    expect(res).toMatchObject({ status: 'failed', error: 'token_budget' });
  });
  it('a max_tokens stop at the normal per-turn cap is still truncated', async () => {
    ai.setScript([{ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'cut' }] }]);
    expect(await run()).toMatchObject({ status: 'failed', error: 'truncated' });
  });
  it('caps total read_file bytes per job: over the cap → is_error, the model can still propose', async () => {
    ai.setScript([
      { stop_reason: 'tool_use', content: [
        { type: 'tool_use', id: 'r1', name: 'read_file', input: { path: 'public/js/home.js' } },
        { type: 'tool_use', id: 'r2', name: 'read_file', input: { path: 'public/index.html' } },
      ] },
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'p1', name: 'propose_change', input: { summary: 'S', files: [{ path: 'public/js/home.js', new_content: 'y\n' }] } }] },
    ]);
    const progress: string[] = [];
    const res = await run({ maxReadBytes: 100, onProgress: async (m: string) => { progress.push(m); } });
    const results = ai.requests.at(-1).body.messages.at(-1).content;
    expect(results[0]).toMatchObject({ tool_use_id: 'r1', content: FILE });
    expect(results[1]).toMatchObject({ tool_use_id: 'r2', is_error: true, content: expect.stringMatching(/read limit/) });
    expect(progress).toEqual(['Read public/js/home.js', 'Drafted a change to 1 file']);
    expect(res.status).toBe('proposed');
  });
  it('a loop that throws midway still reports the tokens it spent (ProposalLoopError)', async () => {
    ai.setScript([readTurn('t1', undefined, { input_tokens: 1_000, output_tokens: 200 }), { status: 500 }]);
    const err = await run().catch((e) => e);
    expect(err).toBeInstanceOf(ProposalLoopError);
    expect(err.tokens).toBe(1_200);
    expect(err.cause).toBeInstanceOf(Anthropic.APIError);
  });
  it('jobs-run logs jobs_tokens in the catch path too, once, with ids and counts only', async () => {
    ai.setScript([readTurn('t1', undefined, { input_tokens: 3_000, output_tokens: 100 }), { status: 500 }]);
    const logs: unknown[][] = [];
    const errs: unknown[][] = [];
    const [origLog, origErr] = [console.log, console.error];
    console.log = (...a: unknown[]) => { logs.push(a); };
    console.error = (...a: unknown[]) => { errs.push(a); };
    let jobId = '';
    try {
      ({ jobId } = await (await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'frontend-engineer', prompt: 'x' } }), ctx())).json());
    } finally { [console.log, console.error] = [origLog, origErr]; }
    expect((await (await jobsStatus(r(`/api/jobs/${jobId}`), ctx({ id: jobId }))).json()).error).toBe('job_failed');
    expect(logs.filter((a) => a[0] === 'jobs_tokens')).toEqual([['jobs_tokens', jobId, 3_100]]);
    expect(errs.find((a) => a[0] === 'jobs_run_failed')).toEqual(['jobs_run_failed', jobId, 500]); // the cause's status, not the wrapper
    expect(JSON.stringify([logs, errs])).not.toMatch(/internal details/);
  });
  it('the background job records token_budget as a clear job error', async () => {
    const usage = { input_tokens: 200_000, output_tokens: 1_000 };
    ai.setScript([readTurn('t1', undefined, usage), readTurn('t2', undefined, usage), readTurn('t3', undefined, usage)]);
    const { jobId } = await (await jobsCreate(r('/api/jobs', { method: 'POST', body: { agent: 'frontend-engineer', prompt: 'x' } }), ctx())).json();
    const st = await (await jobsStatus(r(`/api/jobs/${jobId}`), ctx({ id: jobId }))).json();
    expect(st).toMatchObject({ status: 'failed', error: 'token_budget' });
    expect(st.progress.at(-1).msg).toBe('Stopped: the job used its token budget (400,000 tokens)');
  });
});
