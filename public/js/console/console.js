// Agent Console UI (logic: agent-console-engineer; screens: frontend-engineer; flow: Wren; visuals: Sable).
// Deny-listed for agents. Showing this page only to super_admins is UX: every /api/agents|jobs|proposals call is
// authorized on the server (token + role re-read on every request, D9).
import { shell } from '../app-shell.js';
import { authFetch, signInUrl, AuthRequiredError } from '../auth/client.js';
import { el, announce, focusHeading, plural } from '../ui.js';

const $ = (id) => document.getElementById(id);
const JOBS_KEY = 'foodai.console.jobs';
const chatKey = (name) => `foodai.console.chat.${name}`;
let agents = [];
let current = null;
let pollTimer = null;
let chatAbort = null;

const post = (url, body) => authFetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch', accept: 'application/json' },
  body: JSON.stringify(body ?? {}),
});
const readJson = async (res) => { try { return await res.json(); } catch { return null; } };
// Native replaceChildren() turns null into the text "null"; conditional children must be dropped first.
const setChildren = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
let committing = false; // an approve request is in flight: the dialog can't be dismissed

function pageState(title, message, actions = []) {
  $('console-app').hidden = true;
  const box = $('console-state');
  box.hidden = false;
  setChildren(box, el('h2', { text: title }), el('p', { text: message }), actions.length ? el('div', { class: 'actions' }, ...actions) : null);
  focusHeading(box.querySelector('h2'));
}

// ---------- Agents ----------
function agentCard(a) {
  const files = a.knowledge.files;
  const docs = files.filter((f) => !f.path.includes('/examples/'));
  const examples = files.filter((f) => f.path.includes('/examples/'));
  const kb = Math.round(a.knowledge.bytes / 1024);
  return el('li', {}, el('article', { class: 'agent-card', 'data-agent': a.name, 'aria-current': current?.name === a.name ? 'true' : 'false' },
    el('div', { class: 'avatar', 'aria-hidden': 'true', text: a.displayName.slice(0, 1) }),
    el('div', {},
      el('h3', {}, `${a.displayName} `, el('span', { class: 'small muted', text: `(${a.name})` })),
      el('p', { class: 'who' }, el('span', { class: 'badge badge-neutral', text: `Model: ${a.modelAlias} → ${a.modelId}` }), a.effort ? ` · effort ${a.effort}` : ''),
      el('p', { class: 'personality', text: a.personality.replace(/^[A-Z][a-z]+:\s*/, '') }),
      el('div', { class: 'row' },
        el('button', { class: 'btn btn-primary', type: 'button', 'aria-label': `Chat with ${a.displayName}`, onclick: () => selectAgent(a.name, 'chat') }, 'Chat'),
        el('button', { class: 'btn btn-outline', type: 'button', 'aria-label': `Ask ${a.displayName} to propose a change`, onclick: () => selectAgent(a.name, 'propose') }, 'Propose a Change')),
      el('details', {},
        el('summary', {}, `Knowledge: ${a.knowledge.folder} · ${plural(files.length, 'file')} · ${kb} KB`),
        el('p', { class: 'small muted', text: 'Docs are sent to the agent as context; examples are tested code in the folder.' }),
        el('ul', {}, ...docs.map((f) => el('li', { text: f.path })), ...examples.map((f) => el('li', { text: `${f.path} (example)` })))),
      el('details', {},
        el('summary', {}, `Skills: ${a.skills.length}`),
        el('ul', {}, ...a.skills.map((s) => el('li', { text: s })))),
    )));
}

function renderAgents() {
  $('agent-count').textContent = `${plural(agents.length, 'agent')} from .claude/agents`;
  $('agent-list').replaceChildren(...agents.map(agentCard));
}

function selectAgent(name, tab) {
  current = agents.find((a) => a.name === name) ?? null;
  if (!current) return;
  renderAgents();
  $('agent-panel').hidden = false;
  $('panel-title').textContent = `${current.displayName}, ${current.name}`;
  $('panel-model').textContent = `Answers with its own instructions, skills and knowledge folder on ${current.modelId}.`;
  setTab(tab);
  renderTranscript();
  focusHeading($('panel-title'));
  if (matchMedia('(max-width: 899px)').matches) $('agent-panel').scrollIntoView({ block: 'start' });
}

function setTab(tab) {
  $('tab-chat').checked = tab === 'chat';
  $('tab-propose').checked = tab === 'propose';
  $('chat-panel').hidden = tab !== 'chat';
  $('propose-panel').hidden = tab !== 'propose';
}

// ---------- Chat (SSE stream) ----------
const getChat = (name) => { try { return JSON.parse(sessionStorage.getItem(chatKey(name))) ?? []; } catch { return []; } };
const setChat = (name, msgs) => { try { sessionStorage.setItem(chatKey(name), JSON.stringify(msgs.slice(-20))); } catch { /* full */ } };

function bubble(m) {
  return el('li', { class: `bubble ${m.role}` }, el('span', { class: 'who', text: m.role === 'user' ? 'You' : current.displayName }), el('span', { class: 'text', text: m.content }));
}
function renderTranscript() {
  const msgs = getChat(current.name);
  $('transcript').replaceChildren(...msgs.map(bubble));
  $('chat-empty').hidden = msgs.length > 0;
  $('transcript').scrollTop = $('transcript').scrollHeight;
}

async function sendChat(e) {
  e.preventDefault();
  const text = $('chat-input').value.trim();
  if (!text || !current) return;
  const agent = current;
  const history = getChat(agent.name);
  // Keep alternation and ≤ 20 turns: drop an unanswered user turn, start the window on a user turn.
  if (history.at(-1)?.role === 'user') history.pop();
  let msgs = [...history, { role: 'user', content: text.slice(0, 8000) }].slice(-19);
  if (msgs[0]?.role !== 'user') msgs = msgs.slice(1);
  setChat(agent.name, msgs);
  $('chat-input').value = '';
  renderTranscript();
  const reply = { role: 'assistant', content: '' };
  const node = bubble(reply);
  $('transcript').append(node);
  const textNode = node.querySelector('.text');
  textNode.textContent = '…';
  $('chat-send').disabled = true;
  $('chat-msg').hidden = true;
  announce(`${agent.displayName} is replying…`);
  chatAbort = new AbortController();
  let notice = null;
  try {
    const res = await authFetch(`/api/agents/${encodeURIComponent(agent.name)}/chat`, {
      method: 'POST', signal: chatAbort.signal,
      headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch', accept: 'text/event-stream' },
      body: JSON.stringify({ messages: msgs }),
    });
    if (!res.ok) {
      const body = await readJson(res);
      throw Object.assign(new Error('chat'), { code: res.status === 429 ? (body?.error ?? 'rate_limited') : body?.error ?? `http_${res.status}` });
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 2);
        if (!line.startsWith('data: ')) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.text) { reply.content += ev.text; textNode.textContent = reply.content; $('transcript').scrollTop = $('transcript').scrollHeight; }
        if (ev.error) throw Object.assign(new Error('chat'), { code: ev.error });
        if (ev.done) notice = ev.notice;
      }
    }
    if (!reply.content) reply.content = notice ?? '(No reply)';
    setChat(agent.name, [...msgs, reply]);
    announce(`${agent.displayName} replied.`);
    if (notice) showChatMsg(notice, 'warn');
  } catch (err) {
    if (err instanceof AuthRequiredError) return;
    node.remove();
    const copy = {
      user_limit: 'You\'ve reached 20 messages in 10 minutes. Wait a few minutes and try again.',
      daily_limit: 'Today\'s chat budget is used up. It resets at midnight UTC.',
      rate_limited: 'Too many messages. Wait a minute and try again.',
      forbidden: 'Your account isn\'t allowed to use the Agent Console.',
      agent_unavailable: 'The agent can\'t answer right now. Try again in a moment.',
    }[err?.code] ?? (err?.name === 'AbortError' ? 'Stopped.' : 'The agent can\'t answer right now. Try again in a moment.');
    showChatMsg(copy, 'error');
  } finally {
    $('chat-send').disabled = false;
    chatAbort = null;
  }
}
function showChatMsg(text, kind) { const b = $('chat-msg'); b.hidden = false; b.className = `notice ${kind}`; b.setAttribute('role', kind === 'error' ? 'alert' : 'status'); b.textContent = text; }

// ---------- Jobs ----------
const getJobs = () => { try { return JSON.parse(localStorage.getItem(JOBS_KEY)) ?? []; } catch { return []; } };
const rememberJob = (job) => { try { localStorage.setItem(JOBS_KEY, JSON.stringify([job, ...getJobs().filter((j) => j.id !== job.id)].slice(0, 10))); } catch { /* full */ } };

function renderRecentJobs() {
  const jobs = getJobs();
  $('recent-jobs-section').hidden = jobs.length === 0;
  $('recent-jobs').replaceChildren(...jobs.map((j) => el('li', {}, el('button', { class: 'btn btn-plain', type: 'button', onclick: () => watchJob(j.id) },
    `${j.agent}: ${j.prompt.slice(0, 60)}${j.prompt.length > 60 ? '…' : ''}`))));
}

async function startJob({ prompt, agent, revisesProposalId = null }) {
  const res = await post('/api/jobs', { agent, prompt, revisesProposalId });
  const body = await readJson(res);
  if (res.status !== 202) {
    const copy = { user_limit: 'You can start 3 jobs every 10 minutes. Wait a few minutes.', daily_limit: 'Today\'s job budget is used up.', jobs_unavailable: 'Jobs aren\'t configured on this site yet (missing server settings).', bad_request: 'Check the request text.' }[body?.error] ?? 'The job couldn\'t start. Try again.';
    throw Object.assign(new Error(copy), { copy });
  }
  rememberJob({ id: body.jobId, agent, prompt, at: Date.now() });
  renderRecentJobs();
  return body.jobId;
}

async function onPropose(e) {
  e.preventDefault();
  const prompt = $('propose-input').value.trim();
  if (!prompt || !current) { $('propose-input').focus(); return; }
  $('propose-send').disabled = true;
  try {
    const jobId = await startJob({ prompt, agent: current.name });
    $('propose-input').value = '';
    watchJob(jobId);
  } catch (err) {
    if (!(err instanceof AuthRequiredError)) jobMsg(err.copy ?? 'The job couldn\'t start. Try again.', 'error');
  } finally {
    $('propose-send').disabled = false;
  }
}

function jobMsg(text, kind = 'error') { const b = $('job-msg'); b.hidden = !text; b.className = `notice ${kind}`; b.setAttribute('role', kind === 'error' ? 'alert' : 'status'); b.textContent = text ?? ''; }

function watchJob(jobId) {
  clearTimeout(pollTimer);
  const started = Date.now();
  const seen = new Set();
  $('job-card').hidden = false;
  $('proposal').hidden = true;
  $('job-title').textContent = 'Working on it';
  $('job-progress').replaceChildren();
  jobMsg(null);
  focusHeading($('job-title'));
  const tick = async () => {
    let job;
    try {
      const res = await authFetch(`/api/jobs/${jobId}`, { headers: { accept: 'application/json' } });
      job = await readJson(res);
      if (!res.ok) throw new Error(job?.error ?? 'x');
    } catch (err) {
      if (err instanceof AuthRequiredError) return;
      if (Date.now() - started < 16 * 60_000) pollTimer = setTimeout(tick, 5000);
      return;
    }
    $('job-title').textContent = `${job.agent}: ${{ queued: 'queued', running: 'working', proposed: 'proposal ready', failed: 'stopped', done: 'done' }[job.status] ?? job.status}`;
    for (const p of job.progress) {
      const k = `${p.t}|${p.msg}`;
      if (seen.has(k)) continue;
      seen.add(k);
      $('job-progress').append(el('li', { text: p.msg }));
      announce(p.msg);
    }
    if (job.status === 'proposed' && job.proposalId) { loadProposal(job.proposalId); return; }
    if (job.status === 'failed') {
      const copy = { agent_declined: 'The agent declined this request. Rephrase it or choose another agent.', timeout: 'The job ran out of time.', no_proposal: 'The agent finished without proposing a change.', github_unavailable: 'GitHub isn\'t configured on this site.' }[job.error] ?? 'The job stopped because of an error.';
      jobMsg(copy, 'error');
      return;
    }
    const elapsed = Date.now() - started;
    if (elapsed > 16 * 60_000) { jobMsg('The job is taking too long. Check again later from Recent jobs.', 'warn'); return; }
    pollTimer = setTimeout(tick, elapsed < 30_000 ? 2000 : 5000);
  };
  tick();
}

// ---------- Proposal + diff ----------
function diffTable(patch) {
  const rows = [];
  let oldN = 0;
  let newN = 0;
  for (const line of patch.split('\n')) {
    if (/^(Index:|===|---|\+\+\+|\\ No newline)/.test(line)) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) { oldN = +hunk[1]; newN = +hunk[2]; rows.push(el('tr', { class: 'hunk' }, el('td', { colspan: '4', text: line }))); continue; }
    if (line.startsWith('+')) rows.push(el('tr', { class: 'add' }, el('td', { class: 'num' }), el('td', { class: 'num', text: newN++ }), el('td', { class: 'kind', text: '+ added' }), el('td', { text: line.slice(1) })));
    else if (line.startsWith('-')) rows.push(el('tr', { class: 'del' }, el('td', { class: 'num', text: oldN++ }), el('td', { class: 'num' }), el('td', { class: 'kind', text: '− removed' }), el('td', { text: line.slice(1) })));
    else if (line.startsWith(' ')) rows.push(el('tr', {}, el('td', { class: 'num', text: oldN++ }), el('td', { class: 'num', text: newN++ }), el('td', { class: 'kind', text: 'unchanged' }), el('td', { text: line.slice(1) })));
  }
  return el('div', { class: 'diff-wrap', tabindex: '0', role: 'region', 'aria-label': 'Proposed changes (scrollable)' }, el('table', { class: 'diff' },
    el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Old line' }), el('th', { scope: 'col', text: 'New line' }), el('th', { scope: 'col', text: 'Change' }), el('th', { scope: 'col', text: 'Code' }))),
    el('tbody', {}, ...rows)));
}

let proposal = null;
async function loadProposal(id) {
  const res = await authFetch(`/api/proposals/${id}`, { headers: { accept: 'application/json' } });
  const p = await readJson(res);
  if (!res.ok) { jobMsg('The proposal couldn\'t load. Try again.', 'error'); return; }
  proposal = p;
  renderProposal();
}

function renderProposal() {
  const p = proposal;
  const box = $('proposal');
  box.hidden = false;
  const warnings = p.files.flatMap((f) => f.warnings.map((w) => `${f.path}: ${w}`));
  const pending = p.status === 'pending';
  setChildren(box,
    el('h3', { id: 'proposal-title', text: p.summary }),
    el('p', { class: 'small muted' }, `Proposed by ${p.agent} · base commit `, el('code', { text: p.baseCommitSha.slice(0, 7) }), ` · ${plural(p.files.length, 'file')} · status: `, el('strong', { text: p.status })),
    el('p', { class: 'small muted', text: 'The server computed this diff from the base commit. What you see is exactly what will be committed.' }),
    warnings.length ? el('div', { class: 'notice warn', role: 'note' }, el('div', {}, el('strong', { text: 'Check these carefully before approving:' }), el('ul', {}, ...warnings.map((w) => el('li', { text: w }))))) : null,
    ...p.files.flatMap((f) => [
      el('div', { class: 'file-head' }, el('code', { text: f.path }), el('span', { class: 'small' },
        el('span', { class: 'badge badge-have', text: `+${f.additions}` }), ' ', el('span', { class: 'badge badge-missing', text: `−${f.deletions}` }), f.isNew ? ' new file' : '')),
      diffTable(f.patch ?? ''),
    ]),
    p.status === 'committed' ? el('p', { class: 'notice ok', role: 'status' }, `Committed ${p.commitSha.slice(0, 7)}. Netlify is deploying. `, el('a', { href: p.commitUrl, rel: 'noopener noreferrer', target: '_blank' }, 'View the commit on GitHub')) : null,
    p.status === 'stale' ? el('div', { class: 'notice warn', role: 'alert' }, el('div', {}, el('strong', { text: 'This proposal is out of date. ' }), 'Someone changed these files after the agent read them.')) : null,
    el('div', { id: 'revise-box', hidden: true },
      el('label', { for: 'revise-input', text: 'What should the agent change?' }),
      el('textarea', { id: 'revise-input', maxlength: '8000' }),
      el('div', { class: 'decision' }, el('button', { class: 'btn btn-primary', type: 'button', id: 'revise-send', onclick: sendRevision }, 'Send to Agent'))),
    el('div', { class: 'decision' },
      (pending || p.status === 'stale' || p.status === 'rejected') ? el('button', { class: 'btn btn-outline', type: 'button', id: 'revise-btn', onclick: () => { $('revise-box').hidden = false; $('revise-input').focus(); } }, 'Ask Agent to Revise') : null,
      pending ? el('button', { class: 'btn btn-outline', type: 'button', id: 'reject-btn', onclick: reject }, 'Reject') : null,
      pending ? el('button', { class: 'btn btn-primary', type: 'button', id: 'approve-btn', onclick: openApprove }, 'Approve') : null),
  );
  focusHeading($('proposal-title'));
}

async function sendRevision() {
  const feedback = $('revise-input').value.trim();
  if (!feedback) { $('revise-input').focus(); return; }
  try {
    const jobId = await startJob({ prompt: feedback, agent: proposal.agent, revisesProposalId: proposal.id });
    watchJob(jobId);
  } catch (err) { if (!(err instanceof AuthRequiredError)) jobMsg(err.copy ?? 'The job couldn\'t start.', 'error'); }
}

async function reject() {
  const res = await post(`/api/proposals/${proposal.id}/reject`);
  const body = await readJson(res);
  if (res.ok) { proposal = body; renderProposal(); announce('Proposal rejected. Nothing was committed.'); }
  else jobMsg('The proposal couldn\'t be rejected. Reload and try again.', 'error');
}

function openApprove() {
  const dlg = $('approve-dialog');
  $('approve-title').textContent = `Commit ${plural(proposal.files.length, 'file')} to main?`;
  $('approve-files').replaceChildren(...proposal.files.map((f) => el('li', {}, el('code', { text: f.path }))));
  $('approve-error').hidden = true;
  $('approve-commit').disabled = false;
  $('approve-cancel').disabled = false;
  $('approve-commit').replaceChildren('Commit');
  dlg.showModal();
  $('approve-cancel').focus(); // no default button: Return must not commit by reflex (HIG)
}

async function commit() {
  const dlg = $('approve-dialog');
  if (committing) return;
  committing = true;
  try { await commitOnce(dlg); } finally { committing = false; }
}

async function commitOnce(dlg) {
  $('approve-commit').disabled = true;
  $('approve-cancel').disabled = true;
  $('approve-commit').replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Committing…');
  announce('Committing…');
  const res = await post(`/api/proposals/${proposal.id}/approve`).catch(() => null);
  const body = res ? await readJson(res) : null;
  if (res?.ok) {
    proposal = body;
    dlg.close();
    renderProposal();
    announce(`Committed ${body.commitSha.slice(0, 7)}. Netlify is deploying.`);
    return;
  }
  if (res?.status === 409 && body?.error === 'stale') {
    dlg.close();
    proposal = body.proposal ?? { ...proposal, status: 'stale' };
    renderProposal();
    announce('This proposal is out of date.');
    return;
  }
  if (!dlg.open) dlg.showModal(); // keep the failure visible even if the browser dismissed the dialog anyway
  const copy = { github_unavailable: 'GitHub isn\'t configured on this site.', github_error: 'GitHub didn\'t accept the commit. Nothing changed. Try again.', path_not_allowed: 'This proposal touches a file agents may not change. It can\'t be committed.', forbidden: 'Your account can\'t approve changes.', not_pending: 'This proposal was already decided.' }[body?.error] ?? 'The commit failed. Nothing changed. Try again.';
  $('approve-error').hidden = false;
  $('approve-error').textContent = copy;
  $('approve-commit').disabled = false;
  $('approve-cancel').disabled = false;
  $('approve-commit').replaceChildren('Commit');
}

async function init() {
  $('chat-form').addEventListener('submit', sendChat);
  $('chat-clear').addEventListener('click', () => { if (current) { setChat(current.name, []); renderTranscript(); announce('Chat cleared.'); } });
  $('propose-form').addEventListener('submit', onPropose);
  $('tab-chat').addEventListener('change', () => setTab('chat'));
  $('tab-propose').addEventListener('change', () => setTab('propose'));
  $('approve-commit').addEventListener('click', commit);
  $('approve-cancel').addEventListener('click', () => { if (!committing) $('approve-dialog').close(); });
  // Esc fires `cancel`: block it while the commit is in flight, so the outcome always shows in the dialog.
  $('approve-dialog').addEventListener('cancel', (e) => { if (committing) e.preventDefault(); });
  // Chromium's CloseWatcher lets a repeated Esc skip `cancel`; stop the key itself while committing.
  $('approve-dialog').addEventListener('keydown', (e) => { if (committing && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } });
  $('approve-dialog').addEventListener('close', () => $('approve-btn')?.focus());

  const state = await shell;
  if (!state.session) { pageState('Sign in to use the Agent Console', 'The Agents page is for the project\'s admins.', [el('a', { class: 'btn btn-primary', href: signInUrl('/console/') }, 'Sign In')]); return; }
  if (state.role !== 'super_admin') { pageState('This page is for admins', 'Your account can find recipes, but only super admins can use the Agent Console.', [el('a', { class: 'btn btn-primary', href: '/' }, 'Find Recipes')]); return; }
  let res;
  try { res = await authFetch('/api/agents', { headers: { accept: 'application/json' } }); } catch (err) { if (!(err instanceof AuthRequiredError)) pageState('The console can\'t load', 'Check your connection and try again.'); return; }
  if (res.status === 404) { pageState('The console runs on the production site only', 'Agent Console APIs are switched off on Deploy Previews and branch deploys.'); return; }
  if (res.status === 403) { pageState('This page is for admins', 'Your account isn\'t allowed to use the Agent Console.'); return; }
  if (!res.ok) { pageState('The console can\'t load', 'The server didn\'t answer. Try again in a moment.'); return; }
  agents = (await res.json()).agents;
  $('console-state').hidden = true;
  $('console-app').hidden = false;
  renderAgents();
  renderRecentJobs();
  announce(`${plural(agents.length, 'agent')} loaded.`);
}

init();
