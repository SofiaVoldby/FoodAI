# FoodAI team sync checklist

**Source:** `CLAUDE.md` ("Keep the team in sync"), `docs/expert-roster.md`.

When an agent or skill is added, renamed or removed, change these **in the same proposal**:

1. `.claude/agents/<name>.md` — frontmatter valid, `skills:` resolve, "Before you answer" section present.
2. `.claude/skills/<skill>/SKILL.md` — name matches folder.
3. `docs/expert-roster.md` — roster table and skills matrix.
4. `CLAUDE.md` — team table, repo map counts (agents, skills).
5. `knowledge/<agent-name>/` — README, `docs/` with source links, `examples/` that run.
6. Reviewer: orchestrator (review pair for agent and skill files).

When `WRITE_DENY` in `netlify/functions/_lib/allowlist.ts` changes, the canonical copy is the application-security skill. Also grep `.claude/` for `public/sw.js` and `public/vendor` and update each owner's note (Kit, Milo, Sable, Basil, Nell, Quinn, Iris, Rowan). Deny globs are case-insensitive.

Then run `python3 knowledge/meta-agent/examples/01-lint-team.py`.

Remember: `.claude/**` is on the Agent Console deny list — these changes go through normal Git with human review.
