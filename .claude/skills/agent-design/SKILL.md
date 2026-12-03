---
name: agent-design
description: "Write and improve Claude Code subagents (.claude/agents/*.md) and skills (.claude/skills/<name>/SKILL.md) for the FoodAI team. Use when creating, editing, reviewing or tuning an agent or skill."
---
# Agent & skill design

Sources: https://code.claude.com/docs/en/sub-agents · https://code.claude.com/docs/en/skills

## Subagent file (`.claude/agents/<name>.md`)
- The opening `---` must be line 1. Required fields: `name` (no `:`, doesn't start with `-`), `description` (when to delegate).
- Optional fields we use: `tools`, `model` (`opus`|`sonnet`|`haiku`|`fable`|`inherit`|full ID), `effort`, `skills` (preloaded at startup, ≤ 32), `color`.
- Field names are camelCase and must match exactly. Unknown fields are ignored silently.
- `personality:` is our custom field (decision D6). The Agent Console reads it.
- The body is the system prompt. The subagent doesn't receive the Claude Code system prompt.
- Leave `Agent` out of `tools` for specialists, so they can't spawn others and work flows through the orchestrator.

## Skill (`.claude/skills/<name>/SKILL.md`)
- Directory name = command name. Frontmatter: `name`, `description` (key use case first; with `when_to_use`, capped at 1,536 chars).
- Keep the body short and imperative. It stays in context. Under 500 lines; put detail in supporting files or `docs/`.
- `disable-model-invocation: true` skills **can't be preloaded** into subagents. Don't set it on skills listed in `skills:`.

## Rules for this repo
- Every skill in `.claude/skills/` maps to a row of the skills matrix in `docs/expert-roster.md`. Keep the roster, the `skills:` lists and CLAUDE.md in sync.
- Prompts state the role, its boundaries, inputs and outputs, and the handoff format. No vague "be helpful".
- Check frontmatter parses (`claude plugin validate .claude/agents`) before proposing.
- Tune from evidence: a failed task, review comment or test. Record why a prompt changed in the commit message.
