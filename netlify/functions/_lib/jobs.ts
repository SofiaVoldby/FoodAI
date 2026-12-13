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
You may only change files under public/, src/, docs/ or tests/. These are refused by the server: .claude/, netlify/, netlify.toml, package*.json, scripts/, .github/, .env files, public/sw.js, public/manifest.webmanifest, supabase/, public/auth/, public/js/auth/, public/console/, public/js/console/, public/vendor/, public/css/, public/js/ui.js, public/js/app-shell.js, public/js/matching.js, any .js/.mjs/.cjs file directly in public/, tests/helpers/, vitest.config.*, _headers and _redirects.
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
  maxJobTokens?: number; // tests only; default MAX_JOB_TOKENS
  maxReadBytes?: number; // tests only; default MAX_JOB_READ_BYTES
};

export type RunResult =
  | { status: 'proposed'; proposal: Proposal; tokens: number }
  | { status: 'failed'; error: string; tokens: number };

// S1 cost caps (Argus 2026-12-12). One job = at most MAX_TURNS Claude calls, and every turn re-sends the whole
// conversation, so file reads are paid again on each later turn. Three caps bound one attempt:
//  - MAX_JOB_READ_BYTES: total read_file content returned to the model. Over it, read_file answers is_error and
//    the model can still propose with what it has.
//  - MAX_JOB_TOKENS: sum of usage over all turns (input + cache writes + cache reads + output; cache reads are
//    counted at full weight, which is conservative). Checked before every call; a turn's max_tokens is clamped to
//    what is left, so output never passes the cap and input can pass it by at most one turn.
//  - MAX_TURN_OUTPUT_TOKENS: per-turn output (thinking + text + tool input). Was 32k; 24k still fits a focused
//    multi-file proposal (files are ≤ 100 KB and changes should be small) and cuts the worst runaway turn by a quarter.
export const MAX_TURNS = 15;
export const MAX_JOB_READ_BYTES = 1_000_000;
export const MAX_JOB_TOKENS = 400_000;
export const MAX_TURN_OUTPUT_TOKENS = 24_000;
const MIN_TURN_TOKENS = 4_000; // below this a turn can't finish a proposal: stop instead of paying for a truncated one
const NUDGE_AT = 0.75; // past 75% of the budget, tell the model to wrap up

/** Sum of one response's usage. Missing fields count as 0. */
export function usageTokens(u: Partial<Anthropic.Usage> | null | undefined): number {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return n(u?.input_tokens) + n(u?.output_tokens) + n(u?.cache_creation_input_tokens) + n(u?.cache_read_input_tokens);
}

// N4 (Argus 2026-12-12): JOB_INVOKE_SECRET is the only thing standing between the internet and the background
// function, so a short one fails closed. The log line carries a code only, never the value or its length.
export const MIN_JOB_SECRET_LENGTH = 32;
export function jobInvokeSecret(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.JOB_INVOKE_SECRET;
  if (!v) return null;
  if (v.length < MIN_JOB_SECRET_LENGTH) {
    console.error('job_invoke_secret_too_short');
    return null;
  }
  return v;
}

/** Thrown when the loop throws midway (API error, GitHub read error, Blobs write error). Carries the tokens already
 * spent so the caller can still log the cost trail (Argus note). `cause` is the original error. */
export class ProposalLoopError extends Error {
  constructor(cause: unknown, readonly tokens: number) {
    super('proposal_loop_failed', { cause });
    this.name = 'ProposalLoopError';
  }
}

export async function runProposalLoop(d: RunDeps): Promise<RunResult> {
  const meter = { tokens: 0 };
  try {
    return await proposalLoop(d, meter);
  } catch (err) {
    throw new ProposalLoopError(err, meter.tokens);
  }
}

async function proposalLoop(d: RunDeps, meter: { tokens: number }): Promise<RunResult> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: d.task }];
  const maxTurns = d.maxTurns ?? MAX_TURNS;
  const tokenCap = d.maxJobTokens ?? MAX_JOB_TOKENS;
  const readCap = d.maxReadBytes ?? MAX_JOB_READ_BYTES;
  let readBytes = 0;
  const failed = (error: string): RunResult => ({ status: 'failed', error, tokens: meter.tokens });
  for (let turn = 0; turn < maxTurns; turn++) {
    if (Date.now() > d.deadline) return failed('timeout');
    const left = tokenCap - meter.tokens;
    if (left < MIN_TURN_TOKENS) return failed('token_budget');
    const maxTokens = Math.min(MAX_TURN_OUTPUT_TOKENS, left);
    const msg = await d.client.messages.stream({
      model: d.agent.modelId,
      max_tokens: maxTokens,
      system: systemBlocks(d.agent, JOB_INSTRUCTIONS),
      ...(supportsAdaptiveThinking(d.agent.modelId) ? { thinking: { type: 'adaptive' } } : {}),
      output_config: { effort: 'high' },
      tools: TOOLS,
      tool_choice: { type: 'auto' },
      messages,
    } as Anthropic.MessageStreamParams).finalMessage();

    meter.tokens += usageTokens(msg.usage);
    if (msg.stop_reason === 'refusal') return failed('agent_declined');
    // never run a truncated tool input; if the budget clamp caused the cut, say so
    if (msg.stop_reason === 'max_tokens') return failed(maxTokens < MAX_TURN_OUTPUT_TOKENS ? 'token_budget' : 'truncated');
    messages.push({ role: 'assistant', content: msg.content });
    const calls = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (calls.length === 0) return failed('no_proposal');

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
        const bytes = Buffer.byteLength(file.text);
        if (bytes > MAX_FILE_BYTES) { fail('file is over 100 KB'); continue; }
        if (readBytes + bytes > readCap) { fail('read limit for this job reached (1 MB in total); propose your change with what you have read'); continue; }
        readBytes += bytes;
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
          files.push({ path: f.path, baseBlobSha: base?.sha ?? null, newContent: f.new_content, patch, additions, deletions, isNew: !base, warnings: riskFlags(f.new_content, base?.text ?? '', f.path) });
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
    if (proposal) return { status: 'proposed', proposal, tokens: meter.tokens };
    const content: Anthropic.ContentBlockParam[] = [...results];
    if (meter.tokens >= tokenCap * NUDGE_AT) {
      content.push({ type: 'text', text: 'This job has nearly used its token budget. Call propose_change now with your best focused change, or stop.' });
    }
    messages.push({ role: 'user', content });
  }
  return failed('no_proposal');
}
