#!/usr/bin/env bash
# Worked example 1: runs 01-profiles-rls.sql against a REAL, throwaway local PostgreSQL and proves the RLS rules.
# Needs PostgreSQL server binaries (initdb, pg_ctl, postgres) and psql, e.g. `apt-get install -y postgresql`.
# Tested with PostgreSQL 16. Set PG_BIN to override where initdb/pg_ctl live.
# Plain Postgres has no Supabase `auth` schema, so 00-auth-stub.sql creates a minimal STUB of it first.
# No Supabase project, no keys, no network. The cluster lives in a temp dir and is deleted at the end.
# Run: bash 01-check-rls.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PG_BIN/initdb" ] || { echo "FAIL: initdb not found; install postgresql or set PG_BIN" >&2; exit 1; }

WORK="$(mktemp -d)"; PORT=$((20000 + RANDOM % 20000))
# initdb refuses to run as root, so use the `postgres` OS user when we are root.
if [ "$(id -u)" = 0 ]; then chown postgres "$WORK"; AS=(runuser -u postgres --); else AS=(); fi
cleanup() { "${AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "${WORK:?}"; }
trap cleanup EXIT

"${AS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"${AS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -l "$WORK/log" -w \
  -o "-p $PORT -k $WORK -c listen_addresses=''" start >/dev/null

psql_run() { psql -X -q -v ON_ERROR_STOP=1 -h "$WORK" -p "$PORT" -U postgres -d postgres "$@"; }
# The local superuser `postgres` stands in for the Supabase migration/SQL-editor role, which owns the table.
psql_run -f "$HERE/00-auth-stub.sql"
psql_run -f "$HERE/01-profiles-rls.sql"
psql_run -o /dev/null -f "$HERE/01-check-rls.sql"
echo "OK RLS on public.profiles (PostgreSQL $("$PG_BIN/postgres" --version | grep -oE '[0-9]+\.[0-9]+' | head -1)): forged signup role ignored; A reads only own row; anon/insert/update/delete/truncate denied; guard trigger blocks role change even with a mistaken policy; owner promotion works and is stamped; delete cascades"
