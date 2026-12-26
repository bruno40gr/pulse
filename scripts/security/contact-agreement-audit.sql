-- Agreement review only. Scheduled counts include makeups and must never be priced.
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
    e.service_type, e.instrument, e.custom_fields fields, s.person_id, s.client_status,
    (e.lesson_day is not null and e.lesson_time is not null) has_slot,
    n.enrollment_id is not null linked, t.enrollment_id is not null has_terms
  from school x join public.enrollments e using(tenant_id)
  left join public.students s on s.tenant_id=e.tenant_id and s.id=e.student_id
  left join public.native_enrollment_identities n on
    (n.tenant_id,n.account_id,n.student_id,n.enrollment_id)=(e.tenant_id,s.account_id,s.id,e.id)
  left join public.contact_billing_terms t on t.tenant_id=e.tenant_id and t.enrollment_id=e.id
  where e.status='active' and coalesce(lower(e.custom_fields->>'status'),'active')='active'
), membership as (
  -- A shared series retains its original anchor even after that student leaves.
  select r.tenant_id,r.id series_id,m.enrollment_id,m.student_id,m.joined_on,m.left_on
  from public.operational_calendar_series r join school x using(tenant_id)
  join public.operational_calendar_series_students m on m.tenant_id=r.tenant_id and m.series_id=r.id
  where m.joined_on<x.until_date and (m.left_on is null or m.left_on>x.month)
  union all
  select r.tenant_id,r.id,r.enrollment_id,r.student_id,r.starts_on,null::date
  from public.operational_calendar_series r join school x using(tenant_id)
  where not exists (select from public.operational_calendar_series_students m
    where m.tenant_id=r.tenant_id and m.series_id=r.id)
), inputs as (
  select a.enrollment_no, jsonb_build_object(
    'account',case when a.account_id is not null then case when x.include_ids then a.account_id::text else a.account_no::text end end,
    'student',case when x.include_ids then a.student_id::text else a.student_no::text end,
    'enrollment',case when x.include_ids then a.id::text else a.enrollment_no::text end,'format',a.service_type,
    'service',a.fields->>'service_id','title',a.instrument,'plan',a.fields->>'plan_id',
    'endsOn',a.fields->>'ended_at',
    'minutes',a.fields->>'duration','level',a.fields->>'level','linked',a.linked,'terms',a.has_terms,
    'series',cal.series,'fullMonth',cal.full_month,'scheduled',cal.scheduled,
    'boundaryMove',coalesce(cal.boundary_move,false),
    'durationMismatch',coalesce(cal.duration_mismatch,false)
  ) || case when cal.series=0 then jsonb_build_object('scheduleGap',jsonb_build_object(
    'studentStatus',a.client_status,'hasSlot',a.has_slot,
    'directLink',exists(select from public.operational_calendar_series r
      where r.tenant_id=a.tenant_id and r.enrollment_id=a.id and r.student_id=a.student_id),
    'rosterLink',exists(select from public.operational_calendar_series_students m
      where m.tenant_id=a.tenant_id and m.enrollment_id=a.id and m.student_id=a.student_id),
    'identityConflict',exists(select from public.operational_calendar_series_students m
      where m.tenant_id=a.tenant_id and m.enrollment_id=a.id and m.student_id<>a.student_id)
      or exists(select from public.operational_calendar_series r
      where r.tenant_id=a.tenant_id and r.enrollment_id=a.id and r.student_id<>a.student_id),
    'sameNameOnAccount',exists(
      select from public.students other join public.people o on o.tenant_id=other.tenant_id and o.id=other.person_id
      join public.people p on p.tenant_id=other.tenant_id and p.id=a.person_id
      where other.tenant_id=a.tenant_id and other.account_id=a.account_id and other.id<>a.student_id
        and nullif(lower(trim(p.first_name)),'')=lower(trim(o.first_name))
        and nullif(lower(trim(p.last_name)),'')=lower(trim(o.last_name)))
  )) else '{}'::jsonb end item
  from roster a join school x using(tenant_id)
  cross join lateral (
    select count(distinct r.id) series,
      count(distinct o.id) scheduled,
      count(distinct r.id)=1 and bool_and(coalesce(m.joined_on<=x.month and (m.left_on is null or m.left_on>=x.until_date)
        and r.timezone=x.zone and r.starts_on<=x.month and r.through_date>=x.until_date-1
        and (r.cancel_from is null or r.cancel_from>=x.until_date),false)) full_month,
      bool_or(o.id is not null and (o.original_date is null or o.original_date<x.month
        or o.original_date>=x.until_date or o.wall_start is null or o.wall_start<x.month
        or o.wall_start>=x.until_date)) boundary_move,
      bool_or(o.id is not null and o.duration_minutes::text is distinct from a.fields->>'duration') duration_mismatch
    from membership m join public.operational_calendar_series r on r.tenant_id=m.tenant_id and r.id=m.series_id
    left join public.operational_calendar_occurrences o on o.tenant_id=r.tenant_id and o.series_id=r.id
      and o.status='confirmed' and (
        (o.wall_start>=greatest(x.month,m.joined_on) and o.wall_start<least(x.until_date,m.left_on))
        or (o.original_date>=greatest(x.month,m.joined_on) and o.original_date<least(x.until_date,m.left_on)))
    where m.tenant_id=a.tenant_id and m.student_id=a.student_id and m.enrollment_id=a.id
      and r.starts_on<x.until_date and r.through_date>=x.month and (r.cancel_from is null or r.cancel_from>x.month)
  ) cal
)
select jsonb_build_object('purpose','agreements','tenant',case when include_ids then tenant_id end,
  'month',month,'revision',revision,
  'settings',setup#>>'{school,0,values,catalogueSettings}',
  'services',(select jsonb_agg(jsonb_build_object('id',s->>'id','values',(s->'values')-'image'))
    from jsonb_array_elements(setup->'services') s),
  'plans',setup->'plans','expected',(select count(*) from roster),
  'rows',coalesce((select jsonb_agg(item order by enrollment_no) from inputs),'[]'::jsonb)
) as snapshot from school;
