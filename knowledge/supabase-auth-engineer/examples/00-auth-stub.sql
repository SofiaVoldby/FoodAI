-- STUB of Supabase's auth schema, for local testing only. It is NOT Supabase's real schema: on a Supabase project
-- the auth schema, auth.users, auth.uid() and the anon/authenticated/service_role/supabase_auth_admin roles already
-- exist and are managed by Supabase. Never run this file against a Supabase project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;   -- exists on Supabase; FoodAI never creates a key for it (D9)
create role supabase_auth_admin nologin;      -- the role Supabase Auth uses to write auth.users (stand-in)
create schema auth;
create table auth.users (
  id                 uuid primary key,
  email              text,
  raw_user_meta_data jsonb,
  raw_app_meta_data  jsonb
);
-- Sign-ups are inserted by the Auth service, not by postgres. It gets no rights on schema public, so the test also
-- shows the signup trigger works without them.
grant usage on schema auth to supabase_auth_admin;
grant select, insert, delete on auth.users to supabase_auth_admin;
-- Supabase's auth.uid() reads the `sub` claim of the request JWT. PostgREST exposes it as a setting; this stub reads
-- request.jwt.claim.sub and returns null when it is missing (like an anon request).
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Imitate Supabase's default privileges on new objects in public (rls guide: new tables start with every privilege
-- for all three roles; ⚠️ that new functions are executable by all three is assumed here, not verified: it is the
-- worst case), so the migration's REVOKEs are really tested.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
