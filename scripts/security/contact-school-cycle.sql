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
    'teacher',a.teacher,'student',case when x.include_ids then a.student_id::text else a.student_no::text end,
    'enrollment',case when x.include_ids then a.id::text else a.enrollment_no::text end,'format',a.service_type,
    'service',a.fields->>'service_id','title',a.instrument,'plan',a.fields->>'plan_id',
    'endsOn',a.fields->>'ended_at',
    'minutes',a.fields->>'duration','level',a.fields->>'level','linked',a.linked,'terms',a.has_terms,
    'complete',cal.complete,'boundaryMove',coalesce(cal.boundary_move,false),'lessons',coalesce(cal.lessons,'[]'::jsonb),
    'makeupReview',coalesce(cal.makeup_review,false),'excludedMakeups',cal.excluded_makeups
  ) item
  from roster a join school x using(tenant_id)
  cross join lateral (
    select count(distinct r.id)=1 and bool_and(m.joined_on<=x.month and (m.left_on is null or m.left_on>=x.until_date)
      and r.timezone=x.zone and r.starts_on<=x.month
      and r.through_date>=x.until_date-1 and (r.cancel_from is null or r.cancel_from>=x.until_date)) complete,
      bool_or(c.links>1 or (c.links=1 and not c.valid)) makeup_review,
      count(*) filter(where c.links=1 and c.valid and o.wall_start>=x.month and o.wall_start<x.until_date) excluded_makeups,
      bool_or(c.links=0 and o.id is not null and (o.original_date is null or o.wall_start is null
        or o.original_date<x.month or o.original_date>=x.until_date
        or o.wall_start<x.month or o.wall_start>=x.until_date)) boundary_move,
      jsonb_agg(jsonb_build_array(o.wall_start::date,o.duration_minutes) order by o.wall_start,o.id)
        filter(where c.links=0 and o.wall_start>=x.month and o.wall_start<x.until_date) lessons
    from membership m join public.operational_calendar_series r on r.tenant_id=m.tenant_id and r.id=m.series_id
    left join public.operational_calendar_occurrences o on o.tenant_id=r.tenant_id and o.series_id=r.id
      and o.status='confirmed' and (
        (o.wall_start>=x.month and o.wall_start<x.until_date
          and o.wall_start>=m.joined_on and (m.left_on is null or o.wall_start<m.left_on))
        or (o.original_date>=x.month and o.original_date<x.until_date
          and o.original_date>=m.joined_on and (m.left_on is null or o.original_date<m.left_on)))
    cross join lateral (
      select count(*) links,bool_and(k.status in ('booked','used') and k.enrollment_id is not distinct from a.id
        and k.source_occurrence_id is distinct from o.id) valid
      from public.makeup_credits k where k.tenant_id=a.tenant_id and k.student_id=a.student_id
        and k.booked_occurrence_id=o.id
    ) c
    where m.tenant_id=a.tenant_id and m.student_id=a.student_id and m.enrollment_id=a.id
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
