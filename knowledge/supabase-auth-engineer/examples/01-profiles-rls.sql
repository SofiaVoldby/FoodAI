-- Worked example 1 (part 1 of 2): FoodAI's profiles + roles migration (D8).
-- This is the SQL proposed for supabase/migrations/<timestamp>_profiles_roles.sql. The lead applies it with the
-- Supabase CLI or the Dashboard SQL Editor; no agent applies migrations.
-- Sources: https://supabase.com/docs/guides/auth/managing-user-data (profiles table, signup trigger, security definer,
--          search_path = '') and https://supabase.com/docs/guides/database/postgres/row-level-security (grants vs
--          policies, (select auth.uid()) wrapping, auth.uid() is null for anon).
-- Tested by 01-check-rls.sh against a real local PostgreSQL with a STUB of Supabase's auth schema.

-- 1. The table. Roles live here and nowhere else (never in user_metadata / app_metadata).
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  role            text not null default 'user' check (role in ('user', 'super_admin')),
  created_at      timestamptz not null default now(),
  role_updated_at timestamptz
);

-- 2. Grants. Supabase grants every privilege (incl. TRUNCATE, which RLS does not cover) on new public tables to
--    anon and authenticated by default; policies don't take grants back. Remove them all, then grant back only SELECT
--    to signed-in users. (The brief's minimum is "revoke insert, update, delete"; "revoke all" is stricter.)
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;

-- 3. RLS with exactly ONE policy: a signed-in user reads only their own row. No insert/update/delete policies.
--    (select auth.uid()) is wrapped so Postgres evaluates it once per statement (initPlan), not once per row.
alter table public.profiles enable row level security;

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ( (select auth.uid()) = id );

-- 4. Signup trigger: every new auth user gets a profile with role 'user'. It deliberately ignores
--    new.raw_user_meta_data, because users can write their own metadata (signUp options.data / updateUser).
--    security definer + search_path = '' as in the Supabase guide; every name is schema-qualified.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, role) values (new.id, 'user');
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 5. Role-change guard (defence in depth). Even if someone later adds an UPDATE grant + policy by mistake, a role
--    change made by the app roles is refused. NOT security definer on purpose: inside a security definer function
--    current_user would be the function owner, and the check would never fire.
--    Any accepted role change is stamped in role_updated_at (audit trail for D10).
create function public.profiles_guard_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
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

create trigger profiles_guard_role
  before update on public.profiles
  for each row execute function public.profiles_guard_role();
