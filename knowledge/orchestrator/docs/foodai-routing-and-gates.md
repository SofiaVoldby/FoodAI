# FoodAI routing, reviews and gates

**Sources:** `CLAUDE.md`, `docs/expert-roster.md`, `docs/decisions.md`, `docs/05-testing-and-accessibility.md` (project files).

## Owners

| Work | Owner | Reviewer (review pairs) |
|---|---|---|
| `/api/meals/*`, TheMealDB parsing, matching | mealdb-api-expert | security-expert (function) |
| `public/` HTML/CSS/JS | frontend-engineer | Wren or Sable |
| Manifest, icons, `sw.js`, install UI | pwa-mobile-expert | Wren (install UX) / security-expert (`sw.js` caching of private routes) |
| Agent Console functions | agent-console-engineer | security-expert |
| `netlify.toml`, env, Blobs, deploys | netlify-engineer | security-expert |
| Sign-in, roles, `supabase/migrations/**`, `_lib/auth.ts`, Supabase project config (D7–D10) | supabase-auth-engineer | security-expert (auth, RLS and Supabase config) |
| Visual design, tokens | Sable (ui-designer-apple-liquid-glass) | Wren |
| Flows, copy, states | Wren (ux-designer-apple-hig) | Sable |
| Tests | qa-engineer | owner of the feature under test |
| Agents and skills | meta-agent | orchestrator |
| Architecture, contracts, ADRs | software-architect | orchestrator + affected owner |

## Handoff block (every specialist ends with it)

```
STATUS: done | blocked | needs-review
SUMMARY: 1–3 sentences
FILES: paths changed or created
TESTS: what ran and the result
RISKS / OPEN QUESTIONS: ⚠️ items
NEXT: who should act next and on what
```

## Rules every plan respects

- Agents propose, humans approve: **no agent runs `git commit`, `git push` or deploys.**
- Never handle secret values; env vars by name only.
- Decisions D1–D11 are fixed unless the human lead changes them.
- Every change gets its review pair before it counts as done.
- **QA gate last:** unit + E2E + axe + secret scan pass, or the work isn't done.
- Parallelise only tasks with no dependency between them; contract first (architect) when two specialists share an interface.
