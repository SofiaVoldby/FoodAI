---
name: row-level-security
description: "Postgres Row Level Security for FoodAI's only table, public.profiles (D8): schema, the single select policy, revokes, role-guard trigger, signup trigger, the (select auth.uid()) pattern, why roles never live in user_metadata, and how to test as anon/authenticated. Use when writing or reviewing supabase/migrations/** or any role or policy logic."
---
# Row Level Security (FoodAI)

Official guides: https://supabase.com/docs/guides/database/postgres/row-level-security · https://supabase.com/docs/guides/auth/managing-user-data · https://supabase.com/docs/guides/getting-started/api-keys
"FoodAI rule" = our design (D8, D10), not a Supabase statement. Migrations go in `supabase/migrations/`; the lead applies them (SQL editor or Supabase CLI). No agent applies them, and no secret key exists to do it.

## Facts
- "A table in an exposed schema without RLS is readable and writable by any role with a grant on it. Enable RLS on every table in an exposed schema. On projects that still grant `anon` and `authenticated` by default, revoke those grants. Adding policies doesn't remove them." (rls guide)
- Procedure per table: `enable row level security`, `revoke all … from anon, authenticated`, then `grant` back only what is needed, then write tests (rls guide, "Enable RLS and set the grants").
- A publishable-key request runs as `anon` (signed out) or `authenticated` (signed in). A secret key runs as `service_role`, which has `BYPASSRLS`, so policies never apply to it (api-keys guide). FoodAI has no secret key.
- `auth.uid()` returns null for requests without a `sub` claim (every `anon` request). "A policy condition with an `or auth.uid() is null` branch returns every row to any request without a user ID." Never add that branch (rls guide, `auth.uid()`).
- Always write `(select auth.uid())`, as every example in the rls guide does, and add `to authenticated` so `anon` never evaluates the policy. ⚠️ The performance reason (initPlan caching) is in the guide's performance section; not re-verified here.
- "Users can edit their own user metadata, so a role or tenant ID stored there lets a user grant themselves access. … Don't use user metadata, including the `user_metadata` claim in the JWT, in RLS policies or authorization logic." (managing-user-data). FoodAI rule (D8): also never read roles from `app_metadata` or any claim the browser sends; the role is read from `public.profiles`.
- "If the trigger fails, it could block signups, so test your code thoroughly." Prefix every object in a `search_path = ''` function with its schema, or sign-up fails with `Database error saving new user` (managing-user-data).
- Primary keys only as foreign-key targets into `auth.users` (managing-user-data).

## `public.profiles` migration (FoodAI rule, D8)
```sql
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now(),
  role_updated_at timestamptz
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;   -- no insert/update/delete grant

create policy "profiles: read own row"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
-- ONE policy. No insert/update/delete policies, now or later.

-- Defence in depth: even if a grant or policy is added by mistake, role cannot change from the API.
create function public.profiles_guard_role()
returns trigger language plpgsql set search_path = ''   -- SECURITY INVOKER on purpose: current_user is the caller
as $$
begin
  if new.role is distinct from old.role and current_user in ('anon', 'authenticated') then
    raise exception 'role can only be changed in the Supabase SQL editor';
  end if;
  return new;
end;
$$;
create trigger profiles_guard_role before update on public.profiles
  for each row execute function public.profiles_guard_role();

-- Row creation: always 'user', metadata ignored.
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, role) values (new.id, 'user');
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
```
- The signup trigger shape is from managing-user-data; FoodAI changes it to ignore `raw_user_meta_data`. Do not make the guard trigger `security definer`: `current_user` would then be the owner and the check would never fire.
- Clients never insert a profile. With no insert policy a client insert fails with `new row violates row-level security policy` (managing-user-data).
- Granting `super_admin` (D10): the lead, in the Dashboard SQL Editor (runs as `postgres`, outside the app): `update public.profiles set role = 'super_admin', role_updated_at = now() where id = '<uuid>';` then select to verify. Demotion uses the same SQL. No function, RPC, Edge Function or client call may change `role`.
- Reading the role in a function: `select role from public.profiles where id = <user id>` through PostgREST **with the user's token**. RLS returns only their own row. No row, or wrong role → 403. Never cache across requests.

## Testing
- Pattern from the rls guide: `set local role authenticated; set local request.jwt.claim.sub = '<uuid>';` inside a transaction, then assert allow and deny with pgTAP (`supabase test db`, files under `supabase/tests/`). Errors for denied writes are `42501`.
- Required cases (FoodAI rule):
  - `anon` selects nothing from `profiles`;
  - user A reads only row A, and never row B;
  - `authenticated` insert, update (including `set role = 'super_admin'`) and delete are denied, by grant and by trigger;
  - the owner role (`postgres`) can change `role`, proving the lead's SQL path works;
  - signup trigger inserts `role = 'user'` even when `raw_user_meta_data` contains `{"role": "super_admin"}`;
  - deleting an `auth.users` row cascades to `profiles`.
- FoodAI tests use a local Postgres or mocks. No Supabase secret key in tests, CI or the repo.
