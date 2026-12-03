# Knowledge: meta-agent

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/subagent-file-format.md](docs/subagent-file-format.md) | Subagent frontmatter fields, `skills:` preloading, tools, nesting, gotchas |
| [docs/skill-file-format.md](docs/skill-file-format.md) | SKILL.md fields, description budget, size, invalid YAML behaviour |
| [docs/foodai-team-sync-checklist.md](docs/foodai-team-sync-checklist.md) | What must change together when the team changes |
| [examples/good-agent/recipe-tester.md](examples/good-agent/recipe-tester.md) | A small, well-formed agent file (illustrative — not installed) |
| [examples/good-skill/SKILL.md](examples/good-skill/SKILL.md) | A small, well-formed skill (illustrative — not installed) |
| [examples/01-lint-team.py](examples/01-lint-team.py) | Lints every agent and skill: YAML parses, required fields, `skills:` resolve, no unknown tools, ≤32 preloaded skills, roster in sync, knowledge folder present |

Run: `python3 knowledge/meta-agent/examples/01-lint-team.py` from the repo root (needs PyYAML). Also run `claude plugin validate .claude/agents` (passes today).
