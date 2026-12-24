-- Read-only operator report. Bind the school UUID in the first CTE.
-- Counts only. A single catalogue candidate is never evidence of an agreement.
with target as (
  select null::uuid as tenant_id
), active as (
  select e.id, e.service_type, e.instrument, e.custom_fields->>'duration' minutes,
    nullif(btrim(e.custom_fields->>'service_id'),'') service_id,
    nullif(btrim(e.custom_fields->>'plan_id'),'') plan_id,
    n.enrollment_id is not null as linked, t.enrollment_id is not null as has_terms,
    w.state->'setup' setup
  from target x
  join public.enrollments e on e.tenant_id=x.tenant_id
  left join public.students s on s.tenant_id=e.tenant_id and s.id=e.student_id
  left join public.native_enrollment_identities n on
    (n.tenant_id,n.account_id,n.student_id,n.enrollment_id)=(e.tenant_id,s.account_id,s.id,e.id)
  left join public.contact_billing_terms t on
    (t.tenant_id,t.account_id,t.student_id,t.enrollment_id)=(e.tenant_id,s.account_id,s.id,e.id)
  left join public.academy_workspaces w on w.tenant_id=e.tenant_id
  where e.status='active' and coalesce(lower(e.custom_fields->>'status'),'active')='active'
), candidates as (
  select a.*, svc.matches, svc.details, plans.available, plans.allowed
  from active a
  cross join lateral (
    select count(*) matches, (jsonb_agg(item->'values'))->0 details
    from jsonb_array_elements(a.setup->'services') item
    where case when a.service_id is not null then item->>'id'=a.service_id
      else lower(btrim(item#>>'{values,name}'))=lower(btrim(a.instrument)) end
  ) svc
  cross join lateral (
    select count(*) available, count(*) filter (where
      (nullif(svc.details->>'planIds','')::jsonb ? (item->>'id'))) allowed
    from jsonb_array_elements(a.setup->'plans') item
    where item#>>'{values,kind}'='Subscription'
      and item#>>'{values,cadence}' in ('Monthly','Weekly','Every two weeks')
      and (a.plan_id is null or item->>'id'=a.plan_id)
  ) plans
), checks as (
  select *, case
    when has_terms then 'Terms recorded, review coverage'
    when service_type is distinct from 'private' then 'Separate class pricing review'
    when matches<>1 then 'Check service match'
    when not coalesce(nullif(details->>'formats','')::jsonb ? 'private',false)
      then 'Service does not offer private lessons'
    when coalesce(minutes,'') !~ '^[1-9][0-9]*$' then 'Missing lesson duration'
    when not coalesce(minutes=any(regexp_split_to_array(details->>'durations','\s*,\s*')),false)
      then 'Duration outside service options'
    when allowed=0 and available=1 and coalesce(nullif(details->>'planIds','')::jsonb,'[]')='[]'
      then 'Single school plan, no service link'
    when allowed<>1 then 'Check service plan options'
    when plan_id is null then 'Single linked plan, verify assignment'
    else 'Plan linked, verify terms'
  end as finding from candidates
)
select service_type, finding, count(*) as active,
  count(*) filter (where not linked) as missing_native_link,
  count(*) filter (where plan_id is null) as missing_plan_id,
  count(*) filter (where not has_terms) as missing_terms
from checks group by service_type,finding order by service_type,finding;
