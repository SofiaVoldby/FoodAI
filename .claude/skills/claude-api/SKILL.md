---
name: claude-api
description: "Calling the Claude API from FoodAI Netlify Functions: @anthropic-ai/sdk, models, streaming chat, tool-use loops, stop reasons and errors. Use when writing agent-chat, jobs-run or anything that calls Claude."
---
# Claude API (Messages, streaming, tool use)

Sources: https://platform.claude.com/docs/en/api/messages · /build-with-claude/streaming · /agents-and-tools/tool-use/overview (docs/04 §4.3)

- SDK `@anthropic-ai/sdk`. `new Anthropic({ timeout, maxRetries })` reads `ANTHROPIC_API_KEY`.
- Model IDs (use exactly, no date suffix): `claude-opus-5-5` (default), `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`. Agent aliases `opus`/`sonnet`/`haiku`/`fable`/`inherit` map to these.
- `thinking: { type: "adaptive" }`. Opus 5.5 can't disable thinking, and its default effort is `medium`, so set `output_config: { effort }` explicitly (`low` for chat, `high` for proposals).
- **Chat** (streaming function, ≤ 60 s): `client.messages.stream({...})`, forward `text_delta` as SSE, `max_tokens` ≈ 4000, client timeout 50 s.
- **Proposals** (background, ≤ 15 min): manual tool loop with `read_file` and `propose_change`, `strict: true` tools, `tool_choice: {type:"auto"}`. **Forced `any`/`tool` returns a 400 on Opus 5.5.** Stream each turn and use `.finalMessage()`. Cap at about 15 turns and about 13 min.
- Append `response.content` to history unchanged. Return all `tool_result` blocks in one user message, using `is_error: true` for failures.
- Check `stop_reason`: `max_tokens` → tell the user it was cut off; `refusal` → "agent declined". Optional: server-side `fallbacks` (beta `server-side-fallback-2026-07-01`).
- No assistant prefill (400). Parse tool input with `JSON.parse` and validate it against the schema.
- Errors: catch the SDK's typed errors (rate limit → "busy"; connection → retryable). Never forward raw error bodies.
