# Agent knowledge

Each agent in `.claude/agents/` has its own folder here: `knowledge/<agent-name>/`. Every agent file has a **Before you answer** section telling the agent to read its whole folder first and to prefer it over memory.

Each folder has:
- `README.md` — index of the folder;
- `docs/` — reference notes taken from the official documentation, each with its source link. Quotes are verbatim; paraphrase is marked; gaps are flagged ⚠️;
- `examples/` — two or three small, correct worked examples that show what good looks like. Every runnable one has been run.

| Agent | Main official sources | Runnable examples |
|---|---|---|
| [orchestrator](orchestrator/) | Claude Code subagents docs | plan checker (DAG, parallel waves, review pairs, QA gate) |
| [meta-agent](meta-agent/) | Claude Code subagents and skills docs | team linter for all agents and skills |
| [software-architect](software-architect/) | Netlify Functions/Blobs/headers docs, TheMealDB API, ADR practice | JSON-Schema contract and state-machine check against real fixtures |
| [mealdb-api-expert](mealdb-api-expert/) | TheMealDB API (https://www.themealdb.com/api.php) | record parser, proxy URL builder + error mapping, have/missing ranking |
| [frontend-engineer](frontend-engineer/) | WAI-ARIA APG combobox, MDN (fetch/AbortController, live regions, DOM) | combobox E2E, latest-only fetch, safe recipe render E2E |
| [pwa-mobile-expert](pwa-mobile-expert/) | MDN, web.dev (manifest, service workers, install) | manifest validator, offline service worker E2E |
| [agent-console-engineer](agent-console-engineer/) | Claude API (Messages, models, streaming, tool use), GitHub REST (contents, Git data) | streamed chat, proposal tool loop, approve → atomic commit |
| [netlify-engineer](netlify-engineer/) | Netlify docs (functions, env vars, Blobs, headers, limits) | `netlify.toml` checker, meals function, Blobs CAS daily cap |
| [security-expert](security-expert/) | OWASP cheat sheets, OWASP LLM Top 10, GitHub fine-grained PAT docs | scrypt + signed session, CSRF guard, secret-leak scan |
| [ui-designer-apple-liquid-glass](ui-designer-apple-liquid-glass/) (Sable) | Apple HIG (materials, colour, typography), WCAG 2.2 | contrast check of tokens, glass fallbacks E2E |
| [ux-designer-apple-hig](ux-designer-apple-hig/) (Wren) | Apple HIG (searching, alerts, buttons, loading, accessibility) | state-copy linter |
| [supabase-auth-engineer](supabase-auth-engineer/) (Iris) | Supabase Auth, supabase-js reference, Row Level Security, API keys, rate limits; Google sign-in and branding | RLS migration proven on a real PostgreSQL, `requireUser`/`requireRole` with real supabase-js, PKCE sign-in/reset/Google flows |
| [qa-engineer](qa-engineer/) | Playwright docs, axe-core | Vitest unit tests, search E2E with mocks, axe scans |

## Run every example

No real keys or network are used: everything runs on fixtures, local mocks or a local server.

```bash
npm i --no-save diff @anthropic-ai/sdk playwright @axe-core/playwright vitest @supabase/supabase-js
```

```bash
bash knowledge/run-examples.sh
```

Needs Node 22.18+ (runs `.mts` by type stripping), Python 3.11+ with PyYAML, Chromium for Playwright, and PostgreSQL server binaries for the RLS test. Last full run: 2026-12-03, all passed.

## Keeping it current
When an agent is added or renamed, meta-agent creates its folder here in the same change (see `meta-agent/docs/foodai-team-sync-checklist.md`) and `meta-agent/examples/01-lint-team.py` checks it exists.
