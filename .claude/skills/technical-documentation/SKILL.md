---
name: technical-documentation
description: "Keeping FoodAI docs accurate: docs/ research files, decisions.md, expert-roster.md, CLAUDE.md, citing official sources and flagging gaps. Use when behaviour, decisions or team structure change."
---
# Technical documentation

- Docs map:
  - `docs/README.md` (index), 01 recipes, 02 PWA, 03 Netlify, 04 Agent Console, 05 testing/a11y;
  - `decisions.md` (decision log);
  - `expert-roster.md` (team + skills matrix);
  - root `CLAUDE.md` (how the team works).
- Update the relevant doc in the same change as the behaviour it describes.
- Cite official sources by URL. Mark facts we observed ourselves "(observed)". Flag gaps with ⚠️. Never present guesses as facts.
- Decisions: only the project lead makes them. Add a row to `decisions.md` (ID, date, decision, what it closes, consequences) and link it from the affected doc.
- Team changes: update `expert-roster.md`, the `skills:` lists in `.claude/agents/` and `CLAUDE.md` together.
- Style: short sentences, tables for comparisons, code blocks for config.
