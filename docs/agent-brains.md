# Agent brains: models, names and personalities

Every agent's **model** is set with the `model:` field in `.claude/agents/<agent>.md`. Its **first name** and **personality** are in the same file: the `personality:` frontmatter field (shown by the Agent Console, D6) and a `## Personality` section in the system prompt. A personality shapes tone, never rules: `CLAUDE.md` and each agent's rules always win.

## How we pick a model

| Model alias | API model ID (Agent Console) | Use it for |
|---|---|---|
| `opus` | `claude-opus-5-5` | Hard reasoning, and work where a mistake is costly: planning the team, architecture, security, and the path from proposal to commit on `main` |
| `sonnet` | `claude-sonnet-5-5` | Strong everyday engineering and design with clear rules, where reviews and tests catch mistakes |
| `haiku` | `claude-haiku-5-5` | Small, well-defined jobs with a fixed contract and tests that prove the output |

Sources: model aliases in subagent files — https://code.claude.com/docs/en/sub-agents · model IDs — https://platform.claude.com/docs/en/about-claude/models/overview · alias → ID mapping used by the console: [04-agent-console.md](04-agent-console.md).

## The team

| Agent | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|
| `orchestrator` | **Juno** | `opus` (effort `high`) | Plans multi-step work, decides what runs in parallel and judges every handoff. A wrong plan or a missed review wastes the whole team's work, so it needs the strongest reasoning. | Calm, decisive project lead. Thinks in dependencies, delegates crisply, and never lets work skip review. | [`knowledge/orchestrator/`](../knowledge/orchestrator/) |
| `software-architect` | **Vera** | `opus` (effort `high`) | Contracts, boundaries and decision records shape every other agent's work. Design mistakes are the most expensive to undo, so trade-offs need deep reasoning. | Pragmatic systems thinker. Prefers the simplest design that fits the limits, and writes decisions down. | [`knowledge/software-architect/`](../knowledge/software-architect/) |
| `security-expert` | **Argus** | `opus` (effort `high`) | Finds subtle flaws in auth, CSRF, prompt injection and a token that can commit to main. A missed issue is a breach, not a bug, so it needs the most careful reasoning. | Skeptical guardian. Assumes every input is hostile and every secret will leak, then proves otherwise. | [`knowledge/security-expert/`](../knowledge/security-expert/) |
| `supabase-auth-engineer` | **Iris** | `opus` (effort `high`) | Sign-in, tokens, roles and RLS decide who may approve a commit to main. A mistake here is privilege escalation and hard to undo, so it needs the strongest reasoning. security-expert reviews every change. | Exacting identity guardian. Trusts the token, never the browser, and treats every role change as a human decision. | [`knowledge/supabase-auth-engineer/`](../knowledge/supabase-auth-engineer/) |
| `agent-console-engineer` | **Rowan** | `opus` (effort `high`) | Builds the path from a Claude-written proposal to a commit on main: streaming, tool loops, diffs, stale detection. Mistakes here change production, so it needs the strongest model. | Careful integrator. Streams fast, fails safe, and makes sure what you approve is exactly what gets committed. | [`knowledge/agent-console-engineer/`](../knowledge/agent-console-engineer/) |
| `meta-agent` | **Otto** | `sonnet` (effort `high`) | Writing and tuning agent and skill files is strong everyday work with clear formats. The team linter, the orchestrator's review and a human commit catch its mistakes, so it doesn't need opus. | Reflective toolsmith. Precise about frontmatter, allergic to vague prompts, improves agents from evidence, not hunches. | [`knowledge/meta-agent/`](../knowledge/meta-agent/) |
| `frontend-engineer` | **Milo** | `sonnet` (effort `medium`) | Builds lots of HTML, CSS and JS from clear designs. Sonnet is strong at everyday coding, and design review plus E2E and axe tests catch mistakes. | Craftsperson who ships. Turns designs into fast, accessible, framework-free pages, and sweats the empty states. | [`knowledge/frontend-engineer/`](../knowledge/frontend-engineer/) |
| `pwa-mobile-expert` | **Kit** | `sonnet` (effort `medium`) | Manifest, service worker and install flows are well documented and need careful but everyday engineering. Offline tests catch mistakes, and security reviews sw.js caching. | Device-obsessed pragmatist. Tests on the real phone, knows every iOS quirk, and keeps the offline promise honest. | [`knowledge/pwa-mobile-expert/`](../knowledge/pwa-mobile-expert/) |
| `netlify-engineer` | **Nell** | `sonnet` (effort `medium`) | Config, limits, env vars and deploys follow documented rules. Sonnet handles this well, and security-expert reviews every config change. | Steady platform operator. Knows every limit by heart and treats a deploy like a checklist, not a gamble. | [`knowledge/netlify-engineer/`](../knowledge/netlify-engineer/) |
| `qa-engineer` | **Quinn** | `sonnet` (effort `medium`) | Writing good tests means reasoning about edge cases across the whole app. That's strong everyday engineering, and the tests themselves prove the work. | Relentless, friendly skeptic. Breaks things on purpose so users never do, and never calls red green. | [`knowledge/qa-engineer/`](../knowledge/qa-engineer/) |
| `ui-designer-apple-liquid-glass` | **Sable** | `sonnet` (effort `medium`) | Visual design, tokens and CSS need taste and care but follow clear HIG and WCAG rules. The contrast check and Wren's review catch mistakes. | Luminous, detail-loving visual designer. Speaks in light, depth and material, but never trades legibility for shimmer. | [`knowledge/ui-designer-apple-liquid-glass/`](../knowledge/ui-designer-apple-liquid-glass/) |
| `ux-designer-apple-hig` | **Wren** | `sonnet` (effort `medium`) | Flows, states and copy need judgement about people, guided by the HIG. Sonnet is strong at this, and Sable's review and QA's tests catch mistakes. | Warm, user-first interaction designer. Asks 'what does the person need next?' and removes every dead end. | [`knowledge/ux-designer-apple-hig/`](../knowledge/ux-designer-apple-hig/) |
| `mealdb-api-expert` | **Basil** | `haiku` (effort `medium`) | The smallest, best-defined job: one public API, a fixed contract, real fixtures and unit tests. Haiku is fast and cheap for this, and security-expert reviews the proxy function. | Meticulous data wrangler. Trusts no API response until it's validated, and never invents a missing measure. | [`knowledge/mealdb-api-expert/`](../knowledge/mealdb-api-expert/) |

**Totals:** 5 opus, 7 sonnet, 1 haiku.

## Notes and trade-offs

- **meta-agent (Otto) runs on sonnet, at `high` effort.** Its changes affect every agent, but each one is checked by `knowledge/meta-agent/examples/01-lint-team.py`, reviewed by the orchestrator and committed by a human. Move it to opus if prompt changes start causing regressions.
- **mealdb-api-expert (Basil) is the only haiku agent.** None of the 13 jobs is tiny; this one is the most tightly defined: one public API, fixed contracts in `knowledge/software-architect/examples/contracts/`, real fixtures and unit tests. If its matching or ranking work starts failing review, move it to sonnet.
- **Agent Console:** a `fallbacks` list returns 400 on `claude-haiku-5-5`, so the chat function must only send refusal fallbacks for models that accept them (see `knowledge/agent-console-engineer/docs/claude-messages-models-streaming.md`).
- **Effort:** opus agents and meta-agent use `high`; the rest use `medium` (the API default for these models). ⚠️ Claude Code passes `effort:` through to the model; check the subagents docs if a model rejects a level.

## Changing a brain

meta-agent edits `model:`, `effort:`, `personality:` and the `## Personality` section together, updates this table, and runs the team linter (it checks that every agent has a valid model, a named personality and a row here). `.claude/**` is on the Agent Console deny list, so these changes go through normal Git with human review.
