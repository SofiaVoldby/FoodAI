# Environment variables and secrets on Netlify

**Sources**
- Environment variables and functions: https://docs.netlify.com/build/functions/environment-variables/
- Environment variables overview: https://docs.netlify.com/build/environment-variables/overview/
- Secrets Controller: https://docs.netlify.com/build/environment-variables/secrets-controller/
- Decision D4 (Free plan): `docs/decisions.md`

## Facts

- Functions read variables with `process.env.NAME` (or `Netlify.env.get("NAME")`).
- *"Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions."* → set them in the UI, CLI (`netlify env:set`) or API.
- *"To apply updated environment variable values, create a new deploy."*
- Values can differ per **deploy context** (production, deploy previews, branch deploys, local dev).
- **Scopes** (Builds / Functions / Runtime / Post processing) are a Pro+ feature. **On Free (D4) every variable is visible to builds too** — so build scripts and dependencies could read secrets. Mitigation: the Agent Console can't edit `package*.json`, `scripts/**`, `netlify/**`, `netlify.toml`.
- **Secrets Controller:** mark a variable *secret* → write-only in the UI, set per explicit context, and Netlify **secret scanning** checks repo code and build output for the value and fails the build if found.
- Read-only built-ins at runtime include `URL` (main site URL), `SITE_NAME`, `SITE_ID`. Use `context.deploy.context` (not an env var) to branch on production vs preview inside a function.

## FoodAI variables (names only — never values)

| Name | Secret | Contexts |
|---|---|---|
| `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `SESSION_SECRET`, `CONSOLE_PASSWORD_HASH`, `JOB_INVOKE_SECRET` | ✅ | **production only** (Deploy Previews get none → console disabled there) |
| `MEALDB_API_KEY` | ✅ (paid key) | prod = supporter key; previews/dev = `1` |
| `MEALDB_TIER`, `AGENT_DAILY_JOB_LIMIT`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | ❌ | all |

⚠️ AI Gateway may auto-set provider variables on some plans; we set our own `ANTHROPIC_API_KEY` explicitly and verify billing in a preview.
