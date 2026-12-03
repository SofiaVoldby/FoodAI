// Worked example 1: one streaming chat turn, relayed to the browser as SSE.
// Shape of netlify/functions/agent-chat.mts (docs/04 §4.3), minus auth (see security-expert).
// SDK patterns: client.messages.stream(...) + finalMessage(); check stop_reason.
// Run: node 01-chat-stream.mjs   (needs @anthropic-ai/sdk; uses a local mock, no key)
import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import { startMockAnthropic } from './_mock-anthropic.mjs';

const MODEL_IDS = { opus: 'claude-opus-5-5', inherit: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' };
const STOP_MESSAGES = {
  max_tokens: 'Response was cut off. Ask the agent to continue.',
  refusal: 'The agent declined this request.',
};

export function validateChat(body) {
  const msgs = body?.messages;
  if (!Array.isArray(msgs) || msgs.length === 0 || msgs.length > 20) return null;
  for (const [i, m] of msgs.entries()) {
    if (m.role !== (i % 2 === 0 ? 'user' : 'assistant')) return null;   // alternate, start with user
    if (typeof m.content !== 'string' || m.content.length === 0 || m.content.length > 8000) return null;
  }
  return msgs.at(-1).role === 'user' ? msgs : null;                      // no assistant prefill (400 on Opus 5.5)
}

export async function chatHandler(req, { client, agent }) {
  const messages = validateChat(await req.json().catch(() => null));
  if (!messages) return Response.json({ error: 'bad_request' }, { status: 400 });

  const stream = client.messages.stream({
    model: MODEL_IDS[agent.model] ?? MODEL_IDS.opus,
    max_tokens: 4000,                       // keeps a turn inside Netlify's 60 s
    system: agent.systemPrompt,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low' },       // Opus 5.5 defaults to medium; chat wants low
    messages,
  });
  const enc = new TextEncoder();
  const sse = (obj) => enc.encode(`data: ${JSON.stringify(obj)}\n\n`);
  const body = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of stream) {
          if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') controller.enqueue(sse({ text: ev.delta.text }));
        }
        const final = await stream.finalMessage();
        controller.enqueue(sse({ done: true, stop_reason: final.stop_reason, notice: STOP_MESSAGES[final.stop_reason] ?? null }));
      } catch (err) {
        console.error('agent_chat_failed', err?.status ?? err?.name);  // log the kind, never the body
        controller.enqueue(sse({ error: 'agent_unavailable' }));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
}

// ---- Proof ----
const mock = await startMockAnthropic([
  { content: [{ type: 'text', text: 'Hello! I own the /api/meals proxy.' }], stop_reason: 'end_turn' },
  { content: [{ type: 'text', text: 'Partial answer' }], stop_reason: 'max_tokens' },
]);
const client = new Anthropic({ apiKey: 'test-not-a-real-key', baseURL: mock.baseURL, timeout: 50_000, maxRetries: 1 });
const agent = { model: 'sonnet', systemPrompt: 'You are mealdb-api-expert.' };
const post = (body) => new Request('http://local/api/agents/mealdb-api-expert/chat', { method: 'POST', body: JSON.stringify(body) });
try {
  let res = await chatHandler(post({ messages: [{ role: 'user', content: 'Who are you?' }] }), { client, agent });
  const events = (await res.text()).trim().split('\n\n').map((l) => JSON.parse(l.slice(6)));
  assert.equal(events.filter((e) => e.text).map((e) => e.text).join(''), 'Hello! I own the /api/meals proxy.');
  assert.deepEqual(events.at(-1), { done: true, stop_reason: 'end_turn', notice: null });
  const sent = mock.requests[0].body;
  assert.equal(sent.model, 'claude-sonnet-5-5');
  assert.equal(sent.stream, true);
  assert.deepEqual(sent.output_config, { effort: 'low' });
  assert.equal(sent.system, 'You are mealdb-api-expert.');

  res = await chatHandler(post({ messages: [{ role: 'user', content: 'Long one' }] }), { client, agent });
  const last = (await res.text()).trim().split('\n\n').map((l) => JSON.parse(l.slice(6))).at(-1);
  assert.equal(last.notice, 'Response was cut off. Ask the agent to continue.');

  res = await chatHandler(post({ messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'prefill' }] }), { client, agent });
  assert.equal(res.status, 400, 'assistant prefill rejected before calling the API');
  assert.equal(mock.requests.length, 2);
  console.log('OK streamed', events.length - 1, 'text deltas as SSE; stop_reason surfaced; prefill rejected');
} finally {
  mock.close();
}
