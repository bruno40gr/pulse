#!/usr/bin/env bash
# Self-contained PostgreSQL rehearsal. No production inputs, network or mounted volumes.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="manual-payments-$$"
docker run --rm --network none -d --name "$db" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
trap 'docker stop -t 1 "$db" >/dev/null' EXIT
sql() { docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres; }
for i in {1..100}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep .1
done
sql <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create table accounts(id uuid primary key, tenant_id uuid, name text);
create table people(id uuid primary key,tenant_id uuid,first_name text,last_name text);
create table students(id uuid primary key, tenant_id uuid, account_id uuid, person_id uuid references people, unique(tenant_id,account_id,id));
create table roles(id uuid,tenant_id uuid,key text);
create table tenant_memberships(id uuid,tenant_id uuid,role_id uuid,status text,legacy_access_enabled boolean);
SQL
sed -n '/^CREATE OR REPLACE FUNCTION public.operational_onboarding_owner(/,/^\$function\$;/p' supabase/migrations/202612070002_native_enrollment_schema.sql | sql
sql < supabase/migrations/202612150001_contact_billing.sql
sql < supabase/migrations/202612160001_contact_invoice_workspace.sql
sql < supabase/pending/contact-manual-payments.sql
sql < scripts/security/manual-payments.sql

# Two separate connections submit the remaining balance with different receipt IDs.
pay() {
  echo "begin; set role service_role; select workspace(payment($1,1500,1500,'Second')); select pg_sleep(.3); commit;" | sql
}
tmp=$(mktemp -d)
trap 'rm -f "$tmp/a" "$tmp/b"; rmdir "$tmp"; docker stop -t 1 "$db" >/dev/null' EXIT
pay 2 >"$tmp/a" 2>&1 & a=$!
pay 3 >"$tmp/b" 2>&1 & b=$!
wins=0
for pid in "$a" "$b"; do
  if wait "$pid"; then wins=$((wins+1)); fi
done
if [[ $wins != 1 ]] || ! grep -q 'payment allocation changed' "$tmp/a" "$tmp/b"; then
  cat "$tmp/a" "$tmp/b"
  exit 1
fi
sql <<'SQL'
do $$
declare result jsonb;
begin
  result:=workspace(null);
  assert result#>>'{charges,0,paid}'='2500';
  assert jsonb_array_length(result->'transactions')=2;
  assert (select count(*)=2 from contact_cash_receipts);
  assert (select sum(cents)=2500 from contact_cash_allocations);
  assert (select count(distinct payer)=2 from contact_cash_receipts);
  perform workspace(payment(1,1000,2500,'First'));
  assert (select count(*)=2 from contact_cash_receipts);
end $$;
SQL
echo 'Manual receipt, retry and concurrent settlement rehearsal passed'
