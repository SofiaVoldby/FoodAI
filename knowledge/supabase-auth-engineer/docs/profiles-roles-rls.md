# Profiles, roles and Row Level Security (D8, D10)

**Sources**
- Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- User management (profiles table, signup trigger, metadata warning): https://supabase.com/docs/guides/auth/managing-user-data
- API keys (`service_role` and `BYPASSRLS`): https://supabase.com/docs/guides/getting-started/api-keys
- Custom claims & RBAC (the approach FoodAI does *not* use): https://supabase.com/docs/guides/api/custom-claims-and-role-based-access-control-rbac
- ⚠️ PostgreSQL row-security docs (https://www.postgresql.org/docs/current/ddl-rowsecurity.html) were not reachable from this environment; PostgreSQL behaviour below is marked tested (seen on PostgreSQL 16) or ⚠️.

Read 2026-12-10. *Italics* = verbatim; the rest is paraphrase or a **FoodAI rule**. ⚠️ = not verified. The production migration is `supabase/migrations/20261210120000_profiles_roles.sql` (source of truth; `examples/01-profiles-rls.sql` is a checked copy); `examples/01-check-rls.sh` proves every claim marked "tested" on a real PostgreSQL 16 (with a stub `auth` schema).

## What Supabase says
- Grants vs policies: *"Grants decide whether a role can run an operation on the table at all. Policies decide which rows that operation applies to. Set both for every table you expose."*
- Default grants: *"On existing projects, a new table in `public` starts with every privilege already granted to all three roles."* (includes `truncate`, `references`, `trigger`) and *"Adding policies doesn't take those grants back. A table protected only by policies still hands `anon` an insert path if you never revoke the grant."*
- *"A missing grant raises a `42501` error before any policy runs."* (link text in the original)
- `auth.uid()`: *"returns `null` for any request whose JWT has no `sub` claim. That includes every `anon` request."* Danger: *"A policy condition with an `or auth.uid() is null` branch returns every row to any request without a user ID."*
- Performance: *"Wrapping the function causes an `initPlan` to be run by the Postgres optimizer, which allows it to "cache" the results per-statement, rather than calling the function on each row."* Caution: *"You can only use this technique if the results of the query or function do not change based on the row data."* `auth.uid()` doesn't depend on the row, so FoodAI always writes `(select auth.uid())`.
- `to authenticated`: *"A policy with no `to` clause applies to `public`, a role that every role is a member of, including `anon`."*
- Profiles + trigger: *"To create a row in your `public.profiles` table every time a user signs up, set up a trigger. If the trigger fails, it could block signups, so test your code thoroughly."* The guide's function is `security definer set search_path = ''`, and: *"Put the schema in front of every table, function, and type in this function that isn't built in"*, else *"every sign-up fails with `Database error saving new user`"*.
- *"Don't insert the profile from the client after sign-up. The trigger already creates it, and the table has no insert policy"*.
- Metadata: *"Danger: Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access."* and *"Don't use user metadata, including the `user_metadata` claim in the JWT, in RLS policies or authorization logic."*
- `app_metadata` is user-proof but is set *"from a trusted server with your project's secret key"* — FoodAI has no secret key, so roles go in a table instead. The RBAC guide uses a Custom Access Token Auth Hook: *"This hook runs before a token is issued. You can use it to add additional claims to the user's JWT."* FoodAI doesn't use it, because a role in a token stays valid until `exp` (up to 1 h after a demotion) — we read the table on every request instead.
- security definer: *"Set `search_path = ''` on every `security definer` function and schema-qualify the names inside it."* and *"A `security definer` function in an exposed schema is callable over the Data API with the creator's privileges."*
- Secret keys: *"Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute."* (api-keys)

## FoodAI schema (D8) — summary of `supabase/migrations/20261210120000_profiles_roles.sql`
| Piece | Definition | Why |
|---|---|---|
| Table | `profiles(id uuid primary key references auth.users(id) on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), created_at timestamptz not null default now(), role_updated_at timestamptz)` | Only two roles; `check` stops typos and invented roles. FK on the primary key, as the guide advises. |
| Grants | `revoke all on public.profiles from anon, authenticated, service_role; grant select on public.profiles to authenticated;` | Removes Supabase's default "every privilege" grants, **including TRUNCATE, which RLS does not cover** (tested). `service_role` too (security-expert [Δ1]): it bypasses RLS but not grants (tested). |
| RLS | `enable row level security` + ONE policy `for select to authenticated using ((select auth.uid()) = id)` | Each user reads only their own row. No insert/update/delete policy, now or later. |
| Signup trigger | `after insert on auth.users` → `public.handle_new_user()` (`security definer set search_path = ''`) inserts `(new.id, 'user')`; `revoke execute … from public, anon, authenticated, service_role` | Ignores `raw_user_meta_data`/`raw_app_meta_data` completely, so odd metadata can't block sign-up (tested as the Auth role with null, array, string, numeric and 100 KB values). |
| Guard trigger | `before insert or update on public.profiles` → `public.profiles_guard_role()` (**security invoker**, execute revoked): raise `42501` if `role` changes, or a row is inserted with a role other than `'user'` ([Δ2], blocks delete-then-reinsert, T16), while `current_user in ('anon','authenticated','service_role')`; raise if `id` changes; stamp `role_updated_at = now()` on any accepted role change | Defence in depth if someone ever adds a grant/policy by mistake. Must not be `security definer`: `current_user` would become the owner and the check would never fire (tested by mutation). |
| Wrapper | `begin; set local lock_timeout = '10s'; <pre-flight DO block> … backfill … commit;` | One transaction. Pre-flight aborts with a readable error if `auth.users` is missing or `public.profiles` / the functions / `on_auth_user_created` already exist (tested: second run changes nothing). Backfill `insert … select id, 'user' from auth.users on conflict (id) do nothing` runs after the trigger exists, so no sign-up falls in a gap. |

Tested findings worth knowing:
- The brief's minimum `revoke insert, update, delete` is **not enough** on its own: in the test, `authenticated` could still `TRUNCATE public.profiles` (wiping every row, the super_admin's included) and `anon` keeps `SELECT`. Use `revoke all` + `grant select … to authenticated`. (PostgREST doesn't expose TRUNCATE, but SQL-level grants are the last line.)
- The guard also lists `service_role` (stricter than the brief, which names `anon`/`authenticated`): nothing in FoodAI may use it, so a role change made through a secret key, if one were ever created, would also fail. ⚠️ Supabase-internal jobs never update `public.profiles`, so this should not break anything; confirm on the real project.
- The SQL editor can promote because it runs as `postgres`; managing-user-data: *"A function created in the Dashboard or by a migration is owned by `postgres`, which bypasses Row Level Security."* In the local test the owner is the cluster superuser. ⚠️ Not tested against a real Supabase `postgres` role; do the D10 select-to-verify step.

## Why self-promotion is impossible (each layer tested in example 01 unless marked)
1. **Sign-up:** `signUp({ options: { data: { role: 'super_admin' } } })` lands in `raw_user_meta_data`; the trigger ignores it → role `user`. (tested)
2. **Direct write via the Data API:** `authenticated` has no INSERT/UPDATE/DELETE/TRUNCATE grant → `42501` before any policy. (tested)
3. **A mistaken future policy + grant:** the guard trigger still refuses the role change from `authenticated`. (tested, in a rolled-back transaction)
4. **Metadata/claims:** `requireRole` reads `profiles.role` only; `user_metadata` / JWT claims are ignored. (tested in example 02)
5. **RPC / functions:** FoodAI creates no RPC, Edge Function or Netlify Function that writes `profiles.role`; the only `security definer` function is the trigger function, which is not callable directly (tested). Code review rule: any new `security definer` function or any SQL touching `role` needs security-expert review.
6. **Secret key:** none exists (D9), so there is no `BYPASSRLS` path from code. (policy, not testable)
7. **Agents:** `supabase/**` is on the Agent Console deny list; migrations are applied only by the lead.

## D10: bootstrapping and changing the super_admin (human, dashboard-only)
1. The lead signs up in the app like anyone else and confirms the email → profile with role `user`.
2. Supabase Dashboard → Authentication → Users → copy the user's id.
3. Dashboard → SQL Editor (runs as the table owner, outside the app):
   ```sql
   update public.profiles set role = 'super_admin', role_updated_at = now() where id = '<uuid>';
   select id, role, role_updated_at from public.profiles where id = '<uuid>';
   ```
   (tested: works as owner; the guard trigger stamps `role_updated_at` even if it's left out.)
4. The lead turns on MFA for the Supabase account and GitHub.
- Demotion/transfer: same SQL with `'user'`. Takes effect on the user's **next request** because functions re-read the role (no token refresh needed).
- Audit: `role_updated_at` shows the last change. ⚠️ It does not record *who* or the previous value; if the lead wants a history, add an append-only `role_changes` table written by the guard trigger (later decision).

## Testing pattern
- Imitate a PostgREST request in SQL: `set role authenticated; select set_config('request.jwt.claim.sub', '<uuid>', false);` (the example's stub `auth.uid()` reads that setting; real Supabase reads the request JWT claims ⚠️ exact setting name differs by version, so on a real project prefer `supabase test db` with pgTAP).
- Expected denials are SQLSTATE `42501` (`insufficient_privilege`); catch exactly that, so other errors still fail the test.
- Mutation-check the tests (re-run 2026-12-10 on the production migration, 12 mutations, all caught): guard `security definer`; guard `before update` only; `service_role` not revoked; `revoke insert, update, delete` instead of `revoke all`; signup copies the metadata role; policy `using (true)`; backfill removed; pre-flight table check removed; EXECUTE not revoked; guard insert branch disabled; id check removed; `role_updated_at` stamp removed.
