# Knowledge: agent-console-engineer

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/claude-messages-models-streaming.md](docs/claude-messages-models-streaming.md) | Messages API request/response, current model IDs, thinking and effort, streaming with `finalMessage()`, `stop_reason`, errors, refusal fallbacks |
| [docs/claude-tool-use.md](docs/claude-tool-use.md) | Tool definitions, `strict`, `tool_choice` rules on Opus 5.5, the manual loop, `tool_result` / `is_error`, parallel calls |
| [docs/github-contents-and-git-data.md](docs/github-contents-and-git-data.md) | Get/update file contents, Git trees → commits → refs for an atomic multi-file commit, conflicts, headers, PAT permissions |
| [examples/01-chat-stream.mjs](examples/01-chat-stream.mjs) | Streaming chat turn → SSE for the browser, using the real SDK against a local mock of the API |
| [examples/02-proposal-tool-loop.mjs](examples/02-proposal-tool-loop.mjs) | Manual tool loop with `read_file` + `propose_change`, allow-list, server-computed diff |
| [examples/03-approve-commit.mjs](examples/03-approve-commit.mjs) | Approve → stale check → tree → commit → ref update, against a mocked GitHub API |

Run: from a folder where `@anthropic-ai/sdk` and `diff` are installed, `node examples/01-chat-stream.mjs` etc. No real API keys are used; every example starts a local mock server.
