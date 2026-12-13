# FoodAI: What Can I Cook?

A mobile-friendly **PWA on Netlify**. Users enter an ingredient they have, browse matching recipes from **TheMealDB**, and open a recipe to see ingredients, measures and instructions. They can also search by meal name or browse by category. Users sign in with Supabase Auth (email + password or Google). An **Agent Console**, open to `super_admin`s only, lets the team chat with the project's agents and approve agent-proposed code changes.

## Fixed decisions (see `docs/decisions.md`)

- **D1:** The app has a static front end plus Netlify Functions for the Claude, GitHub and TheMealDB calls. **No other servers.** State lives in Netlify Blobs.
- **D2:** TheMealDB is the only recipe data source.
- **D3:** Approve in the Agent Console commits **straight to `main`**, which triggers a Netlify deploy.
- **D4:** We use the Netlify **Free** plan. That gives us 2 code-based rate-limit rules and no env var scopes.
- **D5:** GitHub access uses a **fine-grained PAT** limited to `sofiavoldby/foodai`, with Contents read/write.
- **D6:** Agents carry a custom `personality:` frontmatter field, which the Agent Console displays.
- **D7:** Identity is **Supabase Auth** (email + password, "Continue with Google", supabase-js v2 with PKCE). It amends D1: hosted Supabase (Auth + Postgres for `public.profiles` only) is allowed, still no servers of our own. It replaces the console password gate.
- **D8:** Roles live only in `public.profiles` (`user` | `super_admin`), protected by RLS. Never read from `user_metadata` or the browser.
- **D9:** Every protected Netlify Function checks the bearer token **and** the role on every request (`_lib/auth.ts`). Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` exist: **no Supabase secret / `service_role` key anywhere**.
- **D10:** The first `super_admin` is granted by the lead with SQL in the Supabase SQL editor. No app path can change a role.
- **D11:** Recipe features require a signed-in account (any role). The Agents page and console APIs are `super_admin` only.

Research and plans live in `docs/`. Start with `docs/README.md`.

## The team

The project is built by 13 expert subagents in `.claude/agents/`. Each agent preloads its skills from `.claude/skills/` through its `skills:` field, and reads its own knowledge folder, `knowledge/<agent-name>/` (official-doc notes in `docs/`, tested worked examples in `examples/`), before it answers. The full roster and skills matrix is in `docs/expert-roster.md`; models, names and personalities are in `docs/agent-brains.md`.

| Agent | Name · model | Role |
|---|---|---|
| `orchestrator` | **Juno** · opus | Runs the team: plans, delegates, runs experts in parallel, routes handoffs |
| `meta-agent` | **Otto** · sonnet | Builds and improves the agents and skills |
| `software-architect` | **Vera** · opus | Overall design, contracts, decision records |
| `mealdb-api-expert` | **Basil** · haiku | `/api/meals/*` proxy, TheMealDB data, ingredient matching |
| `frontend-engineer` | **Milo** · sonnet | HTML/CSS/JS screens in `public/` |
| `pwa-mobile-expert` | **Kit** · sonnet | Manifest, icons, service worker, install, offline |
| `agent-console-engineer` | **Rowan** · opus | Claude chat, background jobs, diffs, approve → GitHub commit |
| `netlify-engineer` | **Nell** · sonnet | `netlify.toml`, function config, env vars, Blobs, deploys |
| `security-expert` | **Argus** · opus | Threat model and security reviews |
| `ui-designer-apple-liquid-glass` | **Sable** · sonnet | Visual design in an Apple-inspired Liquid Glass style |
| `ux-designer-apple-hig` | **Wren** · sonnet | Flows and interactions following Apple's HIG |
| `supabase-auth-engineer` | **Iris** · opus | Supabase Auth setup, `public.profiles` + RLS, `_lib/auth.ts` token and role checks, auth flow logic |
| `qa-engineer` | **Quinn** · sonnet | Unit, E2E, accessibility, device, auth, RLS and console security tests |

## How the team works

1. **The orchestrator runs the experts in parallel.** For any multi-step goal, use the `orchestrator`. To make it the main session agent, run:

   ```bash
   claude --agent orchestrator
   ```

   Or ask Claude to use the orchestrator subagent. The orchestrator breaks the goal into tasks. It launches tasks that don't depend on each other **at the same time** (several Agent calls in one message), and runs dependent tasks in order.
2. **Agents hand work to each other through the orchestrator.** Specialists have no `Agent` tool, so they can't call each other. Each specialist ends its task with a handoff block (`STATUS`, `SUMMARY`, `FILES`, `TESTS`, `RISKS`, `NEXT`). The orchestrator reads it and passes the right context to the next expert.
3. **Every change gets a second expert's review**, and the orchestrator applies these pairs:
   - front-end code → Wren or Sable;
   - functions and Netlify config → security-expert;
   - auth, RLS and Supabase config → security-expert;
   - agent and skill files → orchestrator;
   - tests → the owner of the feature.
4. **The QA gate must pass** before work is reported as done (`docs/05-testing-and-accessibility.md`).

## Rules for every agent and session

- **Agents propose, humans approve.** Agents never `git commit`, `git push` or deploy. In production, changes reach `main` only through the Agent Console's Approve button (D3). Locally, the human lead commits.
- **Never handle secret values.** Refer to env vars by name only (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `MEALDB_API_KEY`, `SUPABASE_URL`, …). Never create or use a Supabase secret / `service_role` key (D9).
- **The Agent Console can't edit these paths** (server-enforced deny list, matched case-insensitively):
  - `.claude/**`, `netlify/**`, `netlify.toml`;
  - `package*.json`, `scripts/**`, `.github/**`, `tests/helpers/**`, `vitest.config.*`;
  - `**/.env*`, `public/sw.js` and any other `public/*.{js,mjs,cjs}` (a root-level script could become a service worker for scope `/`), `public/manifest.webmanifest`, `public/_headers`, `public/_redirects`, `public/js/matching.js`;
  - `supabase/**` (SQL migrations), `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**` (login, the console UI agents are approved through, and the auth library);
  - `public/js/ui.js`, `public/js/app-shell.js`, `public/css/**` (shared code and styles the login and console pages load).

  Changes to them go through normal Git with human review.
- **Before you answer, read your knowledge folder.** Every agent reads all of `knowledge/<agent-name>/` first and prefers it over memory.
- **Cite official sources** for external facts, and mark unknowns with ⚠️.
- **Keep the team in sync.** When agents or skills change, update `docs/expert-roster.md`, `docs/agent-brains.md`, the agents' `skills:` lists, their `knowledge/` folders and this file together. That's meta-agent's job.

## Repository map

```
CLAUDE.md                 this file
docs/                     research (01–05), build plan (06), auth & roles (07), decisions.md, expert-roster.md, agent-brains.md
.claude/agents/           13 subagents (frontmatter + system prompt)
.claude/skills/<name>/    27 skills (SKILL.md), preloaded via each agent's skills: field
knowledge/<agent-name>/   per-agent docs/ (official-source notes) + examples/ (run: bash knowledge/run-examples.sh)
public/                   static PWA (to be built)
netlify/functions/        Netlify Functions (to be built)
supabase/migrations/      SQL for public.profiles + RLS, applied by the lead (to be built)
```
