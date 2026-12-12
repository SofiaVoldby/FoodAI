// POST /api/agents/:name/chat : streamed chat with one agent, using ITS system prompt, skills, knowledge folder
// and model. super_admin only, Origin guard, rate-limit rule 2 of 2 (D4), per-user + daily Blobs caps.
// Owner: agent-console-engineer. Reviewer: security-expert.
import type Anthropic from '@anthropic-ai/sdk';
import { requireRole } from './_lib/auth.ts';
import { consoleHidden, errorResponse, methodNotAllowed, originGuard, readJson, SECURITY_HEADERS, type Ctx } from './_lib/http.ts';
import { getAgent } from './_lib/agents.ts';
import { makeClient, systemBlocks } from './_lib/claude.ts';
import { supportsAdaptiveThinking } from './_lib/models.ts';
import { takeBudget } from './_lib/usage.ts';

const STOP_NOTICES: Record<string, string> = {
  max_tokens: 'The reply was cut off. Ask the agent to continue.',
  refusal: 'The agent declined this request.',
};

export function validateChat(body: Record<string, unknown> | undefined) {
  const msgs = body?.messages;
  if (!Array.isArray(msgs) || msgs.length === 0 || msgs.length > 20) return null;
  for (const [i, m] of msgs.entries()) {
    if (!m || typeof m !== 'object' || m.role !== (i % 2 === 0 ? 'user' : 'assistant')) return null;
    if (typeof m.content !== 'string' || m.content.length === 0 || m.content.length > 8000) return null;
  }
  return msgs.at(-1).role === 'user' ? (msgs as { role: 'user' | 'assistant'; content: string }[]) : null; // no prefill
}

export function makeHandler(clientFactory: (deployContext?: string) => Anthropic = (c) => makeClient({ timeout: 50_000, maxRetries: 1 }, c)) {
  return async (req: Request, context: Ctx): Promise<Response> => {
    const hidden = consoleHidden(context);
    if (hidden) return hidden;
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    const csrf = originGuard(req);
    if (csrf) return csrf;
    const auth = await requireRole(req, 'super_admin');
    if (!auth.ok) return auth.response;

    const agent = getAgent(context?.params?.name);
    if (!agent) return errorResponse(404, 'unknown_agent');
    const messages = validateChat(await readJson(req, 200_000));
    if (!messages) return errorResponse(400, 'bad_request');
    if (!process.env.ANTHROPIC_API_KEY) return errorResponse(503, 'agent_unavailable');
    const budget = await takeBudget('chats', auth.userId);
    if (!budget.ok) return errorResponse(429, budget.reason);

    const client = clientFactory(context?.deploy?.context);
    const enc = new TextEncoder();
    const sse = (o: unknown) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
    const body = new ReadableStream({
      async start(controller) {
        try {
          const stream = client.messages.stream({
            model: agent.modelId,
            max_tokens: 4000, // keeps one turn inside Netlify's 60 s streaming limit
            system: systemBlocks(agent),
            ...(supportsAdaptiveThinking(agent.modelId) ? { thinking: { type: 'adaptive' } } : {}),
            output_config: { effort: 'low' },
            messages,
          } as Anthropic.MessageStreamParams);
          for await (const ev of stream) {
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') controller.enqueue(sse({ text: ev.delta.text }));
          }
          const final = await stream.finalMessage();
          controller.enqueue(sse({ done: true, stop_reason: final.stop_reason, notice: STOP_NOTICES[final.stop_reason ?? ''] ?? null, model: agent.modelId }));
        } catch (err) {
          console.error('agent_chat_failed', agent.name, (err as { status?: number })?.status ?? (err as Error)?.name); // never the body
          controller.enqueue(sse({ error: 'agent_unavailable' }));
        } finally {
          controller.close();
        }
      },
    });
    // N3: same headers as every JSON response (nosniff, CSP default-src 'none', no-referrer). The console reads this
    // stream with fetch(), which a response CSP doesn't restrict; it only stops the stream rendering as a document.
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS },
    });
  };
}

export default makeHandler();

export const config = {
  path: '/api/agents/:name/chat',
  method: ['POST', 'GET'],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
