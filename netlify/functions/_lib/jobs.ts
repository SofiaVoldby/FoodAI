// Change-proposal job: manual tool loop with read_file + propose_change (docs/04 §4.3).
// Neither tool can write to GitHub. The server checks every path, computes the diff, and stores a PENDING proposal.
// tool_choice auto (forced choice is a 400 on Opus 5.5), strict tools, all tool_results in one user message.
// Owner: agent-console-engineer. Reviewer: security-expert.
import type Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'node:crypto';
import { checkFiles, checkPath, riskFlags, MAX_FILE_BYTES } from './allowlist.ts';
import { fileDiff } from './diff.ts';
import { systemBlocks } from './claude.ts';
import { supportsAdaptiveThinking } from './models.ts';
import type { AgentMeta, AgentPrompt } from './agents.ts';

export type Job = {
  id: string; agent: string; prompt: string; userId: string;
  status: 'queued' | 'running' | 'proposed' | 'failed' | 'done';
  progress: { t: string; msg: string }[]; createdAt: string; updatedAt: string; attempt: number;
  proposalId?: string; error?: string; revisesProposalId?: string | null;
};
export type ProposalFile = { path: string; baseBlobSha: string | null; newContent: string; patch: string; additions: number; deletions: number; isNew: boolean; warnings: string[] };
export type Proposal = {
  id: string; jobId: string; agent: string; summary: string; baseCommitSha: string; files: ProposalFile[]; diff: string;
  status: 'pending' | 'approved' | 'rejected' | 'stale' | 'committed'; createdAt: string; createdBy: string;
  commitSha?: string; commitUrl?: string; decidedAt?: string; decidedBy?: string;
};

export const TOOLS: Anthropic.Tool[] = [
  {
    name: 'read_file',
    description: 'Read a UTF-8 text file from the FoodAI repository at the base commit. Paths are repo-relative, e.g. public/js/home.js.',
    strict: true,
    input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
  },
  {
    name: 'propose_change',
    description: 'Submit your final change for human review. Give the FULL new content of each file (max 10 files, 100 KB each). Call it once, at the end. It does not commit anything.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['summary', 'files'],
      properties: {
        summary: { type: 'string' },
        files: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['path', 'new_content'], properties: { path: { type: 'string' }, new_content: { type: 'string' } } } },
      },
    },
  },
];

const JOB_INSTRUCTIONS = `You are running a CHANGE PROPOSAL job. Use read_file to look at the code you need, then finish by calling propose_change exactly once with the full new content of every file you change.
You may only change files under public/, src/, docs/ or tests/. These are refused by the server: .claude/, netlify/, netlify.toml, package*.json, scripts/, .github/, .env files, public/sw.js, supabase/, public/auth/, public/js/auth/, public/console/, public/js/console/, public/vendor/, _headers and _redirects.
Keep changes small and focused. A human reviews the diff and decides; nothing is committed without their Approve click.`;

export type RunDeps = {
  client: Anthropic;
  agent: AgentMeta & AgentPrompt;
  readFile: (p: string) => Promise<{ text: string; sha: string } | null>;
  baseSha: string;
  userId: string;
  jobId: string;
  task: string;
  onProgress: (msg: string) => Promise<void>;
  deadline: number; // epoch ms: stop before Netlify's 15-minute background limit
  maxTurns?: number;
};

export type RunResult = { status: 'proposed'; proposal: Proposal } | { status: 'failed'; error: string };

export async function runProposalLoop(d: RunDeps): Promise<RunResult> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: d.task }];
  const maxTurns = d.maxTurns ?? 15;
  for (let turn = 0; turn < maxTurns; turn++) {
    if (Date.now() > d.deadline) return { status: 'failed', error: 'timeout' };
    const msg = await d.client.messages.stream({
      model: d.agent.modelId,
      max_tokens: 32000,
      system: systemBlocks(d.agent, JOB_INSTRUCTIONS),
      ...(supportsAdaptiveThinking(d.agent.modelId) ? { thinking: { type: 'adaptive' } } : {}),
      output_config: { effort: 'high' },
      tools: TOOLS,
      tool_choice: { type: 'auto' },
      messages,
    } as Anthropic.MessageStreamParams).finalMessage();

    if (msg.stop_reason === 'refusal') return { status: 'failed', error: 'agent_declined' };
    if (msg.stop_reason === 'max_tokens') return { status: 'failed', error: 'truncated' }; // never run a truncated tool input
    messages.push({ role: 'assistant', content: msg.content });
    const calls = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (calls.length === 0) return { status: 'failed', error: 'no_proposal' };

    const results: Anthropic.ToolResultBlockParam[] = [];
    let proposal: Proposal | null = null;
    for (const call of calls) {
      const fail = (why: string) => results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: why });
      const input = (call.input ?? {}) as Record<string, any>;
      if (call.name === 'read_file') {
        const why = checkPath(input.path, 'read');
        if (why) { fail(why); continue; }
        const file = await d.readFile(input.path);
        if (!file) { fail('file not found at the base commit'); continue; }
        if (Buffer.byteLength(file.text) > MAX_FILE_BYTES) { fail('file is over 100 KB'); continue; }
        await d.onProgress(`Read ${input.path}`);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: file.text });
      } else if (call.name === 'propose_change') {
        if (proposal) { fail('only one proposal per job'); continue; }
        const summary = typeof input.summary === 'string' ? input.summary.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
        if (!summary) { fail('summary is required'); continue; }
        const bad = checkFiles(input.files);
        if (bad) { fail(`rejected: ${bad}`); continue; }
        const files: ProposalFile[] = [];
        const patches: string[] = [];
        for (const f of input.files as { path: string; new_content: string }[]) {
          const base = await d.readFile(f.path);
          const { patch, additions, deletions } = fileDiff(f.path, base?.text ?? null, f.new_content, d.baseSha);
          files.push({ path: f.path, baseBlobSha: base?.sha ?? null, newContent: f.new_content, patch, additions, deletions, isNew: !base, warnings: riskFlags(f.new_content, base?.text ?? '') });
          patches.push(patch);
        }
        if (files.every((f) => f.additions === 0 && f.deletions === 0)) { fail('the proposed content is identical to the current files'); continue; }
        proposal = {
          id: randomUUID(), jobId: d.jobId, agent: d.agent.name, summary, baseCommitSha: d.baseSha, files,
          diff: patches.join('\n'), status: 'pending', createdAt: new Date().toISOString(), createdBy: d.userId,
        };
        await d.onProgress(`Drafted a change to ${files.length} file${files.length === 1 ? '' : 's'}`);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: 'Proposal saved for human review. You are done.' });
      } else {
        fail(`unknown tool ${call.name}`);
      }
    }
    if (proposal) return { status: 'proposed', proposal };
    messages.push({ role: 'user', content: results });
  }
  return { status: 'failed', error: 'no_proposal' };
}
