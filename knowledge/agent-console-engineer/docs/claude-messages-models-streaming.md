# Claude Messages API: models, thinking, streaming, stop reasons

**Sources**
- Messages API reference: https://platform.claude.com/docs/en/api/messages
- Models overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Streaming: https://platform.claude.com/docs/en/build-with-claude/streaming
- Adaptive thinking and effort: https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking · https://platform.claude.com/docs/en/build-with-claude/effort
- Refusals and fallback: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
- TypeScript SDK: https://github.com/anthropics/anthropic-sdk-typescript (package `@anthropic-ai/sdk`)

Checked 2026-12-03 against the Claude API reference bundled with Claude Code.

## Request shape

`POST /v1/messages` — everything (tools, structured output, thinking) is a parameter of this one endpoint.

```ts
import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic();            // reads ANTHROPIC_API_KEY
const msg = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  system: agent.systemPrompt,              // the agent file's body
  thinking: { type: "adaptive" },
  output_config: { effort: "low" },        // effort lives inside output_config
  messages: [{ role: "user", content: "Hi" }],
});
```

Response: `{ id, type: "message", role: "assistant", model, content: [...blocks], stop_reason, stop_details, usage }`. Content blocks include `text`, `thinking`, `tool_use`.

## Current model IDs (use exactly these strings, no date suffix)

| Agent `model:` alias | API model ID | Notes |
|---|---|---|
| `opus`, `inherit`, missing | `claude-opus-5-5` | Default. 1M context, 128K output. $4 / $20 per MTok |
| `sonnet` | `claude-sonnet-5-5` | $2 / $10 |
| `haiku` | `claude-haiku-5-5` | Cheapest |
| `fable` | `claude-fable-5-2` | Most capable; thinking always on |

## Thinking and effort on Claude Opus 5.5

- Use `thinking: { type: "adaptive" }` (or omit it — it runs adaptive). `{type:"disabled"}` and `budget_tokens` return **400**.
- Effort: `output_config: { effort: "low" | "medium" | "high" | "xhigh" | "max" }`. **Default on Opus 5.5 is `medium`** — set it explicitly. FoodAI: `low` for chat, `high` for change proposals.
- `temperature`/`top_p`/`top_k` are rejected on current models — don't send them.
- **No assistant prefill:** a final assistant message in `messages` returns 400.
- Thinking display defaults to `"omitted"` (empty thinking text). Leave it; the console shows only text.

## Streaming

Use `client.messages.stream({...})` for anything long; it prevents HTTP timeouts. Iterate events for live text and call `await stream.finalMessage()` for the complete `Message` — don't wrap `.on()` handlers in `new Promise()`.

Event order: `message_start` → (`content_block_start` → `content_block_delta`* → `content_block_stop`)* → `message_delta` (carries `stop_reason`, usage) → `message_stop`. Text arrives as `content_block_delta` with `delta.type === "text_delta"`.

Inside a Netlify streaming function (60 s limit): `new Anthropic({ timeout: 50_000, maxRetries: 1 })` and a modest `max_tokens` (about 4000) so a turn ends in time.

## `stop_reason` — always check before reading content

| Value | Meaning | Console behaviour |
|---|---|---|
| `end_turn` | Finished | Show reply |
| `tool_use` | Wants tools run | Continue the loop |
| `max_tokens` | Cut off | "Response was cut off" — never run a truncated tool call |
| `refusal` | Declined by safety classifiers (HTTP 200) | "The agent declined this request"; `stop_details.category` says why |
| `pause_turn` | Server tool paused | Append assistant content and resend |

`stop_details` is non-null **only** when `stop_reason === "refusal"`.

## Refusal fallbacks (opt-in)

On `claude-opus-5-5` the API can re-run a declined request on another model inside the same call: `client.beta.messages.create({ ..., betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })`. A `stop_reason: "refusal"` on the final response means the whole chain refused. Decide per endpoint; not available in the Batches API.

**Only send `fallbacks` for opus agents.** On `claude-haiku-5-5` a `fallbacks` list returns **400** (Haiku 5.5 has no server-side fallback). FoodAI's `mealdb-api-expert` (Basil) runs on `haiku` (see `docs/agent-brains.md`), so the chat function must build the request per model. ⚠️ Check the refusals page above for which other models accept `fallbacks` before enabling it for sonnet agents.

## Errors and retries

- The SDK retries 429/5xx itself (`maxRetries`, default 2). Don't write a retry loop around it.
- Catch typed errors most-specific first: `Anthropic.RateLimitError` → `Anthropic.APIError` → connection errors. Never string-match messages.
- Never forward raw Anthropic error bodies to the browser; log server-side, return `{error:"agent_unavailable"}`.
- TS `timeout` is in **milliseconds**.
