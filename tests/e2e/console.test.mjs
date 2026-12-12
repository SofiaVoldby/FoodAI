// E2E (real Chromium + netlify dev + mocks): server-side 401/403 for every console API, Google (PKCE) sign-in,
// super_admin console (agents list, streamed chat, proposal → server diff → Approve → commit on mock GitHub),
// role revocation taking effect on the next request, and sign-out.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import { startStack, desktopContext, phoneContext, signIn, ready, BASE } from './harness.mjs';

let stack;
const ADMIN = 'lead@example.test';
const USER = 'cook@example.test';
const H = { 'content-type': 'application/json', 'x-requested-with': 'fetch', origin: BASE, 'sec-fetch-site': 'same-origin' };

/** Scripted agent: chats answer plainly; proposal jobs read a file, then propose one change. */
function agentScript(body) {
  if (!body.tools) return { content: [{ type: 'text', text: `Hello from ${body.model}. Ready to help.` }], stop_reason: 'end_turn' };
  const results = body.messages.filter((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result')).length;
  if (results === 0) return { content: [{ type: 'tool_use', id: 'toolu_read_1', name: 'read_file', input: { path: 'docs/notes.md' } }], stop_reason: 'tool_use' };
  if (results === 1) {
    return {
      content: [{ type: 'tool_use', id: 'toolu_prop_1', name: 'propose_change', input: { summary: 'Update the notes line', files: [{ path: 'docs/notes.md', new_content: '# Notes\n\nNew line from the agent.\n' }] } }],
      stop_reason: 'tool_use',
    };
  }
  return { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' };
}

before(async () => {
  stack = await startStack();
  stack.anthropic.setScript(agentScript);
  stack.supabase.addUser({ email: ADMIN, role: 'super_admin' });
  stack.supabase.addUser({ email: USER, role: 'user' });
});
after(async () => { await stack?.stop(); });

async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, { method, headers: { ...H, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return res.status;
}

test('server enforces auth and role on every console API (401 no token, 403 user, 200 super_admin)', async () => {
  const user = stack.supabase.mint(stack.supabase.byEmail.get(USER));
  const admin = stack.supabase.mint(stack.supabase.byEmail.get(ADMIN));
  const calls = [
    ['/api/agents'],
    ['/api/agents/orchestrator/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'hi' }] } }],
    ['/api/jobs', { method: 'POST', body: { agent: 'frontend-engineer', prompt: 'change something' } }],
    ['/api/jobs/00000000-0000-4000-8000-000000000000'],
    ['/api/proposals/00000000-0000-4000-8000-000000000000'],
    ['/api/proposals/00000000-0000-4000-8000-000000000000/approve', { method: 'POST', body: {} }],
  ];
  for (const [path, opts = {}] of calls) {
    assert.equal(await api(path, opts), 401, `${path} without a token`);
    assert.equal(await api(path, { ...opts, token: 'not-a-jwt' }), 401, `${path} with a bad token`);
    assert.equal(await api(path, { ...opts, token: user }), 403, `${path} as user`);
  }
  assert.equal(await api('/api/agents', { token: admin }), 200);
  // A forged role claim in the token is ignored: the role is re-read from profiles with the user's token.
  const forged = stack.supabase.mint(stack.supabase.byEmail.get(USER), { extra: { user_metadata: { role: 'super_admin' }, app_metadata: { role: 'super_admin' } } });
  assert.equal(await api('/api/agents', { token: forged }), 403);
  // No secrets in the public config.
  const cfg = await (await fetch(`${BASE}/api/config`)).text();
  for (const name of ['sk-ant-', 'github_pat_', 'fake-job-invoke', 'fake-mealdb', 'sb_secret_', 'service_role']) assert.ok(!cfg.includes(name), name);
});

test('Continue with Google (PKCE) signs in through /auth/callback/ and strips the code from the URL', async () => {
  const context = await phoneContext(stack.browser);
  const page = await context.newPage();
  await page.goto(`${BASE}/auth/`);
  await page.locator('#google-btn:enabled').waitFor();
  await page.locator('#google-btn').click();
  await page.waitForURL((u) => u.pathname === '/' , { timeout: 20_000 });
  await ready(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.auth), 'user');
  assert.ok(stack.supabase.requests.some((r) => r.path === '/auth/v1/token' && /grant_type=pkce/.test(r.search)), 'PKCE code exchange happened');
  assert.deepEqual(context.problems, []);
  await context.close();
});

test('super_admin: Agents page lists every agent, chat streams, proposal diff → Approve commits to mock GitHub', async () => {
  const context = await desktopContext(stack.browser);
  const page = await context.newPage();
  await signIn(page, ADMIN, '/');
  const agentsLink = page.locator('[data-requires-role="super_admin"] a').first();
  await agentsLink.waitFor({ state: 'visible' });
  await agentsLink.click();
  await page.waitForURL(/\/console\/$/);
  await page.locator('#agent-list .agent-card').nth(12).waitFor();
  assert.equal(await page.locator('#agent-list .agent-card').count(), 13);
  const juno = page.locator('.agent-card[data-agent="orchestrator"]');
  assert.match(await juno.locator('h3').textContent(), /Juno/);
  assert.match(await juno.locator('.who').textContent(), /Model: opus → claude-opus-5-5/);
  assert.match(await juno.locator('.personality').textContent(), /project lead/i);
  assert.match(await juno.locator('details summary').first().textContent(), /Knowledge: knowledge\/orchestrator/);
  await page.locator('#console-app').evaluate((n) => n.querySelectorAll('details').forEach((d) => { d.open = false; }));
  const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()).violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  assert.deepEqual(violations.map((v) => v.id), [], 'axe console');
  assert.deepEqual(context.problems.filter((p) => !p.startsWith('Applying inline style')), []);
  context.problems.length = 0; // axe-core injects inline styles, which our CSP (correctly) blocks

  // Chat with Juno: uses the orchestrator's own model and system prompt, reply streams into the transcript.
  await page.getByRole('button', { name: 'Chat with Juno' }).click();
  await page.locator('#chat-input').fill('What is your role?');
  await page.locator('#chat-send').click();
  await page.locator('#transcript .bubble.assistant .text', { hasText: 'Ready to help.' }).waitFor();
  const chatReq = stack.anthropic.requests.find((r) => !r.body.tools);
  assert.equal(chatReq.body.model, 'claude-opus-5-5');
  assert.ok(JSON.stringify(chatReq.body.system).includes('Juno'), 'agent system prompt sent');
  assert.ok(JSON.stringify(chatReq.body.system).includes('knowledge/orchestrator'), 'knowledge folder sent');

  // Propose a change with Milo (frontend-engineer, sonnet).
  await page.getByRole('button', { name: 'Ask Milo to propose a change' }).click();
  await page.locator('#propose-input').fill('Update the notes line.');
  await page.locator('#propose-send').click();
  await page.locator('#proposal table.diff').waitFor({ timeout: 30_000 });
  const diffText = await page.locator('#proposal').innerText();
  assert.match(diffText, /docs\/notes\.md/);
  assert.match(diffText, /New line from the agent\./);
  assert.match(diffText, /Old line\./);
  const jobReq = stack.anthropic.requests.find((r) => r.body.tools);
  assert.equal(jobReq.body.model, 'claude-sonnet-5-5');

  const headBefore = stack.github.head();
  assert.equal(stack.github.writes().length, 0, 'nothing written before Approve');
  await page.locator('#proposal').getByRole('button', { name: 'Approve' }).click();
  await page.locator('#approve-dialog[open]').waitFor();
  assert.match(await page.locator('#approve-files').innerText(), /docs\/notes\.md/);
  await page.locator('#approve-commit').click();
  await page.locator('#proposal', { hasText: 'Netlify is deploying' }).waitFor({ timeout: 15_000 });
  assert.notEqual(stack.github.head(), headBefore, 'main moved');
  assert.equal(stack.github.file('docs/notes.md'), '# Notes\n\nNew line from the agent.\n');
  assert.match(stack.github.message(), /^agent\(frontend-engineer\): Update the notes line\n\nProposal: [0-9a-f-]{36}\nApproved-via: Agent Console$/);
  assert.doesNotMatch(stack.github.message(), /claude-/, 'no model identifiers in the commit message');
  assert.deepEqual(context.problems, []);

  // Revoking the role takes effect on the very next request (role re-read every time, D9).
  stack.supabase.setRole(ADMIN, 'user');
  const status = await page.evaluate(async () => {
    const { authFetch } = await import('/js/auth/client.js');
    return (await authFetch('/api/agents', { headers: { 'x-requested-with': 'fetch' } })).status;
  });
  assert.equal(status, 403);
  stack.supabase.setRole(ADMIN, 'super_admin');

  // Sign out: back to signed-out, console gone.
  await page.goto(`${BASE}/`);
  await ready(page);
  await page.locator('#signout-btn').click();
  await page.waitForFunction(() => document.documentElement.dataset.auth === 'signed-out');
  assert.equal(await page.locator('[data-requires-role="super_admin"]').first().isVisible(), false);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('foodai.console') || k.startsWith('foodai.saved')).length), 0);
  await context.close();
});
