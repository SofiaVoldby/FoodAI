# FoodAI team sync checklist

**Source:** `CLAUDE.md` ("Keep the team in sync"), `docs/expert-roster.md`.

When an agent or skill is added, renamed or removed, change these **in the same proposal**:

1. `.claude/agents/<name>.md` — frontmatter valid, `skills:` resolve, "Before you answer" section present.
2. `.claude/skills/<skill>/SKILL.md` — name matches folder.
3. `docs/expert-roster.md` — roster table and skills matrix.
4. `CLAUDE.md` — team table, repo map counts (agents, skills).
5. `knowledge/<agent-name>/` — README, `docs/` with source links, `examples/` that run.
6. Reviewer: orchestrator (review pair for agent and skill files).

Then run `python3 knowledge/meta-agent/examples/01-lint-team.py`.

Remember: `.claude/**` is on the Agent Console deny list — these changes go through normal Git with human review.
