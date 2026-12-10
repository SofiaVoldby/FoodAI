# Knowledge: security-expert

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

The main security reference for sign-in, roles, keys and incident response is **`docs/07-authentication-and-roles.md`** (D7–D11, Supabase Auth). Read it with these notes. Supabase details (client flows, Google setup, the tested migration) are in `knowledge/supabase-auth-engineer/`.

| File | What it covers |
|---|---|
| [docs/foodai-threat-checklist.md](docs/foodai-threat-checklist.md) | The review checklist for FoodAI functions, migrations, Supabase/Google config, agent changes, browser and secrets |
| [docs/owasp-sessions-csrf-passwords.md](docs/owasp-sessions-csrf-passwords.md) | OWASP guidance on sessions, CSRF and password hashing, plus what still applies now that Supabase bearer tokens replace our cookie |
| [docs/owasp-llm-prompt-injection-and-secrets.md](docs/owasp-llm-prompt-injection-and-secrets.md) | OWASP prompt-injection and secrets-management guidance, mapped to the Agent Console |
| [docs/github-fine-grained-pat.md](docs/github-fine-grained-pat.md) | GitHub fine-grained PATs: repository scope, permissions, expiry, limits, warnings |
| [examples/01-role-escalation-checklist.mjs](examples/01-role-escalation-checklist.mjs) | Static review of SQL migrations for role escalation in `public.profiles` (RLS, grants, policies, metadata, guard trigger, promotion in repo). Self-tests 13 bad migrations, and checks that docs/07 §7.6's SQL passes and matches `supabase/migrations/20261210120000_profiles_roles.sql` statement for statement. CLI: `node … <file.sql>` |
| [examples/02-csrf-origin-guard.mjs](examples/02-csrf-origin-guard.mjs) | Fetch Metadata + Origin + custom-header guard for state-changing console requests |
| [examples/03-secret-leak-scan.mjs](examples/03-secret-leak-scan.mjs) | Fails if a secret value, an `sb_secret_` key, a `service_role` JWT, a user access token or a forbidden Supabase env name appears in a response, log or file. CLI: `node … <dirs>` |

Run: `node examples/01-role-escalation-checklist.mjs` (and 02, 03). Node 20+, no dependencies. Paraphrased points are marked; quotes are verbatim.

Removed 2026-12-10: `examples/01-password-and-session.mjs` (scrypt + `__Host-` cookie). It is obsolete after D7.
