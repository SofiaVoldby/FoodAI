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
| `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `JOB_INVOKE_SECRET` | ✅ | **production only** (Deploy Previews get none → console disabled there) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | ❌ (D7) | **all contexts** (previews and dev need them to sign in) |
| `MEALDB_API_KEY` | ✅ (paid key) | prod = supporter key; previews/dev = `1` |
| `MEALDB_TIER`, `AGENT_DAILY_JOB_LIMIT`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | ❌ | all |

⚠️ AI Gateway may auto-set provider variables on some plans; we set our own `ANTHROPIC_API_KEY` explicitly and verify billing in a preview.

## Supabase Auth variables (D7–D9)

- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) are **not secret**. Supabase says the publishable key is *"Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code."* (https://supabase.com/docs/guides/getting-started/api-keys). We still keep them in Netlify env, not in the repo. Access is limited by RLS, not by hiding the key.
- **Removed:** `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` (the console password gate and the `__Host-fc_session` cookie are gone, D7). If they still exist in the Netlify UI, delete them in the next change window and redeploy.
- **No Supabase secret key is ever set in Netlify** (no `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, no `sb_secret_…`, no legacy `service_role` key; D9). Supabase: the secret key *"bypasses Row Level Security, so it must never leave your control"*, and *"Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute."* Free plan has no env scopes, so any secret we set is readable by builds too. Not creating it removes that risk. Roles change only by SQL in the Supabase Dashboard (D10).
- The Google OAuth client secret is entered only in the Supabase Dashboard (Auth → Providers → Google), never in Netlify or the repo.
- **Why `/api/config` serves the URL and key from env:** the front end calls `GET /api/config` (public, `{ supabaseUrl, supabasePublishableKey }`) instead of hard-coding them in `public/`. Agents can edit `public/**` through the Agent Console; if the values lived there, an approved change could repoint the app at another Supabase project (a phishing login that looks like ours). Env vars sit outside the console's reach (`netlify/**` and `netlify.toml` are on the deny list). The CSP `connect-src` pin (`https://<project-ref>.supabase.co`) lives in `netlify.toml`, also denied.
- Rotation (publishable key): create a new key in the Supabase Dashboard, `netlify env:set SUPABASE_PUBLISHABLE_KEY …` for every context, trigger a new deploy, revoke the old key. No users are logged out (sessions are Supabase JWTs, not ours). Rotating `SUPABASE_URL` means a new project: out of scope.
- Rollback: restore the previous value and redeploy (or publish an earlier deploy; ⚠️ that restores old build output, not env values, so check env first).
