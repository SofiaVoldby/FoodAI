-- Worked example 1 (part 2 of 2): proofs for the profiles migration. Run by 01-check-rls.sh (ON_ERROR_STOP) after
-- the migration was applied to a database that already had user P (to prove the backfill).
-- Works for both supabase/migrations/20261210120000_profiles_roles.sql (source of truth) and 01-profiles-rls.sql.
-- Each DO block raises 'FAIL: …' if the database lets something through that it must refuse.
-- "set role authenticated" + request.jwt.claim.sub imitates a PostgREST request made with user A's access token.
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
set client_min_messages = warning;

-- (0) Backfill: user P existed before the migration (with a forged role in both metadata fields) and got 'user'.
do $$ begin
  if (select role from public.profiles where id = '00000000-0000-0000-0000-0000000000ee') is distinct from 'user'
    then raise exception 'FAIL: backfill did not give the pre-existing user a user profile'; end if;
  if exists (select 1 from auth.users u left join public.profiles p on p.id = u.id where p.id is null)
    then raise exception 'FAIL: an auth user has no profile after the backfill'; end if;
end $$;

-- (1) Sign-up as the Auth service does it (as supabase_auth_admin, which has no rights on schema public), with a
--     forged role in user AND app metadata, plus odd metadata that must not block sign-up.
set role supabase_auth_admin;
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  (:'A', 'a@example.test', '{"role":"super_admin"}', '{"role":"super_admin"}'),
  (:'B', 'b@example.test', '{}', null),
  ('00000000-0000-0000-0000-0000000000c1', 'c1@example.test', null, null),
  ('00000000-0000-0000-0000-0000000000c2', 'c2@example.test', '[1,2]', '"x"'),
  ('00000000-0000-0000-0000-0000000000c3', 'c3@example.test', '{"role":123,"id":"not-a-uuid"}', '{"role":["super_admin"]}'),
  ('00000000-0000-0000-0000-0000000000c4', 'c4@example.test', jsonb_build_object('role', repeat('x', 100000)), '{}');
reset role;
do $$ begin
  if exists (select 1 from public.profiles where role <> 'user')
    then raise exception 'FAIL: signup metadata set a role'; end if;
  if (select count(*) from public.profiles) <> 7 then raise exception 'FAIL: trigger did not create every profile'; end if;
end $$;

-- (2) Structure: RLS on, exactly one select-own policy, grants, function security and EXECUTE.
do $$
declare r text; p text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass)
    then raise exception 'FAIL: RLS is off'; end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles') <> 1
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles'
                     and cmd = 'SELECT' and roles = '{authenticated}' and with_check is null)
    then raise exception 'FAIL: expected exactly one SELECT policy to authenticated'; end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
      if has_table_privilege(r, 'public.profiles', p) <> (r = 'authenticated' and p = 'SELECT')
        then raise exception 'FAIL: % has wrong % privilege on profiles', r, p; end if;
    end loop;
    if has_function_privilege(r, 'public.handle_new_user()', 'EXECUTE')
       or has_function_privilege(r, 'public.profiles_guard_role()', 'EXECUTE')
      then raise exception 'FAIL: % can execute a trigger function', r; end if;
  end loop;
  if (select prosecdef from pg_proc where oid = 'public.profiles_guard_role()'::regprocedure)
    then raise exception 'FAIL: guard is security definer (fails open)'; end if;
  if not (select prosecdef and proconfig @> array['search_path=""']
            from pg_proc where oid = 'public.handle_new_user()'::regprocedure)
    then raise exception 'FAIL: signup function must be security definer with search_path = '''''; end if;
end $$;

-- (3) anon (signed out) can't read anything: no grant at all.
set role anon;
do $$ begin
  perform 1 from public.profiles; raise exception 'FAIL: anon can read profiles';
exception when insufficient_privilege then null; end $$;
reset role;

-- (4) authenticated as user A: own row only; every write path denied.
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
do $$
declare n int; r text;
begin
  select count(*) into n from public.profiles;
  if n <> 1 then raise exception 'FAIL: A sees % rows, expected only own row', n; end if;
  select role into r from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
  if r is distinct from 'user' then raise exception 'FAIL: A cannot read own row'; end if;
  select count(*) into n from public.profiles where id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'FAIL: A can read B''s row'; end if;
end $$;
do $$ begin   -- self-promotion
  update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'FAIL: A could run UPDATE on profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin   -- client-side profile insert / upsert
  insert into public.profiles (id, role) values ('00000000-0000-0000-0000-00000000000a', 'super_admin')
    on conflict (id) do update set role = excluded.role;
  raise exception 'FAIL: A could INSERT/upsert into profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin
  delete from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'FAIL: A could DELETE from profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin   -- TRUNCATE ignores RLS, so only the revoked grant stops it
  truncate public.profiles;
  raise exception 'FAIL: A could TRUNCATE profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin   -- the trigger functions are not callable directly
  perform public.handle_new_user();
  raise exception 'FAIL: handle_new_user() callable';
exception when insufficient_privilege or feature_not_supported then null; end $$;
do $$ begin
  perform public.profiles_guard_role();
  raise exception 'FAIL: profiles_guard_role() callable';
exception when insufficient_privilege or feature_not_supported then null; end $$;
reset role;

-- (5) A leaked secret key (service_role, BYPASSRLS) still has no grant: no read, no role change.
set role service_role;
do $$ begin
  update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'FAIL: service_role could UPDATE profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform 1 from public.profiles; raise exception 'FAIL: service_role can read profiles';
exception when insufficient_privilege then null; end $$;
reset role;

-- (6) Defence in depth: someone mistakenly adds write grants + policies. The guard trigger still refuses a role
--     change, and delete-then-reinsert as super_admin, from the app role. Rolled back, so the mistake never persists.
begin;
grant insert, update, delete on public.profiles to authenticated;
create policy "MISTAKE: update own row" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "MISTAKE: insert own row" on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);
create policy "MISTAKE: delete own row" on public.profiles for delete to authenticated
  using ((select auth.uid()) = id);
set local role authenticated;
do $$
declare n int;
begin
  begin
    update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'FAIL: guard trigger let authenticated change role';
  exception when insufficient_privilege then
    if sqlerrm not like 'role changes are only allowed%' then
      raise exception 'FAIL: update blocked by something other than the guard trigger: %', sqlerrm;
    end if;
  end;
  -- the mistaken policy would allow a no-op update of other columns; role stays untouched
  update public.profiles set created_at = created_at where id = '00000000-0000-0000-0000-00000000000a';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: test setup, mistaken update policy not active'; end if;
  delete from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: test setup, mistaken delete policy not active'; end if;
  begin
    insert into public.profiles (id, role) values ('00000000-0000-0000-0000-00000000000a', 'super_admin');
    raise exception 'FAIL: guard trigger let authenticated insert a super_admin row';
  exception when insufficient_privilege then
    if sqlerrm not like 'role changes are only allowed%' then
      raise exception 'FAIL: insert blocked by something other than the guard trigger: %', sqlerrm;
    end if;
  end;
end $$;
rollback;

-- (6b) T16/T17: even if service_role (a leaked secret key, BYPASSRLS) got its default grants back, it can't
--      delete a profile and re-insert it as super_admin (guard fires on INSERT), nor promote by UPDATE.
--      A plain 'user' re-insert still works for it, so the guard targets the role only. Rolled back.
begin;
grant select, insert, update, delete on public.profiles to service_role;
set local role service_role;
do $$
declare n int;
begin
  delete from public.profiles where id = '00000000-0000-0000-0000-0000000000c1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: test setup, service_role delete did not run'; end if;
  begin
    insert into public.profiles (id, role) values ('00000000-0000-0000-0000-0000000000c1', 'super_admin');
    raise exception 'FAIL: T16 service_role re-inserted a profile as super_admin';
  exception when insufficient_privilege then
    if sqlerrm not like 'role changes are only allowed%' then
      raise exception 'FAIL: T16 insert blocked by something other than the guard: %', sqlerrm;
    end if;
  end;
  insert into public.profiles (id, role) values ('00000000-0000-0000-0000-0000000000c1', 'user');
  begin
    update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-0000000000c1';
    raise exception 'FAIL: T17 service_role promoted by update';
  exception when insufficient_privilege then
    if sqlerrm not like 'role changes are only allowed%' then
      raise exception 'FAIL: T17 update blocked by something other than the guard: %', sqlerrm;
    end if;
  end;
end $$;
rollback;

-- (7) Invented roles fail the check constraint, even for the owner.
do $$ begin
  update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'FAIL: role ''admin'' accepted';
exception when check_violation then null; end $$;

-- (8) D10: the owner (Dashboard SQL editor runs as postgres) promotes A. Works, and is stamped.
update public.profiles set role = 'super_admin', role_updated_at = now()
  where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  if (select role from public.profiles where id = '00000000-0000-0000-0000-00000000000a') <> 'super_admin'
     or (select role_updated_at from public.profiles where id = '00000000-0000-0000-0000-00000000000a') is null
    then raise exception 'FAIL: owner promotion did not work'; end if;
end $$;
-- The trigger stamps role_updated_at even if the lead forgets it in the SQL.
update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if (select role_updated_at from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is null
    then raise exception 'FAIL: role_updated_at not stamped'; end if;
end $$;
-- Nobody can move a profile to another id (not even the owner). Target c9 is a real auth user without a profile, so
-- only the guard (not the foreign key or primary key) can stop the move.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c9', 'c9@example.test');
delete from public.profiles where id = '00000000-0000-0000-0000-0000000000c9';
do $$ begin
  update public.profiles set id = '00000000-0000-0000-0000-0000000000c9' where id = '00000000-0000-0000-0000-0000000000c1';
  raise exception 'FAIL: profiles.id changed';
exception when insufficient_privilege then
  if sqlerrm not like 'profiles.id cannot change%' then raise exception 'FAIL: id change blocked by %', sqlerrm; end if;
end $$;

-- (9) After promotion, A (as authenticated) reads super_admin from its own row: what requireRole sees.
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
do $$ begin
  if (select role from public.profiles) <> 'super_admin' then raise exception 'FAIL: A does not see new role'; end if;
end $$;
reset role;

-- (10) Deleting the auth user cascades to the profile (as the Auth service would delete it).
set role supabase_auth_admin;
delete from auth.users where id = :'B';
reset role;
do $$ begin
  if exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000b')
    then raise exception 'FAIL: profile survived user deletion'; end if;
end $$;
