-- STUB of Supabase's auth schema, for local testing only. It is NOT Supabase's real schema: on a Supabase project
-- the auth schema, auth.users, auth.uid() and the anon/authenticated/service_role roles already exist and are
-- managed by Supabase. Never run this file against a Supabase project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;   -- exists on Supabase; FoodAI never creates a key for it (D9)
create schema auth;
create table auth.users (
  id                 uuid primary key,
  email              text,
  raw_user_meta_data jsonb
);
-- Supabase's auth.uid() reads the `sub` claim of the request JWT. PostgREST exposes it as a setting; this stub reads
-- request.jwt.claim.sub and returns null when it is missing (like an anon request).
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Imitate Supabase's default grants on new tables in public (rls.md: "Every privilege" for all three roles),
-- so the migration's REVOKE is really tested.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
