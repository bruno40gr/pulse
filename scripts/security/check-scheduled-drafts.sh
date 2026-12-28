#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# Reuse the project's isolated postgres and two-student fixture. Freeze only the scheduler clock.
tmp=$(mktemp scripts/security/queue-test.XXXXXX)
trap 'rm -f "$tmp"' EXIT
sed '/^{$/,$d' scripts/security/check-contact-cycle-install.sh > "$tmp"
cat >> "$tmp" <<'TEST'
sed "s/statement_timestamp()/current_setting('test.clock')::timestamptz/g" supabase/pending/scheduled-drafts.sql | sql
{
  echo "begin; set local plpgsql.check_asserts=on; set local test.clock='2027-01-01 07:59+00';"
  node scripts/security/contact-assignment-fixture.cjs
  cat <<'SQL'
insert into tenants select (doc#>>'{summary,tenant}')::uuid from reviewed_batch;
insert into roles select id,id,'owner' from tenants;
insert into tenant_memberships select id,id,id,'active',false from tenants;
SQL
  sed '/^    perform save_contact_cycle_draft/,$d' scripts/security/contact-assignment-roundtrip.sql
  cat scripts/security/scheduled-drafts-test.sql
  echo 'rollback;'
} | sql
sql < scripts/security/draft-cron-stub.sql
sql < supabase/pending/headliner-draft-job.sql
[[ $(echo "select count(*) from cron.job where not active and schedule='*/15 * * * *' and command like '%00000000-0000-4000-8000-000000000012%'" | sql) = 1 ]]
if failure=$(sql < supabase/pending/headliner-draft-job.sql 2>&1); then exit 1; fi
[[ $failure == *"Job already exists"* ]]
echo "Scheduled draft rehearsal passed"
TEST
bash "$tmp"
