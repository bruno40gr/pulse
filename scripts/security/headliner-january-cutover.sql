-- Read-only Headliner January 2027 cutover evidence. Aggregate counts only.
-- A reviewed historical snapshot is dated evidence. Never post its balance.
begin read only;
with terms as (
  select * from public.contact_billing_terms
  where tenant_id='00000000-0000-0000-0000-000000000001'
    and starts_on<'2027-02-01' and (ends_before is null or ends_before>'2027-01-01')
), planning as (
  -- Only the two owner-approved cutover batches. No signature or debit authority
  -- is inferred from the planning assumption. Recheck any end date at runtime.
  select t.account_id,t.enrollment_id
  from terms t join public.contact_billing_links l using(tenant_id,account_id,student_id,enrollment_id)
  join public.enrollments e on e.tenant_id=t.tenant_id and e.id=t.enrollment_id and e.student_id=t.student_id
  where l.approved_by is not null and l.approval is not null and l.recorded_at in
    (timestamptz '2026-12-28 00:07:14.057359+00',timestamptz '2026-12-28 00:40:28.032398+00')
    and e.status='active' and coalesce(lower(e.custom_fields->>'status'),'active')='active'
    and public.contact_subscription_covers_period(e.custom_fields->>'ended_at',t.ends_before,
      date '2027-01-01',date '2027-02-01')
), scoped as (
  select distinct tenant_id,account_id from terms
), history as (
  select distinct on (tenant_id,account_id) s.*
  from public.opus_billing_snapshots s join scoped using(tenant_id,account_id)
  where as_of<'2027-01-01'
  order by tenant_id,account_id,as_of desc
), details as (
  select tenant_id,account_id,as_of,count(*) invoices,sum(remaining_cents) remaining,
    count(*) filter(where remaining_cents is null or (remaining_cents>0 and payer_id is null)) unresolved,
    count(*) filter(where due>='2027-01-01') future_due
  from history join public.opus_billing_invoices using(tenant_id,account_id,as_of)
  group by tenant_id,account_id,as_of
), separate_history as (
  -- Only known, unlinked à la carte items. Missing detail stays unresolved.
  select i.remaining_cents,i.due
  from history h join public.opus_billing_invoices i using(tenant_id,account_id,as_of)
  join public.opus_invoice_fields f using(tenant_id,account_id,as_of,invoice_id)
  where h.reviewed and i.remaining_cents>0 and i.due<date '2027-01-01'
    and cardinality(f.subscription_refs)=0 and f.description ilike '%a la carte%'
), accepted as (
  select distinct i.tenant_id,i.account_id from public.account_invitations i
  join public.account_holders h using(tenant_id,account_id,person_id)
  join public.terms_versions v on v.tenant_id=i.tenant_id and v.version=i.terms_version
  where i.revoked_at is null and i.accepted_at<=now()
    and i.accepted_terms_sha256=encode(sha256(convert_to(v.body_md,'UTF8')),'hex')
), period_check as (
  select t.enrollment_id,count(p.id) periods,count(c.invoice_id) covered,
    count(p.id) filter(where p.issue_date='2027-01-01' and p.service_start='2027-01-01'
      and p.service_end='2027-02-01') full_month
  from terms t left join public.contact_billing_periods p on p.enrollment_id=t.enrollment_id
    and p.service_start<'2027-02-01' and p.service_end>'2027-01-01'
  left join public.contact_tuition_coverage c on c.period_id=p.id
  group by t.enrollment_id
)
select (select count(*) from terms) agreements,
  (select count(*) from period_check where periods=1 and full_month=1) january_periods,
  (select sum(covered) from period_check) existing_coverage,
  count(*) accounts,count(accepted.account_id) accepted_accounts,
  (select count(*) from planning) grandfathered_for_planning,
  (select count(distinct account_id) from planning) planning_accounts,
  (select count(*) from separate_history) separate_historical_items,
  (select coalesce(sum(remaining_cents),0) from separate_history) separate_historical_cents,
  min(h.as_of) oldest_snapshot,max(h.as_of) newest_snapshot,
  count(*) filter(where h.reviewed is true and h.balance_cents=0) reviewed_zero,
  count(*) filter(where h.reviewed is true and h.balance_cents>0) reviewed_open,
  sum(h.balance_cents) filter(where h.reviewed is true) historical_cents,
  count(*) filter(where h.reviewed is not true or h.invoice_count is distinct from coalesce(d.invoices,0)
    or h.balance_cents is distinct from coalesce(d.remaining,0) or d.unresolved>0) incomplete_accounts,
  sum(d.future_due) historical_invoices_due_from_january
from scoped left join history h using(tenant_id,account_id)
left join details d using(tenant_id,account_id,as_of)
left join accepted using(tenant_id,account_id);
commit;
