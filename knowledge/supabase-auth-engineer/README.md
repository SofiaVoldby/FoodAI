# Knowledge: supabase-auth-engineer (Iris)

Read every file here before answering. Prefer these notes over memory; if they disagree with something you remember, trust the notes and the linked source.

| File | What it covers |
|---|---|
| [docs/supabase-js-auth-client.md](docs/supabase-js-auth-client.md) | supabase-js v2 in the browser: `createClient` with `flowType: 'pkce'`, signUp (`emailRedirectTo`), signInWithPassword, signOut scopes, reset → `PASSWORD_RECOVERY` → updateUser, onAuthStateChange, exchangeCodeForSession, neutral error messages, Supabase Auth rate limits |
| [docs/google-sign-in.md](docs/google-sign-in.md) | "Continue with Google": `signInWithOAuth`, Google Cloud Web client + redirect URI, where the client secret lives (Supabase Dashboard only), Google branding rules, Redirect URL allow list and why there is no Deploy Preview wildcard |
| [docs/keys-tokens-server-verification.md](docs/keys-tokens-server-verification.md) | Publishable vs secret keys (FoodAI: publishable only), access tokens, `getUser` vs `getClaims` (asymmetric keys), never `getSession`/`user_metadata`, `requireUser`/`requireRole` design, 401/403/503 |
| [docs/profiles-roles-rls.md](docs/profiles-roles-rls.md) | `public.profiles`, grants, the single select policy, signup and role-guard triggers, `(select auth.uid())`, D10 bootstrap, why self-promotion is impossible |
| [examples/01-profiles-rls.sql](examples/01-profiles-rls.sql) | The proposed migration (table, revoke/grant, RLS, triggers) |
| [examples/01-check-rls.sh](examples/01-check-rls.sh) | Runs the migration on a throwaway real PostgreSQL (with [examples/00-auth-stub.sql](examples/00-auth-stub.sql), a **stub** of Supabase's `auth` schema) and proves [examples/01-check-rls.sql](examples/01-check-rls.sql): forged signup role ignored, own-row reads only, no insert/update/delete/truncate, guard trigger, owner promotion, cascade |
| [examples/02-require-role.mjs](examples/02-require-role.mjs) | `requireUser`/`requireRole` with real supabase-js against a mock Auth + PostgREST: 401/403/503 cases, `user_metadata.role` ignored, role re-read every request, `getClaims` with an ES256 key, refuses secret keys |
| [examples/03-auth-client-flows.mjs](examples/03-auth-client-flows.mjs) | Browser flows with real supabase-js against a logging mock Auth server: sign-up, sign-in errors, sign-out, reset with PKCE, Google authorize URL + code exchange |

Run (from this folder; each prints one `OK …` line and exits non-zero on failure):
```bash
bash examples/01-check-rls.sh          # needs PostgreSQL server binaries + psql (apt-get install -y postgresql); tested on 16
node examples/02-require-role.mjs      # needs @supabase/supabase-js resolvable (npm i --no-save @supabase/supabase-js)
node examples/03-auth-client-flows.mjs # same; tested with @supabase/supabase-js 2.120.0, Node 22
```
`01-check-rls.sh` creates its own cluster in a temp dir on a Unix socket (as the `postgres` OS user when run as root, since `initdb` refuses root) and deletes it afterwards; it doesn't touch a system cluster. Set `PG_BIN` if `initdb` isn't under `/usr/lib/postgresql/*/bin`.

No real Supabase project, no Google project and no keys are used: the only key anywhere is a fake `sb_publishable_…` string. Never add a Supabase secret or `service_role` key to these examples. Quotes are verbatim (*italics*); paraphrase and FoodAI rules are marked; ⚠️ = not verified. Last full run: 2026-12-10, all passed.
