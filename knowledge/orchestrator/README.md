# Knowledge: orchestrator

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/claude-code-subagents-for-orchestration.md](docs/claude-code-subagents-for-orchestration.md) | How subagents run (own context, summary back), parallel and chained use, nesting depth, concurrency limit, `claude --agent`, when not to delegate |
| [docs/foodai-routing-and-gates.md](docs/foodai-routing-and-gates.md) | Who owns what, review pairs, handoff format, QA gate, rules every plan must respect |
| [examples/01-feature-plan.md](examples/01-feature-plan.md) | A good plan: "pantry chips with have/missing badges" split into parallel waves |
| [examples/02-handoff-and-routing.md](examples/02-handoff-and-routing.md) | A specialist's handoff block and how the orchestrator routes it |
| [examples/03-check-plan.mjs](examples/03-check-plan.mjs) + [examples/03-plan.json](examples/03-plan.json) | Machine-checks a plan: no cycles, parallel waves valid, every change has its reviewer, QA gate last, no forbidden actions |

Run: `node examples/03-check-plan.mjs [plan.json]` (no deps). It checks the plan you pass (default `03-plan.json`; exit 1 with the errors if it fails), then always self-tests the checker on the bundled `03-plan.json`, so a different plan can't break the self-test.
