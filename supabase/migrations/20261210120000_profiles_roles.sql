-- =====================================================================================================================
-- FoodAI migration 20261210120000_profiles_roles.sql: public.profiles, the ONLY home of app roles.
-- =====================================================================================================================
--
-- PURPOSE
--   Creates public.profiles (one row per Supabase Auth user, role 'user' or 'super_admin'), takes back Supabase's
--   default table grants, enables Row Level Security with exactly ONE policy (a signed-in user reads only their own
--   row), adds the signup trigger (every new user gets role 'user', metadata ignored), adds the role-guard trigger
--   (the app roles can never change a role, even if a grant or policy is added by mistake later) and backfills a
--   'user' profile for users who already exist.
--
-- DECISIONS IMPLEMENTED (docs/decisions.md, design in docs/07-authentication-and-roles.md section 7.6)
--   D8  Roles live only in public.profiles. Never in user_metadata / app_metadata / JWT claims / request bodies.
--   D9  Netlify Functions read `select role from profiles where id = <user id>` with the USER's token; RLS returns
--       only the caller's row. No secret / service_role key exists, so nothing in code can bypass this.
--   D10 super_admin is granted only by the project lead, by hand, in the Supabase Dashboard SQL Editor.
--       This migration NEVER grants super_admin.
--
-- SOURCES
--   https://supabase.com/docs/guides/auth/managing-user-data            (profiles table, signup trigger,
--       security definer + search_path = '', "If the trigger fails, it could block signups", metadata warning)
--   https://supabase.com/docs/guides/database/postgres/row-level-security (grants vs policies, revoke default
--       grants, (select auth.uid()), "to authenticated", never "or auth.uid() is null")
--   https://supabase.com/docs/guides/getting-started/api-keys           (service_role has BYPASSRLS; grants still apply)
--   https://supabase.com/docs/guides/deployment/database-migrations     (supabase/migrations/, db push, repair)
--
-- HOW TO APPLY (the project lead only; no agent applies migrations, no secret key is needed)
--   Option A, Dashboard: Supabase Dashboard -> SQL Editor -> New query -> paste this WHOLE file -> Run. Once.
--   Option B, CLI:       `supabase db push --remote` from the repo root, with the project linked by the lead
--       (`supabase db push --dry-run` first). ⚠️ Not verified: how the CLI treats the explicit begin/commit below
--       (it may already run each migration in its own transaction); try `supabase db reset` on a local stack first.
--   Mixing A and B: the migrations guide warns that SQL Editor changes bypass the migration history and make
--       db push fail with sync errors. If you used option A, then later adopt the CLI, mark this file as applied:
--       `supabase migration repair --status applied 20261210120000 --remote`. Otherwise db push would run it again
--       and stop at the pre-flight check below (no harm, but the push fails).
--   Run it ONCE. It is one transaction: either everything is created or nothing is. If public.profiles (or one of
--   the functions/triggers below) already exists, the pre-flight check stops with a readable error and the
--   transaction rolls back, so nothing changes. It deliberately has no "drop ... if exists" statements: dropping
--   and re-creating the guard or the policy mid-way could leave the table weaker than intended.
--
-- AFTER APPLYING: VERIFY (copy into a new SQL Editor tab; read-only)
--   select relrowsecurity from pg_class where oid = 'public.profiles'::regclass;          -- expect: true
--   select policyname, cmd, roles from pg_policies
--    where schemaname = 'public' and tablename = 'profiles';                             -- expect ONE row:
--                                                       -- "profiles: read own row" | SELECT | {authenticated}
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'profiles'
--      and grantee in ('anon', 'authenticated', 'service_role');                         -- expect ONE row:
--                                                       -- authenticated | SELECT
--   select count(*) from auth.users u
--     left join public.profiles p on p.id = u.id where p.id is null;                     -- expect: 0
--   select role, count(*) from public.profiles group by role;                            -- expect: only 'user'
--
-- D10 BOOTSTRAP OF THE FIRST super_admin (COMMENTED OUT ON PURPOSE; this migration never runs it)
--   1. Sign up in the production app like any user (email + password or Continue with Google); confirm the email.
--   2. Supabase Dashboard -> Authentication -> Users: check the account is yours and confirmed; copy its User UID.
--   3. Dashboard -> SQL Editor. Type these yourself (do not paste them from chat or agent output):
--   -- select current_user;                                                            -- expect: postgres
--   -- select u.id, u.email_confirmed_at, p.role
--   --   from auth.users u join public.profiles p on p.id = u.id
--   --  where u.id = '<your-user-uuid>';                                                -- expect: confirmed, user
--   -- update public.profiles set role = 'super_admin', role_updated_at = now()
--   --  where id = '<your-user-uuid>';                                                  -- expect: UPDATE 1
--   -- select id, role, role_updated_at from public.profiles
--   --  where role = 'super_admin';                                                     -- expect: only your row
--   4. Turn on MFA for your Supabase and GitHub accounts.
--   Demotion or transfer: the same update with role = 'user'. It applies on the user's next request, because
--   every protected function re-reads the role (D9). If current_user is not postgres, stop: the guard trigger
--   refuses role changes from anon, authenticated and service_role.
--
-- Contains no keys, no project refs and no e-mail addresses. Owner: supabase-auth-engineer. Reviewer: security-expert.
-- Tested on a throwaway PostgreSQL 16 with a STUB of Supabase's auth schema:
--   MIGRATION=supabase/migrations/20261210120000_profiles_roles.sql \
--     bash knowledge/supabase-auth-engineer/examples/01-check-rls.sh
-- =====================================================================================================================

begin;

-- Don't queue sign-ups behind this script for long: creating the trigger on auth.users needs a short table lock.
-- If it can't get one in 10 s the script stops and rolls back; just run it again a moment later.
set local lock_timeout = '10s';

-- 0. Pre-flight: refuse to run on a non-Supabase database or a second time. Raises => whole transaction rolls back.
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

-- 1. The table. Roles live here and nowhere else.
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  role            text not null default 'user' check (role in ('user', 'super_admin')),
  created_at      timestamptz not null default now(),
  role_updated_at timestamptz
);
comment on table public.profiles is
  'FoodAI app roles (D8). Written only by the signup trigger and by the lead in the SQL Editor (D10).';

-- 2. Grants. New public tables get every privilege for anon, authenticated and service_role by default, including
--    TRUNCATE (RLS does not apply to it); policies don't take grants back. Revoke them all, then grant back only
--    SELECT to signed-in users. service_role is revoked too: it bypasses RLS but not grants, so even a leaked secret
--    key (FoodAI creates none) can't read or write roles through the Data API.
revoke all on table public.profiles from anon, authenticated, service_role;
grant select on table public.profiles to authenticated;

-- 3. RLS with exactly ONE policy: a signed-in user reads only their own row. No insert/update/delete policies,
--    now or later. (select auth.uid()) is evaluated once per statement; "to authenticated" keeps anon out.
alter table public.profiles enable row level security;

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );

-- 4. Role guard (defence in depth). SECURITY INVOKER on purpose: inside a security definer function current_user
--    would be the owner and the check would never fire. Blocks, for anon / authenticated / service_role:
--    any role change, and inserting a row with a role other than 'user' (delete-then-reinsert). Blocks id changes
--    for everyone. Stamps role_updated_at on every accepted role change (D10 audit).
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

-- 5. Signup trigger: every new auth user gets a profile with role 'user'. It never reads raw_user_meta_data or
--    raw_app_meta_data (users can write their own metadata), so no metadata value can change the role or make the
--    insert fail and block sign-up. security definer + search_path = '' as in the Supabase guide; every name is
--    schema-qualified. Execute is revoked so the Data API can't call it.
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

-- 6. Backfill: users who signed up before this migration get a 'user' profile too. Runs after the trigger exists
--    (the trigger's table lock waits for in-flight sign-ups), so no user is missed in between.
insert into public.profiles (id, role)
select u.id, 'user' from auth.users u
on conflict (id) do nothing;

commit;
