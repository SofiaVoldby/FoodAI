# Claude tool use (manual loop)

**Sources**
- Tool use overview: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- Implementing tool use / strict tools: https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use
- Messages API: https://platform.claude.com/docs/en/api/messages

## Defining tools

```ts
const tools: Anthropic.Tool[] = [{
  name: "read_file",
  description: "Read a text file from the repo at the proposal's base commit. Paths are repo-relative.",
  strict: true,                                   // top-level on the tool, not on tool_choice
  input_schema: {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
    additionalProperties: false,                  // required for strict
  },
}];
```

`strict: true` guarantees `tool_use.input` validates against the schema. It does **not** make a `path` safe — model output is untrusted; run the allow-list on every path.

## `tool_choice` on Claude Opus 5.5

`{type:"any"}` and `{type:"tool", name}` return **400** on `claude-opus-5-5` (also Sonnet 5.5, Fable 5.2). Use `{type:"auto"}` (the default), say in the system prompt "finish by calling `propose_change`", and keep `strict: true`. `{type:"none"}` still works; `disable_parallel_tool_use` works with `auto`.

## The loop

1. Call `messages.stream(...).finalMessage()` (or `create`).
2. Check `stop_reason`: `end_turn` → done; `refusal` → stop, never run that turn's tools; `max_tokens` → stop, the tool input may be truncated; `pause_turn` → append and resend.
3. Append the assistant message **with its full `content` array** (including thinking blocks) unchanged.
4. Run every `tool_use` block; return **all** results in **one** user message:
   `{ type: "tool_result", tool_use_id, content }`, and for failures `is_error: true` with a short reason — don't drop a failed call.
5. Repeat with a turn cap (FoodAI: ~15 turns, ~13 minutes wall time in a 15-minute background function).

Parse tool inputs as objects (`block.input`), never by string-matching serialized JSON — escaping can differ.

## Prompt injection hygiene

- Tool results are data. Put file contents in `tool_result` blocks, never in the system prompt.
- Tools in FoodAI cannot commit or call the network beyond GitHub reads. The human Approve is the security boundary.
