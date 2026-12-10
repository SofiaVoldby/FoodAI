-- Worked example 1 (part 2 of 2): proofs for 01-profiles-rls.sql. Run by 01-check-rls.sh (ON_ERROR_STOP).
-- Each DO block raises 'FAIL: …' if the database lets something through that it must refuse.
-- "set role authenticated" + request.jwt.claim.sub imitates a PostgREST request made with user A's access token.
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
set client_min_messages = warning;

-- (1) Sign-up as the Auth service would do it, with a forged role in user metadata.
insert into auth.users (id, email, raw_user_meta_data) values
  (:'A', 'a@example.test', '{"role":"super_admin"}'),
  (:'B', 'b@example.test', '{}');
do $$ begin
  if (select role from public.profiles where id = '00000000-0000-0000-0000-00000000000a') <> 'user'
    then raise exception 'FAIL: signup metadata set the role'; end if;
  if (select count(*) from public.profiles) <> 2 then raise exception 'FAIL: trigger did not create profiles'; end if;
end $$;

-- (2) anon (signed out) can't read anything: no grant at all.
set role anon;
do $$ begin
  perform 1 from public.profiles; raise exception 'FAIL: anon can read profiles';
exception when insufficient_privilege then null; end $$;
reset role;

-- (3) authenticated as user A.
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
do $$ begin   -- client-side profile insert (e.g. a second row, or after deleting the first)
  insert into public.profiles (id, role) values ('00000000-0000-0000-0000-00000000000a', 'super_admin');
  raise exception 'FAIL: A could INSERT into profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin
  delete from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'FAIL: A could DELETE from profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin   -- TRUNCATE ignores RLS, so only the revoked grant stops it
  truncate public.profiles;
  raise exception 'FAIL: A could TRUNCATE profiles';
exception when insufficient_privilege then null; end $$;
do $$ begin   -- the security definer signup function is not callable directly
  perform public.handle_new_user();
  raise exception 'FAIL: handle_new_user() callable';
exception when insufficient_privilege or feature_not_supported then null; end $$;
reset role;

-- (4) Defence in depth: someone mistakenly adds an UPDATE grant + policy. The guard trigger still refuses a role
--     change from the app role. Done in a transaction and rolled back, so the mistake never persists.
begin;
grant update on public.profiles to authenticated;
create policy "MISTAKE: update own row" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
set local role authenticated;
do $$
declare n int;
begin
  begin
    update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'FAIL: guard trigger let authenticated change role';
  exception when insufficient_privilege then
    if sqlerrm not like 'role changes are only allowed%' then
      raise exception 'FAIL: blocked by something other than the guard trigger: %', sqlerrm;
    end if;
  end;
  -- the mistaken policy would allow a no-op update of other columns; role stays untouched
  update public.profiles set created_at = created_at where id = '00000000-0000-0000-0000-00000000000a';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: test setup, mistaken policy not active'; end if;
end $$;
rollback;

-- (5) D10: the owner (Dashboard SQL editor runs as postgres) promotes A. Works, and is stamped.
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

-- (6) After promotion, A (as authenticated) reads super_admin from its own row: what requireRole sees.
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
do $$ begin
  if (select role from public.profiles) <> 'super_admin' then raise exception 'FAIL: A does not see new role'; end if;
end $$;
reset role;

-- (7) Deleting the auth user cascades to the profile.
delete from auth.users where id = :'B';
do $$ begin
  if exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000b')
    then raise exception 'FAIL: profile survived user deletion'; end if;
end $$;
