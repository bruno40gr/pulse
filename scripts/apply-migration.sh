#!/bin/bash
# Apply one migration to ODEON MAIN (production) in a single transaction.
#
#   bash scripts/apply-migration.sh supabase/migrations/<file>.sql
#
# It asks for the MAIN database password (Supabase -> project settings -> Database) and writes
# nothing if the migration fails. Set PGPASSWORD to skip the prompt. Set PGHOST, PGPORT, PGUSER
# or PGDATABASE to target another database; that is how this script is checked against a local
# container before it is trusted with MAIN.
#
# The CLI is not used here: `supabase/.temp/linked-project.json` points at Odeon-staging
# (xpnygavujqmzkdmcktdm), so `db push --remote` would migrate staging. MAIN is
# postgres.jbrntsxmibfldocsuslt on the us-west-1 pooler, and this script refuses staging.
set -eu
umask 077

MIGRATION="${1:?usage: scripts/apply-migration.sh <migration.sql>}"
[ -s "$MIGRATION" ] || { echo "STOP: $MIGRATION is missing or empty." >&2; exit 1; }
FILE="$(cd "$(dirname "$MIGRATION")" && pwd)/$(basename "$MIGRATION")"

D="${DOCKER:-/Applications/Docker.app/Contents/Resources/bin/docker}"
HOST="${PGHOST:-aws-1-us-west-1.pooler.supabase.com}"
PORT="${PGPORT:-5432}"
ROLE="${PGUSER:-postgres.jbrntsxmibfldocsuslt}"
DATABASE="${PGDATABASE:-postgres}"
CERT="${MAIN_CA_CERT:-/Users/brunowong/Downloads/odeon-main-ca.crt}"

case "$ROLE" in
  *xpnygavujqmzkdmcktdm)
    echo "STOP: $ROLE is the STAGING database. MAIN is postgres.jbrntsxmibfldocsuslt." >&2
    exit 1
    ;;
esac

POOLER=0
case "$HOST" in
  *pooler.supabase.com) POOLER=1 ;;
esac

MOUNTS=(--mount "type=bind,source=$FILE,target=/migration.sql,readonly")
ENVS=(-e PGCONNECT_TIMEOUT=15)
if [ "$POOLER" = 1 ]; then
  [ -s "$CERT" ] || { echo "STOP: missing $CERT" >&2; exit 1; }
  MOUNTS+=(--mount "type=bind,source=$CERT,target=/tmp/server-ca.crt,readonly")
  ENVS+=(-e PGSSLMODE=verify-full -e PGSSLROOTCERT=/tmp/server-ca.crt)
fi

PASSWORD_FLAG=-W
TTY_FLAG=-t
if [ -n "${PGPASSWORD:-}" ]; then
  PASSWORD_FLAG=-w
  TTY_FLAG=
  ENVS+=(-e PGPASSWORD)
fi

echo "target: $ROLE@$HOST:$PORT/$DATABASE"
echo "file:   $FILE"
echo "sha256: $(shasum -a 256 "$FILE" | cut -d' ' -f1)"

"$D" run --rm -i ${TTY_FLAG} "${MOUNTS[@]}" "${ENVS[@]}" postgres:17 \
  psql -X "$PASSWORD_FLAG" -v ON_ERROR_STOP=1 --single-transaction -P pager=off \
  -h "$HOST" -p "$PORT" -U "$ROLE" -d "$DATABASE" -f /migration.sql

echo "applied: $(basename "$FILE") committed as one transaction."
