#!/bin/bash
# Rehearse the whole migration tree against a schema baseline, in a throwaway
# Supabase Postgres container. Read-only with respect to every real database.
#
#   bash scripts/security/rehearse-migrations.sh /path/to/schema-baseline.sql
#
# The baseline is the schema-only dump of the current database. It is not in this
# repo (it describes production), so the path is an argument. See
# docs/repository-map.md, Environments.
#
# Exits non-zero when a migration breaks the public schema. Platform-schema noise
# (auth, storage, realtime grants) is expected when replaying a --no-owner dump and
# is not treated as failure.
set -uo pipefail

BASELINE="${1:-}"
[ -s "$BASELINE" ] || { echo "usage: $0 /path/to/schema-baseline.sql" >&2; exit 2; }
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE=supabase/postgres:17.12.0.006
NAME="pulse-rehearse-$$"
LOG="$(mktemp -t pulse-rehearse)"

cleanup() { [ "${KEEP:-0}" = "1" ] || docker rm -f "$NAME" >/dev/null 2>&1; }
trap cleanup EXIT

echo "baseline: $BASELINE"
docker rm -f "$NAME" >/dev/null 2>&1
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=postgres "$IMAGE" >/dev/null || exit 1
# Supabase's image creates its own schemas after accepting connections. Wait for the
# auth schema to exist, not merely for the socket to answer, or the baseline is applied
# into a half-initialised database and silently misses tables.
READY=0
for _ in $(seq 1 60); do
  if [ "$(docker exec "$NAME" psql -U postgres -d postgres -tAc "select count(*) from pg_namespace where nspname = 'auth'" 2>/dev/null | tr -d ' ')" = "1" ]; then READY=1; break; fi
  sleep 1
done
[ "$READY" = "1" ] || { echo "FAIL - database never finished initialising" >&2; exit 1; }
sleep 2

apply() { docker exec -i "$NAME" psql -U postgres -d postgres -q -f - 2>&1; }

apply < "$BASELINE" >> "$LOG"
echo "baseline errors (platform schemas expected): $(grep -c 'ERROR' "$LOG" 2>/dev/null || echo 0)"
for f in "$REPO"/supabase/migrations/*.sql; do
  echo "=== $(basename "$f")" >> "$LOG"
  apply < "$f" >> "$LOG"
done

echo "migrations applied: $(ls "$REPO"/supabase/migrations/*.sql | wc -l | tr -d ' ')"

# The only failure that counts: a migration needing a public object that is absent.
BREACHES="$(grep -oE 'ERROR:  .*public\.[a-z_]+' "$LOG" | sort -u)"
if [ -n "$BREACHES" ]; then
  echo "FAIL - the tree breaches the public schema:"
  printf '%s\n' "$BREACHES" | head -10
  echo "(full log: $LOG)"
  exit 1
fi

IFS='|' read -r TABLES FUNCTIONS <<<"$(docker exec "$NAME" psql -U postgres -d postgres -tAc \
  "select (select count(*) from information_schema.tables where table_schema='public'),
          (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')")"
echo "public tables: $TABLES   public functions: $FUNCTIONS"

MISSING=""
for object in tenants people students enrollments instructors roles tenant_memberships \
              notifications student_accounts gmail_connections band_profiles band_memberships \
              operational_calendar_series operational_calendar_segments operational_calendar_occurrences; do
  [ "$(docker exec "$NAME" psql -U postgres -d postgres -tAc "select to_regclass('public.$object') is not null")" = "t" ] || MISSING="$MISSING $object"
done
[ "$(docker exec "$NAME" psql -U postgres -d postgres -tAc "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='operational_calendar_gateway'")" = "1" ] || MISSING="$MISSING operational_calendar_gateway()"

if [ -n "$MISSING" ]; then echo "FAIL - missing after the tree:$MISSING"; exit 1; fi

echo "PASS - the tree builds the public schema from this baseline."
rm -f "$LOG"
