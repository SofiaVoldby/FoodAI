-- Worked example 1 (part 1 of 2): FoodAI's profiles + roles migration (D8, D10) — KNOWLEDGE COPY.
-- SOURCE OF TRUTH: supabase/migrations/20261210120000_profiles_roles.sql (header there: sources, how to apply,
-- verification queries, D10 bootstrap). Change that file first, then copy its SQL here: 01-check-rls.sh fails if
-- any non-comment line differs. The lead applies the production file; no agent applies migrations.
-- Sources: https://supabase.com/docs/guides/auth/managing-user-data , https://supabase.com/docs/guides/database/postgres/row-level-security ,
--          https://supabase.com/docs/guides/getting-started/api-keys
-- Tested by 01-check-rls.sh against a real local PostgreSQL with a STUB of Supabase's auth schema (00-auth-stub.sql).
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
