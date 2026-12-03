---
name: planning-coordination
description: "Break goals into tasks, assign them to the right FoodAI expert agent, run independent work in parallel, and track handoffs to done. Use when planning, delegating or coordinating work across the team."
---
# Planning & coordination

## Task breakdown
- Split every goal into tasks that one expert can finish and verify alone.
- Each task states: goal, owner agent, inputs (files, docs sections), expected output, done criteria, reviewer.
- Mark dependencies. Tasks without dependencies run **in parallel**: launch them in one message.

## Routing (owner → typical tasks)
| Owner | Tasks |
|---|---|
| software-architect | design, contracts, ADRs, docs alignment |
| mealdb-api-expert | `/api/meals/*` proxy, matching logic |
| frontend-engineer | screens, components, client state |
| pwa-mobile-expert | manifest, icons, service worker, install |
| agent-console-engineer | Claude chat, jobs, diffs, approve→commit |
| netlify-engineer | netlify.toml, env vars, Blobs, deploys, rate-limit rules |
| security-expert | threat model, reviews of auth/functions/config |
| ui-designer-apple-liquid-glass (Sable) | visual design, tokens |
| ux-designer-apple-hig (Wren) | flows, states, interaction |
| qa-engineer | tests, CI gates, device matrix |
| meta-agent | agent and skill files |

## Handoffs
- Specialists never call each other. They return results to the orchestrator, which passes them on.
- A handoff message has: what was done, files changed, open risks, what the next agent needs.

## Definition of done
- The task's tests pass (qa-engineer) and the review pair has signed off (see docs/expert-roster.md §3).
- Docs are updated if behaviour or decisions changed.
- No commit to `main` except by a human (git push by the lead, or Approve in the Agent Console).
