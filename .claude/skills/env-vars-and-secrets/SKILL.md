---
name: env-vars-and-secrets
description: "Environment variables and secret handling for FoodAI on Netlify: which vars exist, where they're set, and how secrets stay out of code, logs, build output and the browser. Use when adding config, handling keys or reviewing for leaks."
---
# Environment variables & secrets

| Var | Secret | Used by |
|---|---|---|
| `MEALDB_API_KEY` | yes (paid key) | meals (`1` outside production) |
| `MEALDB_TIER` | no | meals (`free`/`premium`) |
| `ANTHROPIC_API_KEY` | yes | agent-chat, jobs-run |
| `GITHUB_TOKEN` | yes | proposals (approve), jobs-run (read) |
| `GITHUB_OWNER`/`GITHUB_REPO`/`GITHUB_BRANCH` | no | `sofiavoldby` / `foodai` / `main` |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `JOB_INVOKE_SECRET` | yes | auth, jobs |
| `AGENT_DAILY_JOB_LIMIT` | no | jobs-create |

Rules:
- Set in the Netlify UI/CLI and mark secret (Secrets Controller). Never in the repo, `netlify.toml` (invisible to functions anyway), client JS or Blobs.
- Free plan (D4) has **no scopes**, so builds can read secrets too. Never print env in build scripts, and keep secret scanning on.
- Read via `process.env.X` inside functions only. Fail closed if a required secret is missing.
- Never echo env values or upstream error bodies in responses or logs.
- Rotation: change the value, then redeploy. Rotating `SESSION_SECRET` logs everyone out.
