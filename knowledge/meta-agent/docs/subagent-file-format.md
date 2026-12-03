# Subagent file format (`.claude/agents/*.md`)

**Source:** https://code.claude.com/docs/en/sub-agents (read 2026-12-03). Quotes are verbatim.

## Frontmatter
- YAML frontmatter, then the system prompt as Markdown. *"Only `name` and `description` are required."*
- The opening `---` must be on **line 1**; otherwise the file is treated as having no frontmatter.
- Common fields: `name`, `description`, `tools`, `disallowedTools`, `model` (`sonnet`, `opus`, `haiku`, a full ID, or `inherit`), `permissionMode`, `skills`, `effort`, `color`, `hooks`, `memory`, `mcpServers`.
- *"Claude Code ignores a field it doesn't recognize without reporting an error."* → FoodAI's custom `personality:` (D6) is safe, but a **typo in a real field is silently ignored too**. Lint for it.

## `description`
Claude uses it to decide when to delegate. Say *what* the agent does and *when* to use it, concretely ("Use for any /api/meals work").

## `tools`
- Omit to inherit all tools; list them to restrict.
- *"If you omit `Agent` from the `tools` list entirely, the agent can't spawn any subagents with the Agent tool."* FoodAI: only `orchestrator` has `Agent`.

## `skills`
- *"The full content of each listed skill is injected into the subagent's context at startup, up to the first 32 distinct names."*
- Skills with `disable-model-invocation: true` can't be preloaded.
- Subagents don't inherit skills from the parent; list them.

## Nesting and concurrency
- Subagents can spawn subagents *"up to three layers below the main conversation"*.
- *"By default, at least 20 subagents can run at once in a session."*

## FoodAI brains (models, names, personalities)
- Model: `opus` for hard reasoning and costly mistakes, `sonnet` for strong everyday engineering and design, `haiku` for small, well-defined jobs. Full table and reasons: `docs/agent-brains.md`.
- Name and personality: `personality: "<Name>: <one line>"` in frontmatter (D6), the body opens with `You are **<Name>**, …`, and a `## Personality` section gives voice, cares, push-backs and a habit. Personality shapes tone, never rules.

## Writing the prompt
- One clear job per agent; state the outputs (FoodAI: the handoff block).
- Put rules the agent must never break in the prompt itself, not only in skills.
- Add a **Before you answer** section pointing at `knowledge/<agent-name>/`.
