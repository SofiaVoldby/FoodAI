// Worked example 1: static review of a SQL migration for role-escalation holes in public.profiles.
// Rules come from docs/07-authentication-and-roles.md §7.6 (D8, D10) and the Supabase docs:
//   - RLS guide: "Adding policies doesn't take those grants back." (revoke all, then grant select)
//   - managing-user-data: "Don't use user metadata ... in RLS policies or authorization logic."
//   - RLS guide: never put a security definer function in an exposed schema.
// FoodAI rules: one select-own policy; signup trigger hardcodes 'user'; guard trigger is SECURITY INVOKER;
// no role promotion in the repo (D10 is Dashboard-only).
//
// Run:  node 01-role-escalation-checklist.mjs                 (self-test on good and bad samples)
//       node 01-role-escalation-checklist.mjs <file.sql> ...  (review real migrations; exit 1 on findings)
// Node 20+, no dependencies. This is a reviewer's aid, not a SQL parser: a clean result does not replace
// the pgTAP attack tests (docs/07 §7.6.3). Pass all migrations that touch profiles together, in order.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Split SQL into statements, dropping comments, respecting '…', "…" and $tag$…$tag$ quoting. */
export function splitStatements(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const two = sql.slice(i, i + 2);
    if (two === '--') { while (i < sql.length && sql[i] !== '\n') i++; continue; }
    if (two === '/*') { const end = sql.indexOf('*/', i + 2); i = end === -1 ? sql.length : end + 2; cur += ' '; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) { if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; } j++; }
      cur += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) { const end = sql.indexOf(m[0], i + m[0].length); const stop = end === -1 ? sql.length : end + m[0].length; cur += sql.slice(i, stop); i = stop; continue; }
    }
    if (c === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; i++; continue; }
    cur += c; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.map((s) => s.replace(/\s+/g, ' ').toLowerCase());
}

const PROFILES = String.raw`(?:public\.)?"?profiles"?`;
const CLIENT_ROLES = /\b(anon|authenticated|public)\b/;
const METADATA = /raw_user_meta_data|raw_app_meta_data|user_metadata|app_metadata/;

/** Returns [{ rule, severity: 'blocking'|'should-fix', detail }]. Empty array = no findings. */
export function checkProfilesMigration(sql) {
  const st = splitStatements(sql);
  const findings = [];
  const add = (rule, severity, detail) => findings.push({ rule, severity, detail });
  const on = (re) => st.filter((s) => re.test(s));

  // --- Table, RLS and grants -------------------------------------------------------------------
  if (!on(new RegExp(String.raw`^create table (if not exists )?${PROFILES} `)).length)
    add('TABLE', 'should-fix', 'no create table public.profiles in the reviewed SQL (pass the migration that creates it)');
  const create = on(new RegExp(String.raw`^create table (if not exists )?${PROFILES} `))[0] ?? '';
  if (create && !/role text not null default 'user' check \(role in \('user', ?'super_admin'\)\)/.test(create))
    add('ROLE_COLUMN', 'should-fix', "role must be: text not null default 'user' check (role in ('user','super_admin'))");
  if (!on(new RegExp(String.raw`^alter table ${PROFILES} enable row level security$`)).length)
    add('RLS_ENABLED', 'blocking', 'alter table public.profiles enable row level security is missing');
  if (on(new RegExp(String.raw`^alter table ${PROFILES} (disable|no force) row level security`)).length || on(/\bbypassrls\b/).length)
    add('RLS_DISABLED', 'blocking', 'RLS disabled or a role given BYPASSRLS');

  const revokes = on(new RegExp(String.raw`^revoke all( privileges)? on (table )?${PROFILES} from `));
  const revoked = revokes.join(' ');
  if (!/\banon\b/.test(revoked) || !/\bauthenticated\b/.test(revoked))
    add('REVOKE_ALL', 'blocking', 'need "revoke all on table public.profiles from anon, authenticated" (defaults include insert/update/delete/truncate)');
  if (!/\bservice_role\b/.test(revoked))
    add('REVOKE_SERVICE_ROLE', 'should-fix', 'revoke service_role too, so a leaked secret key cannot write roles (grants still apply to it)');

  for (const g of on(new RegExp(String.raw`^grant .* on (table )?${PROFILES} to `))) {
    const [, privs, roles] = /^grant (.*?) on .*? to (.*)$/.exec(g);
    if (/\b(insert|update|delete|truncate|all|trigger|references)\b/.test(privs) && CLIENT_ROLES.test(roles))
      add('NO_WRITE_GRANT', 'blocking', `write grant to a client role: ${g}`);
    if (/\banon\b|\bpublic\b/.test(roles))
      add('NO_ANON_GRANT', 'blocking', `grant to anon/public: ${g}`);
  }
  for (const g of on(/^grant usage on schema private to /))
    if (CLIENT_ROLES.test(g)) add('PRIVATE_SCHEMA', 'should-fix', `client role given usage on schema private: ${g}`);

  // --- Policies ---------------------------------------------------------------------------------
  const policies = on(new RegExp(String.raw`^create policy .* on ${PROFILES}( |$)`));
  let selectOwn = 0;
  for (const p of policies) {
    const cmd = (/ for (select|insert|update|delete|all)\b/.exec(p) ?? [, 'all'])[1];
    const to = (/ to (.*?)( using | with check |$)/.exec(p) ?? [, 'public'])[1];
    const using = (/ using (.*?)( with check |$)/.exec(p) ?? [, ''])[1];
    if (cmd !== 'select') add('WRITE_POLICY', 'blocking', `only a select policy is allowed (found "for ${cmd}"): ${p}`);
    if (/\b(anon|public)\b/.test(to) || !/\bauthenticated\b/.test(to)) add('POLICY_ROLE', 'blocking', `policy must be "to authenticated" only: ${p}`);
    if (METADATA.test(p) || /auth\.jwt\(\)/.test(p)) add('NO_METADATA', 'blocking', `policy reads JWT/metadata: ${p}`);
    const ownRow = /\(\s*(select )?auth\.uid\(\)\s*\)\s*=\s*id\b|\bid\s*=\s*\(\s*(select )?auth\.uid\(\)\s*\)/.test(using);
    if (!ownRow || /\bor\b|\btrue\b|is null/.test(using)) add('POLICY_OWN_ROW', 'blocking', `using must be exactly (select auth.uid()) = id: ${p}`);
    else if (cmd === 'select') selectOwn++;
  }
  if (selectOwn !== 1) add('SELECT_OWN', 'should-fix', `expected exactly one select-own policy, found ${selectOwn} (requireRole reads the role through RLS)`);

  // --- Functions --------------------------------------------------------------------------------
  const fns = new Map();
  for (const f of on(/^create (or replace )?function /)) {
    const name = /^create (?:or replace )?function ([\w."]+)\s*\(/.exec(f)[1].replace(/"/g, '');
    fns.set(name, f);
    const definer = /\bsecurity definer\b/.test(f);
    if (definer && !/set search_path (=|to) ''/.test(f))
      add('SEARCH_PATH', 'should-fix', `${name}: security definer needs set search_path = ''`);
    const bare = name.replace(/^public\./, '').replace(/\./g, '\\.');
    const revokedExec = on(new RegExp(String.raw`^revoke (execute|all) on function (public\.)?${bare}\s*\(.*\) from `))
      .some((r) => { const from = r.slice(r.lastIndexOf(' from ')); return /\bpublic\b/.test(from) && /\banon\b/.test(from) && /\bauthenticated\b/.test(from); });
    if (definer && (name.startsWith('public.') || !name.includes('.')) && !revokedExec)
      add('NO_PUBLIC_DEFINER', 'should-fix', `${name}: security definer function in an exposed schema is callable over the Data API unless execute is revoked from public, anon, authenticated`);
  }

  // --- Triggers ---------------------------------------------------------------------------------
  const triggers = on(/^create (or replace )?(constraint )?trigger /).map((t) => {
    const m = /trigger \S+ (before|after) (.+?) on ([\w."]+) .*execute (?:function|procedure) ([\w."]+)\s*\(/.exec(t) ?? [];
    return { when: m[1], events: m[2] ?? '', table: (m[3] ?? '').replace(/"/g, ''), fn: (m[4] ?? '').replace(/"/g, '') };
  });

  const signup = triggers.find((t) => t.table === 'auth.users' && t.when === 'after' && /insert/.test(t.events));
  const signupBody = signup ? fns.get(signup.fn) : undefined;
  if (!signup || !signupBody) add('SIGNUP_TRIGGER', 'should-fix', 'no after-insert trigger on auth.users with its function in this SQL');
  else {
    if (METADATA.test(signupBody)) add('NO_METADATA', 'blocking', `${signup.fn} reads user/app metadata`);
    const ins = new RegExp(String.raw`insert into ${PROFILES} \(([^)]*)\) values \((.*?)\)`).exec(signupBody);
    if (!ins) add('SIGNUP_ROLE', 'blocking', `${signup.fn} does not insert into public.profiles with an explicit column list`);
    else {
      const cols = ins[1].split(',').map((s) => s.trim());
      const vals = ins[2].split(/,(?![^(]*\))/).map((s) => s.trim());
      const r = cols.indexOf('role');
      if (r !== -1 && vals[r] !== "'user'") add('SIGNUP_ROLE', 'blocking', `${signup.fn} sets role to ${vals[r]} (must be the literal 'user')`);
    }
  }

  const guard = triggers.find((t) => t.table.endsWith('profiles') && t.when === 'before' && /update/.test(t.events));
  const guardBody = guard ? fns.get(guard.fn) : undefined;
  if (!guard || !guardBody) add('GUARD_TRIGGER', 'should-fix', 'no before-update guard trigger on public.profiles (defence in depth, D8)');
  else {
    if (/\bsecurity definer\b/.test(guardBody)) add('GUARD_NOT_DEFINER', 'blocking', `${guard.fn} is security definer: current_user is then the owner and the guard fails open`);
    if (!/current_user/.test(guardBody)) add('GUARD_CHECKS_ROLE', 'should-fix', `${guard.fn} does not look at current_user`);
  }
  // The guard keys on current_user, so it can't see through a SECURITY DEFINER function: inside one, current_user is
  // the owner (postgres) and a role write passes (observed 2026-12-10, docs/07 §7.6.3 W3). Only the signup trigger,
  // which inserts the literal 'user', may be a definer function that writes profiles.
  const WRITES_PROFILES = new RegExp(String.raw`\b(insert into|update|delete from|merge into|truncate( table)?) (only )?${PROFILES}\b`);
  for (const [name, body] of fns) {
    if (/\bsecurity definer\b/.test(body) && name !== signup?.fn && WRITES_PROFILES.test(body))
      add('DEFINER_WRITES_PROFILES', 'blocking', `${name}: security definer function writes public.profiles; the guard trigger sees the owner as current_user and lets a role change through`);
  }
  // A leaked secret key (service_role) with table grants can DELETE a row and INSERT it again as super_admin
  // if the guard only covers UPDATE (observed on PostgreSQL 16, docs/07 §7.6.3 T16).
  if (!/\bservice_role\b/.test(revoked) && !(guard && /insert/.test(guard.events)))
    add('SERVICE_ROLE_INSERT_PATH', 'should-fix', 'service_role keeps grants and the guard ignores INSERT: delete-then-insert as super_admin is possible with a secret key');

  // --- D10: promotion never lives in the repo ----------------------------------------------------
  for (const s of st) {
    if (new RegExp(String.raw`^update ${PROFILES} set .*'super_admin'`).test(s) || (/^insert into /.test(s) && /'super_admin'/.test(s) && /profiles/.test(s)))
      add('NO_PROMOTION_IN_REPO', 'blocking', `role promotion in a migration (D10 is Dashboard-only): ${s.slice(0, 120)}`);
  }
  return findings;
}

// ---- CLI mode: review real files ----
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain && process.argv.length > 2) {
  const sql = process.argv.slice(2).map((f) => readFileSync(f, 'utf8')).join(';\n');
  const f = checkProfilesMigration(sql);
  for (const x of f) console.log(`${x.severity.toUpperCase()} ${x.rule}: ${x.detail}`);
  console.log(f.length ? `${f.length} finding(s)` : 'OK no role-escalation findings');
  process.exit(f.some((x) => x.severity === 'blocking') ? 1 : 0);
}

// ---- Proof (self-test) ----
const GOOD = String.raw`
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  role            text not null default 'user' check (role in ('user', 'super_admin')),
  created_at      timestamptz not null default now(),
  role_updated_at timestamptz
);
revoke all on table public.profiles from anon, authenticated, service_role;
grant select on table public.profiles to authenticated;
alter table public.profiles enable row level security;
create policy "profiles: read own row" on public.profiles for select to authenticated
using ( (select auth.uid()) = id );
create function public.handle_new_user() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  insert into public.profiles (id, role) values (new.id, 'user'); -- metadata ignored on purpose
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated, service_role;
create trigger on_auth_user_created after insert on auth.users
  for each row execute procedure public.handle_new_user();
create function public.profiles_guard_role() returns trigger language plpgsql
security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.role <> 'user' and current_user in ('anon', 'authenticated', 'service_role') then raise exception 'denied'; end if;
    return new;
  end if;
  if new.role is distinct from old.role then
    if current_user in ('anon', 'authenticated', 'service_role') then raise exception 'denied'; end if;
    new.role_updated_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.profiles_guard_role() from public, anon, authenticated, service_role;
create trigger profiles_guard_role before insert or update on public.profiles
  for each row execute function public.profiles_guard_role();
`;

const rules = (sql) => [...new Set(checkProfilesMigration(sql).map((f) => f.rule))].sort();
const swap = (from, to) => { assert.ok(GOOD.includes(from), `fixture anchor missing: ${from}`); return GOOD.replace(from, to); };

// The splitter keeps $$ bodies whole and drops comments.
assert.equal(splitStatements("select 1; create function f() returns int as $$ select 2; $$ language sql; -- x;\nselect ';'").length, 3);

assert.deepEqual(rules(GOOD), [], 'reviewed reference SQL passes');

// The official docs' example policies (update own profile + broad grant) are NOT acceptable for a role table.
assert.deepEqual(rules(GOOD + `
grant select, insert, update, delete on public.profiles to authenticated;
create policy "Users can update their own profile" on public.profiles for update to authenticated
using ( (select auth.uid()) = id ) with check ( (select auth.uid()) = id );`), ['NO_WRITE_GRANT', 'WRITE_POLICY']);

// Signup trigger copying a role from metadata (the escalation D8 forbids).
assert.deepEqual(rules(swap("values (new.id, 'user')", "values (new.id, coalesce(new.raw_user_meta_data ->> 'role', 'user'))")),
  ['NO_METADATA', 'SIGNUP_ROLE']);

assert.deepEqual(rules(swap('alter table public.profiles enable row level security;', '')), ['RLS_ENABLED']);

// D8-literal revoke list leaves truncate/references/trigger (observed in docs/07 W2).
assert.deepEqual(rules(swap('revoke all on table public.profiles from anon, authenticated, service_role;',
  'revoke insert, update, delete on public.profiles from anon, authenticated;')), ['REVOKE_ALL', 'REVOKE_SERVICE_ROLE']);

// Revoke all from anon/authenticated only, with an UPDATE-only guard: a leaked secret key can delete + re-insert.
assert.deepEqual(rules(swap('from anon, authenticated, service_role;', 'from anon, authenticated;')
  .replace('before insert or update on public.profiles', 'before update on public.profiles')),
  ['REVOKE_SERVICE_ROLE', 'SERVICE_ROLE_INSERT_PATH']);

// Guard written as security definer fails open (observed in docs/07 W1).
assert.deepEqual(rules(swap('security invoker', 'security definer')), ['GUARD_NOT_DEFINER']);

// "or auth.uid() is null" and policies without a to-clause.
assert.deepEqual(rules(swap('using ( (select auth.uid()) = id );', 'using ( auth.uid() is null or (select auth.uid()) = id );')),
  ['POLICY_OWN_ROW', 'SELECT_OWN']);
assert.deepEqual(rules(swap('for select to authenticated', 'for select')), ['POLICY_ROLE']);
assert.deepEqual(rules(GOOD + `create policy "admins" on public.profiles for select to authenticated
using ( (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin' );`), ['NO_METADATA', 'POLICY_OWN_ROW']);

// Security definer trigger function in the exposed public schema without revoking execute.
assert.deepEqual(rules(swap('revoke execute on function public.handle_new_user() from public, anon, authenticated, service_role;', '')),
  ['NO_PUBLIC_DEFINER']);

// Hardcoding the first admin in a migration (D10 says Dashboard only).
assert.deepEqual(rules(GOOD + `update public.profiles set role = 'super_admin' where id = '11111111-1111-1111-1111-111111111111';`),
  ['NO_PROMOTION_IN_REPO']);
assert.deepEqual(rules(GOOD + 'grant select on public.profiles to anon;'), ['NO_ANON_GRANT']);

// A later "helper" RPC that writes profiles as security definer walks past the current_user guard (W3).
assert.deepEqual(rules(GOOD + `create function public.set_role(uid uuid, r text) returns void language sql
security definer set search_path = '' as $$ update public.profiles set role = r where id = uid $$;
grant execute on function public.set_role(uuid, text) to authenticated;`), ['DEFINER_WRITES_PROFILES', 'NO_PUBLIC_DEFINER']);

// Keep docs/07 honest: its block must pass the checker AND be the production migration, statement for statement
// (comments and whitespace ignored). Skipped if the repo isn't next to us.
const doc = new URL('../../../docs/07-authentication-and-roles.md', import.meta.url);
const migration = new URL('../../../supabase/migrations/20261210120000_profiles_roles.sql', import.meta.url);
if (existsSync(doc)) {
  const md = readFileSync(doc, 'utf8');
  const block = /<!-- reference-sql:start -->\s*```sql\n([\s\S]*?)```\s*<!-- reference-sql:end -->/.exec(md);
  assert.ok(block, 'docs/07 reference-sql block not found');
  assert.deepEqual(rules(block[1]), [], 'docs/07 §7.6 reference SQL passes the checker');
  if (existsSync(migration)) {
    const prod = readFileSync(migration, 'utf8');
    assert.deepEqual(rules(prod), [], 'production migration passes the checker');
    assert.deepEqual(splitStatements(block[1]), splitStatements(prod),
      'docs/07 §7.6 SQL drifted from supabase/migrations/20261210120000_profiles_roles.sql (the migration is the source of truth)');
    console.log('OK docs/07 §7.6 SQL passes and matches the production migration statement for statement');
  } else console.log('OK docs/07 reference SQL passes');
}
console.log('OK role-escalation checker: reference SQL clean; 13 bad migrations caught (policies, grants, metadata, guard, definer bypass, promotion)');
