# Expert roster: What Can I Cook?

**Decision this roster is built on:** the app is a PWA on Netlify. It has a static front end and Netlify Functions for the Claude, GitHub and TheMealDB calls, **no servers of our own**, and hosted Supabase Auth for sign-in and roles (D7). It uses the TheMealDB API to let users discover, search and explore recipes, ingredients and cooking instructions. See [README.md](README.md) and docs 01–05 for the research behind it.

These are the experts (agents) needed to **design, build, test and deploy** the app and to **run its Agent Console**.

**Implemented** (2026-12-03):
- Each agent is a project subagent in `.claude/agents/<name>.md`, with a `personality:` field (D6) so the Agent Console can list it ([04-agent-console.md](04-agent-console.md) §4.2).
- Each skill in §2 is a project skill in `.claude/skills/<skill-name>/SKILL.md`.
- Each agent preloads every skill marked ● or ○ for it in the matrix through its `skills:` field.
- How the team operates is in the root `CLAUDE.md`.

Skill IDs: planning-coordination, agent-design, system-architecture, typescript-javascript, netlify-functions, netlify-platform-deploys, env-vars-and-secrets, netlify-blobs, themealdb-api, recipe-matching, http-caching, pwa-manifest-install, service-workers-offline, frontend-engineering, claude-api, github-commits, auth-sessions, supabase-auth, row-level-security, application-security, rate-limiting-cost-control, diff-review-ux, apple-hig-interaction, liquid-glass-visual-design, accessibility-wcag, testing-automation, technical-documentation (same order as the matrix rows).

---

## 1. Roster

### Required roles

| # | Agent (`name`) | Name | One-line job description |
|---|---|---|---|
| 1 | `orchestrator` | **Juno** | Runs the team: splits goals into tasks, assigns them to the right expert, tracks progress, settles conflicts, and makes sure every change passes review and QA before a human approves it. |
| 2 | `meta-agent` | **Otto** | Builds and improves the agents themselves: writes and revises `.claude/agents/*.md` (frontmatter, system prompts, tools), keeps the roster and skills matrix current, and tunes agents based on how they perform. |
| 3 | `software-architect` | **Vera** | Owns the overall design: static site + Netlify Functions + Blobs, module boundaries, data contracts and decision records, and keeps the code aligned with docs 01–05. |
| 4 | `mealdb-api-expert` | **Basil** | Owns everything TheMealDB: the allow-listed `/api/meals/*` proxy, response validation, the free/premium tier switch, caching, and our ingredient normalisation and have/missing matching logic. |
| 5 | `pwa-mobile-expert` | **Kit** | Makes the app installable and reliable offline on iPhone and Android: manifest, icons, service worker caching, install prompts and help, and real-device behaviour. |
| 6 | `security-expert` | **Argus** | Threat-models and reviews everything: Supabase auth tokens and roles, RLS, Origin checks, CSP, the path allow-list, secret handling, prompt injection, rate limits and the fine-grained GitHub token. |
| 7 | `agent-console-engineer` | **Rowan** | Builds the Agent Console back end and UI wiring: Claude API chat streaming, the background proposal jobs, server-computed diffs, and approve → GitHub commit from Netlify Functions. |
| 8 | `ui-designer-apple-liquid-glass` | **Sable** | Designs the visual layer in an Apple-inspired "Liquid Glass" style: translucent materials, typography, colour, icons and motion, while keeping WCAG contrast. |
| 9 | `ux-designer-apple-hig` | **Wren** | Designs flows and interactions following Apple's Human Interface Guidelines: ingredient search, results, recipe detail, empty, error and offline states, install help, and the console's review-and-approve flow. |
| 10 | `qa-engineer` | **Quinn** | Plans and runs testing: Vitest unit and function tests, Playwright E2E, offline and install checks, axe accessibility scans, Agent Console authorization, approval and path-restriction tests, and the CI gates. |
| 11 | `netlify-engineer` | **Nell** | Owns the Netlify platform: `netlify.toml`, function config and time limits, environment variables and secrets per deploy context, Blobs stores, rate-limit rules, deploys and rollbacks. |

### Added roles (two; see §4 for roles considered and rejected)

| # | Agent (`name`) | Name | One-line job description | Why it's needed |
|---|---|---|---|---|
| 12 | `frontend-engineer` | **Milo** | Builds the actual web front end (HTML, CSS, vanilla JS/TypeScript modules): search with autocomplete, pantry chips, results grid, recipe page, category browse, and the console screens, turning Sable's and Wren's designs into accessible, fast code. | The required roles design the UI (Sable, Wren), make it installable (PWA expert) and supply its data (API expert), but **nobody else owns writing the screens**. The app is mostly front end, so this is the biggest body of work. |
| 13 | `supabase-auth-engineer` | **Iris** | Owns sign-in and roles: the Supabase Auth setup checklist (email+password, Google, redirect URLs), `public.profiles` with RLS in `supabase/migrations/**`, the token and role checks in `netlify/functions/_lib/auth.ts`, and the logic of the auth flows in `public/js/auth/**`. Writes the first-`super_admin` runbook (the lead grants the role in the SQL editor). | Auth and RLS mistakes are privilege escalation. Nobody else owned identity, roles or the database rules, and security-expert should review that work, not write it. Frontend builds the screens; Iris owns the logic and the checks. |

---

## 2. Skills and who shares them

Legend: **●** = owns or leads the skill · **○** = uses it regularly / reviews

| Skill | What it covers in this project | orchestrator | meta-agent | software-architect | mealdb-api-expert | pwa-mobile-expert | security-expert | agent-console-engineer | ui-designer (Sable) | ux-designer (Wren) | qa-engineer | netlify-engineer | frontend-engineer | supabase-auth-engineer (Iris) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Planning & coordination** | Task breakdown, handoffs, status, definition of done | ● | ○ | ○ | | | | | | | ○ | | |  |
| **Agent design & prompt engineering** | Subagent files, system prompts, tool lists, model choice, evaluating agent output | ○ | ● | | | | ○ | ○ | | | | | |  |
| **System architecture & decision records** | Component boundaries, data contracts, ADRs, keeping docs/ current | ○ | | ● | ○ | ○ | ○ | ○ | | | | ○ | ○ | ○ |
| **TypeScript / JavaScript** | Shared language for functions and front end | | | ○ | ● | ○ | ○ | ● | | | ○ | ○ | ● | ○ |
| **Netlify Functions** | Handlers, `config.path`, streaming (60 s), background (15 min), 256 KB / 20 MB limits, idempotent retries | | | ○ | ○ | | ○ | ● | | | ○ | ● | | ○ |
| **Netlify platform & deploys** | `netlify.toml`, headers, deploy contexts, Deploy Previews, rollbacks, continuous deployment from `main` | ○ | | ○ | | ○ | ○ | ○ | | | ○ | ● | |  |
| **Environment variables & secrets** | Env var scopes, Secrets Controller, per-context values, never in repo or client | | | ○ | ○ | | ● | ○ | | | ○ | ● | | ○ |
| **Netlify Blobs** | Stores, server-generated keys, strong consistency, ETag compare-and-swap (`onlyIfMatch`/`onlyIfNew`) | | | ○ | | | ○ | ● | | | ○ | ● | |  |
| **TheMealDB API** | Endpoints, field shapes, `{"meals":null}`, legacy string responses, tier and key rules, attribution | | | ○ | ● | | | | | ○ | ○ | | ○ |  |
| **Recipe matching logic** | Ingredient normalisation, synonyms, have/missing scoring, ranking | | | ○ | ● | | | | | ○ | ○ | | ○ |  |
| **HTTP caching** | `Cache-Control` from the proxy, lookup/list cache times, limited concurrency | | | ○ | ● | ○ | | | | | | ○ | ○ |  |
| **PWA: manifest, icons & install** | Required members, 192/512 + maskable icons, iOS Share-sheet help, `beforeinstallprompt` | | | | | ● | | | ○ | ○ | ○ | ○ | ○ |  |
| **Service workers & offline** | Precache shell, stale-while-revalidate / network-first, cache versioning, never caching `/api/agent*` | | | ○ | ○ | ● | ○ | | | ○ | ○ | | ○ |  |
| **Front-end engineering** | Semantic HTML, CSS, components, combobox autocomplete, state in `localStorage`, performance | | | ○ | | ○ | | ○ | ○ | ○ | ○ | | ● | ○ |
| **Claude API (Messages, streaming, tool use)** | `@anthropic-ai/sdk`, model IDs, adaptive thinking/effort, `stop_reason` handling, `auto` tool choice + `strict` tools | | ○ | ○ | | | ○ | ● | | | ○ | | |  |
| **GitHub REST API & commits** | Fine-grained PAT scoped to one repo, Contents API, Git trees/commits/refs, `409` conflicts, stale proposals | | | ○ | | | ○ | ● | | | ○ | ○ | |  |
| **Authentication & sessions** | Supabase bearer tokens, `requireUser`/`requireRole` in `_lib/auth.ts` on every protected function, 401 vs 403, role re-read each request, Origin check as defence in depth | | | ○ | | | ● | ● | | | ○ | | | ● |
| **Supabase Auth** | supabase-js v2 with PKCE, email+password and Google sign-in, redirect URL allow-list, `getUser` vs `getClaims`, publishable key only, access matrix | | | ○ | | | ○ | ○ | | | ○ | ○ | ○ | ● |
| **Row Level Security** | `public.profiles`, one `select` policy, revokes, role-guard and signup triggers, `(select auth.uid())`, tests as `anon`/`authenticated` | | | ○ | | | ○ | | | | ○ | | | ● |
| **Application security** | Threat modelling, CSRF/Origin checks, CSP, input validation, path allow-list, prompt-injection defence | ○ | ○ | ○ | ○ | ○ | ● | ● | | | ○ | ○ | ○ | ○ |
| **Rate limiting & cost control** | Netlify `rateLimit` (2 rules on Free), Blobs counters and daily caps, Claude/GitHub 429 handling | | | ○ | ○ | | ● | ○ | | | ○ | ● | | ○ |
| **Diff generation & review UX** | Server-computed unified diffs, accessible diff table, Approve/Reject/Revise flow | | | | | | ○ | ● | ○ | ● | ○ | | ● |  |
| **Apple HIG & interaction design** | Flows, navigation, touch targets, empty/error/offline states, install help | | | | | ○ | | | ○ | ● | ○ | | ○ |  |
| **Visual design (Liquid Glass style)** | Materials, translucency, type scale, colour tokens, iconography, motion with reduced-motion support | | | | | ○ | | | ● | ○ | | | ○ |  |
| **Accessibility (WCAG 2.2 AA)** | Keyboard, focus, labels, contrast 4.5:1 / 3:1, live regions, VoiceOver/TalkBack | ○ | | ○ | | ○ | | ○ | ● | ● | ● | | ● |  |
| **Testing & test automation** | Vitest, Playwright (`--trace off`), fixtures, mocks, axe, real-device matrix, CI gates | ○ | ○ | ○ | ○ | ○ | ○ | ○ | | | ● | ○ | ○ | ○ |
| **Technical documentation** | Keeping `docs/`, ADRs and agent files accurate, citing official sources, flagging gaps | ○ | ● | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ |

### Skill → agents (quick lookup)

| Skill | Shared by |
|---|---|
| Planning & coordination | orchestrator (lead), meta-agent, software-architect, qa-engineer |
| Agent design & prompt engineering | meta-agent (lead), orchestrator, security-expert, agent-console-engineer |
| System architecture | software-architect (lead), orchestrator, mealdb-api-expert, pwa-mobile-expert, security-expert, agent-console-engineer, netlify-engineer, frontend-engineer, supabase-auth-engineer |
| TypeScript / JavaScript | mealdb-api-expert, agent-console-engineer, frontend-engineer (leads), software-architect, pwa-mobile-expert, security-expert, qa-engineer, netlify-engineer, supabase-auth-engineer |
| Netlify Functions | agent-console-engineer, netlify-engineer (leads), software-architect, mealdb-api-expert, security-expert, qa-engineer, supabase-auth-engineer |
| Netlify platform & deploys | netlify-engineer (lead), orchestrator, software-architect, pwa-mobile-expert, security-expert, agent-console-engineer, qa-engineer |
| Environment variables & secrets | security-expert, netlify-engineer (leads), supabase-auth-engineer, software-architect, mealdb-api-expert, agent-console-engineer, qa-engineer |
| Netlify Blobs | agent-console-engineer, netlify-engineer (leads), software-architect, security-expert, qa-engineer |
| TheMealDB API | mealdb-api-expert (lead), software-architect, ux-designer-apple-hig, qa-engineer, frontend-engineer |
| Recipe matching logic | mealdb-api-expert (lead), software-architect, ux-designer-apple-hig, qa-engineer, frontend-engineer |
| HTTP caching | mealdb-api-expert (lead), software-architect, pwa-mobile-expert, netlify-engineer, frontend-engineer |
| PWA: manifest, icons & install | pwa-mobile-expert (lead), ui-designer-apple-liquid-glass, ux-designer-apple-hig, qa-engineer, netlify-engineer, frontend-engineer |
| Service workers & offline | pwa-mobile-expert (lead), software-architect, mealdb-api-expert, security-expert, ux-designer-apple-hig, qa-engineer, frontend-engineer |
| Front-end engineering | frontend-engineer (lead), software-architect, pwa-mobile-expert, agent-console-engineer, ui-designer-apple-liquid-glass, ux-designer-apple-hig, qa-engineer, supabase-auth-engineer |
| Claude API | agent-console-engineer (lead), meta-agent, software-architect, security-expert, qa-engineer |
| GitHub REST API & commits | agent-console-engineer (lead), software-architect, security-expert, qa-engineer, netlify-engineer |
| Authentication & sessions | supabase-auth-engineer, security-expert, agent-console-engineer (leads), software-architect, qa-engineer |
| Supabase Auth | supabase-auth-engineer (lead), security-expert, agent-console-engineer, frontend-engineer, netlify-engineer, software-architect, qa-engineer |
| Row Level Security | supabase-auth-engineer (lead), security-expert, software-architect, qa-engineer |
| Application security | security-expert, agent-console-engineer (leads), supabase-auth-engineer, everyone else reviews |
| Rate limiting & cost control | security-expert, netlify-engineer (leads), supabase-auth-engineer, software-architect, mealdb-api-expert, agent-console-engineer, qa-engineer |
| Diff generation & review UX | agent-console-engineer, ux-designer-apple-hig, frontend-engineer (leads), security-expert, ui-designer-apple-liquid-glass, qa-engineer |
| Apple HIG & interaction design | ux-designer-apple-hig (lead), pwa-mobile-expert, ui-designer-apple-liquid-glass, qa-engineer, frontend-engineer |
| Visual design (Liquid Glass style) | ui-designer-apple-liquid-glass (lead), pwa-mobile-expert, ux-designer-apple-hig, frontend-engineer |
| Accessibility (WCAG 2.2 AA) | ui-designer-apple-liquid-glass, ux-designer-apple-hig, qa-engineer, frontend-engineer (leads), orchestrator, software-architect, pwa-mobile-expert, agent-console-engineer |
| Testing & test automation | qa-engineer (lead), supabase-auth-engineer and all others contribute tests for their own area |
| Technical documentation | meta-agent, software-architect (leads), all others keep their own section current |

---

## 3. How the team works together

| Phase | Lead | Main contributors | Gate before the next phase |
|---|---|---|---|
| Design | software-architect | ux-designer-apple-hig (Wren), ui-designer-apple-liquid-glass (Sable), mealdb-api-expert, security-expert | Architecture + flows + visual tokens reviewed by orchestrator |
| Build: recipes app | frontend-engineer | mealdb-api-expert, pwa-mobile-expert, netlify-engineer | Unit + E2E + axe green (qa-engineer) |
| Build: accounts and roles | supabase-auth-engineer | security-expert, frontend-engineer, netlify-engineer, ux-designer-apple-hig, qa-engineer | Security review sign-off + A/R/DB/K tests green (docs/05 §5.6) |
| Build: Agent Console | agent-console-engineer | security-expert, supabase-auth-engineer, netlify-engineer, frontend-engineer, ux-designer-apple-hig | Security review sign-off + role/approval/path tests green |
| Test | qa-engineer | everyone (fixes) | CI gates in doc 05 §5.8 + device matrix |
| Deploy | netlify-engineer | security-expert (secrets per context), qa-engineer (smoke) | Production env vars set; Deploy Preview verified |
| Run & improve | orchestrator | meta-agent (tunes agents), security-expert (reviews proposals) | Human Approve on every console commit |

**Review pairs** (every change gets a second expert):

* front-end code: Wren or Sable;
* functions: security-expert;
* auth, RLS and Supabase config: security-expert;
* agent files: orchestrator;
* Netlify config: security-expert;
* tests: the owner of the feature they cover.

**Brains:** each agent's model, first name and personality are listed in [agent-brains.md](agent-brains.md).

**Knowledge:** each agent has `knowledge/<agent-name>/` with official-source notes (`docs/`) and tested worked examples (`examples/`); its agent file says to read all of it before answering and to prefer it over memory. Index: [knowledge/README.md](../knowledge/README.md).

**Hard rule for every agent:** agents propose, humans approve. No agent commits to `main` except through the Agent Console's Approve flow (doc 04 §4.5).

---

## 4. Roles considered and not added

| Role | Why not a separate agent |
|---|---|
| Accessibility specialist | Shared as a lead skill by Sable, Wren, qa-engineer and frontend-engineer; WCAG targets and tests are already in doc 05 |
| DevOps / CI engineer | No servers to run. Netlify builds and deploys from `main`; CI gates belong to qa-engineer, platform config to netlify-engineer |
| Backend / database engineer | No servers of our own. The only database is Supabase `public.profiles`, covered by supabase-auth-engineer (D7, D8). Everything else is Netlify Functions + Blobs, which netlify-engineer and agent-console-engineer cover |
| Prompt engineer | Covered by meta-agent (agent prompts) and agent-console-engineer (Claude API usage) |
| Technical writer | Docs are owned by software-architect and meta-agent; each agent keeps its own section current |
| Product manager | The project lead (you) sets priorities; orchestrator turns them into tasks |
| Data / ML engineer | Matching is deterministic string logic on TheMealDB data; no model training |
| Native iOS/Android (Capacitor) engineer | Only needed for app-store distribution, which is out of scope (doc 02 §2.5); pwa-mobile-expert would flag it if that changes |
| Content / food editor | Recipe content comes from TheMealDB and must not be altered (AGENTS.md); attribution is handled by mealdb-api-expert |
