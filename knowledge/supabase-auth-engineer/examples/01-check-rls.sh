#!/usr/bin/env bash
# Worked example 1: applies the profiles migration to a REAL, throwaway local PostgreSQL and proves the RLS rules.
# Needs PostgreSQL server binaries (initdb, pg_ctl, postgres, pg_dump) and psql, e.g. `apt-get install -y postgresql`.
# Tested with PostgreSQL 16. Set PG_BIN to override where initdb/pg_ctl live.
# Plain Postgres has no Supabase `auth` schema, so 00-auth-stub.sql creates a minimal STUB of it first.
# No Supabase project, no keys, no network. The cluster lives in a temp dir and is deleted at the end.
#
# Run:  bash 01-check-rls.sh                                    (tests 01-profiles-rls.sql, the knowledge copy)
#       MIGRATION=<repo>/supabase/migrations/20261210120000_profiles_roles.sql bash 01-check-rls.sh
#                                                               (tests the production migration, source of truth)
# Steps: stub -> a user signs up BEFORE the migration -> migration sent as ONE query string (like a SQL Editor
# paste) -> second run must abort with the readable pre-flight error and change nothing (pg_dump before == after,
# both as one query and via psql -f without ON_ERROR_STOP) -> 01-check-rls.sql proofs. Also fails if the knowledge
# copy and the production migration differ in any non-comment line.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PROD="$HERE/../../../supabase/migrations/20261210120000_profiles_roles.sql"
MIGRATION="${MIGRATION:-$HERE/01-profiles-rls.sql}"
fail() { echo "FAIL: $*" >&2; exit 1; }
[ -f "$MIGRATION" ] || fail "migration not found: $MIGRATION"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PG_BIN/initdb" ] || fail "initdb not found; install postgresql or set PG_BIN"

# Drift check: the knowledge copy must match the production migration statement for statement.
code_lines() { grep -v -E '^[[:space:]]*(--|$)' "$1"; }
if [ -f "$PROD" ]; then
  diff <(code_lines "$PROD") <(code_lines "$HERE/01-profiles-rls.sql") >/dev/null \
    || fail "01-profiles-rls.sql drifted from supabase/migrations/20261210120000_profiles_roles.sql (non-comment lines differ)"
fi

WORK="$(mktemp -d)"; PORT=$((20000 + RANDOM % 20000))
# initdb refuses to run as root, so use the `postgres` OS user when we are root.
if [ "$(id -u)" = 0 ]; then chown postgres "$WORK"; AS=(runuser -u postgres --); else AS=(); fi
cleanup() { "${AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "${WORK:?}"; }
trap cleanup EXIT

"${AS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"${AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -l "$WORK/log" -w \
  -o "-p $PORT -k $WORK -c listen_addresses=''" start >/dev/null

CONN=(-h "$WORK" -p "$PORT" -U postgres -d postgres)
psql_run() { psql -X -q -v ON_ERROR_STOP=1 "${CONN[@]}" "$@"; }
# Full schema + data dump; drop the random per-run \restrict token newer pg_dump versions print.
dump() { "$PG_BIN/pg_dump" "${CONN[@]}" --no-comments | grep -v -E '^\\(un)?restrict '; }
# The local superuser `postgres` stands in for the Supabase migration/SQL-editor role, which owns the table.
psql_run -f "$HERE/00-auth-stub.sql"

# A user who signed up before the migration (forged role in metadata): the backfill must give them 'user'.
psql_run -c "insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000ee', 'pre@example.test', '{\"role\":\"super_admin\"}', '{\"role\":\"super_admin\"}')"

# First run: the whole file as ONE query string, as the Dashboard SQL Editor sends a pasted script.
psql_run -c "$(cat "$MIGRATION")"

# Second run must abort with the readable error and leave everything exactly as it was.
before="$(dump)"
if out="$(psql_run -c "$(cat "$MIGRATION")" 2>&1)"; then fail "second run (one query) succeeded"; fi
grep -q 'already applied: public.profiles exists. Nothing was changed.' <<<"$out" \
  || fail "second run did not show the readable pre-flight error: $out"
out="$(psql -X -q "${CONN[@]}" -f "$MIGRATION" 2>&1 || true)"   # no ON_ERROR_STOP: commit must turn into rollback
grep -q 'already applied' <<<"$out" || fail "second run (psql -f) did not show the pre-flight error"
grep -q 'current transaction is aborted' <<<"$out" || fail "second run (psql -f) kept executing statements"
[ "$before" = "$(dump)" ] || fail "second run changed the database"

psql_run -o /dev/null -f "$HERE/01-check-rls.sql"
echo "OK RLS on public.profiles [$(basename "$MIGRATION")] (PostgreSQL $("$PG_BIN/postgres" --version | grep -oE '[0-9]+\.[0-9]+' | head -1)): applied as one query; second run aborts with a readable error and changes nothing; pre-existing user backfilled as user; forged/odd signup metadata ignored; one select-own policy; anon/authenticated/service_role grants and EXECUTE checked; A reads only own row; insert/upsert/update/delete/truncate denied; guard blocks role change and delete+reinsert as super_admin (authenticated and service_role, T16/T17) even with mistaken grants; id immutable; owner promotion works and is stamped; delete cascades"
