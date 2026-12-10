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
| `JOB_INVOKE_SECRET` | yes | jobs |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | no (publishable; safe to expose) | `_lib/auth.ts`, `GET /api/config`. Set for all deploy contexts |
| `AGENT_DAILY_JOB_LIMIT` | no | jobs-create |

Rules:
- Set in the Netlify UI/CLI and mark secret (Secrets Controller). Never in the repo, `netlify.toml` (invisible to functions anyway), client JS or Blobs.
- Free plan (D4) has **no scopes**, so builds can read secrets too. Never print env in build scripts, and keep secret scanning on.
- Read via `process.env.X` inside functions only. Fail closed if a required secret is missing.
- Never echo env values or upstream error bodies in responses or logs.
- Rotation: change the value, then redeploy.
- D7: `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` are removed. **No Supabase secret key or `service_role` key** may exist in Netlify, the repo, tests or logs (https://supabase.com/docs/guides/getting-started/api-keys). The Google OAuth client secret lives only in the Supabase Dashboard.
