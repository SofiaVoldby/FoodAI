# Skill file format (`.claude/skills/<name>/SKILL.md`)

**Source:** https://code.claude.com/docs/en/skills (read 2026-12-03). Quotes are verbatim; the rest is paraphrase.

- A skill is a folder with `SKILL.md` (YAML frontmatter + Markdown). Extra files (references, scripts) can sit next to it and be linked.
- `name`: lowercase letters, numbers and hyphens; matches the folder. Field names are lowercase-hyphen, except `when_to_use`.
- `description` (+ `when_to_use`) tells Claude when to load it; together they are truncated at **1,536 characters**. Front-load the trigger words.
- *"Keep `SKILL.md` under 500 lines."* Move detail into linked files.
- If the YAML frontmatter is invalid, the skill loads **with no fields** (so no description, and it won't trigger). Always parse it.
- `disable-model-invocation: true` → only the user can run it, and agents can't preload it via `skills:`.
- Other fields: `allowed-tools`, `model`, `effort`, `context: fork`, `agent`, `argument-hint`, `user-invocable`.

## Good skill checklist
1. Description says what + when, under ~300 chars in practice.
2. Body is facts and procedures the agent can't guess, with source links; unknowns marked ⚠️.
3. No secrets, no environment-specific absolute paths.
4. Listed in the `skills:` of every agent that needs it, and in `docs/expert-roster.md`.
