-- One school and one month. Bind both parameters. No personal contact fields.
-- Row numbers are local to the snapshot. Never use them for writes.
with target as (
  select null::uuid tenant_id, null::date as month, false as include_ids
), school as (
  select x.*, (x.month+interval '1 month')::date until_date,
    w.revision, w.state->'setup' setup, w.state#>>'{setup,school,0,values,timezone}' zone
  from target x join public.academy_workspaces w using(tenant_id)
  where extract(day from x.month)=1 and nullif(w.state#>>'{setup,school,0,values,timezone}','') is not null
), roster as (
  select e.id, e.tenant_id, e.student_id, s.account_id,
    dense_rank() over(order by s.account_id) account_no,
    dense_rank() over(order by e.student_id) student_no,
    lpad(row_number() over(order by e.id)::text, 20, '0') enrollment_no,
    case when p.id is null then null when i.matches=0 then false when i.matches=1 then
      case lower(p.custom_fields->>'staff_status') when 'active' then true when 'inactive' then false
        when 'archived' then false when 'sunset' then false when 'ended' then false end end teacher,
    e.service_type, e.instrument, e.custom_fields fields,
    n.enrollment_id is not null linked, t.enrollment_id is not null has_terms
  from school x join public.enrollments e using(tenant_id)
  left join public.students s on s.tenant_id=e.tenant_id and s.id=e.student_id
  left join public.people p on p.tenant_id=s.tenant_id and p.id=s.person_id
  cross join lateral (select count(*) matches from public.instructors i
    where i.tenant_id=p.tenant_id and i.person_id=p.id) i
  left join public.native_enrollment_identities n on
    (n.tenant_id,n.account_id,n.student_id,n.enrollment_id)=(e.tenant_id,s.account_id,s.id,e.id)
  left join public.contact_billing_terms t on t.tenant_id=e.tenant_id and t.enrollment_id=e.id
  where e.status='active' and coalesce(lower(e.custom_fields->>'status'),'active')='active'
), inputs as (
  select a.enrollment_no, jsonb_build_object(
    'account',case when a.account_id is not null then case when x.include_ids then a.account_id::text else a.account_no::text end end,
    'teacher',a.teacher,'student',case when x.include_ids then a.student_id::text else a.student_no::text end,
    'enrollment',case when x.include_ids then a.id::text else a.enrollment_no::text end,'format',a.service_type,
    'service',a.fields->>'service_id','title',a.instrument,'plan',a.fields->>'plan_id',
    'minutes',a.fields->>'duration','level',a.fields->>'level','linked',a.linked,'terms',a.has_terms,
    'complete',cal.complete,'lessons',coalesce(cal.lessons,'[]'::jsonb)
  ) item
  from roster a join school x using(tenant_id)
  cross join lateral (
    select count(distinct r.id)=1 and bool_and(r.timezone=x.zone and r.starts_on<=x.month
      and r.through_date>=x.until_date-1 and (r.cancel_from is null or r.cancel_from>=x.until_date)) complete,
      jsonb_agg(jsonb_build_array(o.wall_start::date,o.duration_minutes) order by o.wall_start,o.id)
        filter(where o.id is not null) lessons
    from public.operational_calendar_series r
    left join public.operational_calendar_occurrences o on o.tenant_id=r.tenant_id and o.series_id=r.id
      and o.status='confirmed' and o.wall_start>=x.month and o.wall_start<x.until_date
    where r.tenant_id=a.tenant_id and r.student_id=a.student_id and r.enrollment_id=a.id
      and r.starts_on<x.until_date and r.through_date>=x.month and (r.cancel_from is null or r.cancel_from>x.month)
  ) cal
)
select jsonb_build_object('month',month,'revision',revision,
  'settings',setup#>>'{school,0,values,catalogueSettings}',
  'services',(select jsonb_agg(jsonb_build_object('id',s->>'id','values',(s->'values')-'image'))
    from jsonb_array_elements(setup->'services') s),
  'plans',setup->'plans','expected',(select count(*) from roster),
  'rows',coalesce((select jsonb_agg(item order by enrollment_no) from inputs),'[]'::jsonb)
) as snapshot from school;
