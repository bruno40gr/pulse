-- Scheduling › ODE-35. Read-only candidates for an owner to review.
-- No writes, lifecycle assumptions, room substitutions or approval of availability.
with school as (
 select t.id,w.revision,w.state->'setup' setup,
   (w.state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb policy
 from public.tenants t join public.academy_workspaces w on w.tenant_id=t.id
 where t.name='Headliner Music Academy' and t.is_demo=false
), private_series as (
 select s.id,s.tenant_id,s.timezone,w.revision,w.setup,w.policy,
   array(select nullif(x->>'id','') from jsonb_array_elements(w.setup->'services') x
     where x#>>'{values,name}'=e.instrument) services,
   exists(select from public.operational_calendar_series_students m
     where m.series_id=s.id and m.tenant_id=s.tenant_id
       and (m.student_id,m.enrollment_id) is distinct from (s.student_id,s.enrollment_id)) shared
 from school w join public.operational_calendar_series s on s.tenant_id=w.id
 join public.enrollments e on (e.tenant_id,e.id,e.student_id)=(s.tenant_id,s.enrollment_id,s.student_id)
 where e.service_type='private' and e.status='active' and e.custom_fields->>'status'='active'
   and s.cancel_from is null and (select count(*) from school)=1
), review as (
 select s.id,s.revision,s.services[1] service_id,
 case when s.shared then 'shared roster'
 when jsonb_typeof(s.policy->'series') is distinct from 'array' then 'review calendar policy'
 when exists(select from jsonb_array_elements(s.policy->'series') x where x->>'series_id'=s.id::text)
   then 'already mapped'
 when cardinality(s.services)<>1 or s.services[1] is null then 'review service'
 when checks.lessons=0 then 'no remaining confirmed lessons'
 when not checks.qualified then 'review teacher'
 when checks.unassigned then 'no room assigned'
 when not checks.rooms then 'review room or capacity'
 else 'candidate' end outcome
 from private_series s cross join lateral (
   select count(*) lessons,bool_or(nullif(btrim(o.room),'') is null) unassigned,
     bool_and(exists(select from jsonb_array_elements(s.setup->'teachers') x
       where x->>'id'=o.teacher_person_id::text
         and coalesce(nullif(x#>>'{values,serviceIds}',''),'[]')::jsonb ? s.services[1])) qualified,
     bool_and((select count(*) from public.operational_resource_bindings b
       cross join lateral jsonb_array_elements(s.setup->'locations') l
       cross join lateral jsonb_array_elements(l->'rooms') r
       where b.tenant_id=s.tenant_id and b.calendar_location=o.location and b.calendar_room=o.room
         and l->>'id'=b.location_id and r->>'id'=b.room_id
         and case when r->>'capacity' ~ '^[1-9][0-9]{0,5}$' then (r->>'capacity')::int>=2 else false end
         and (r->'allServices'='true'::jsonb or r->'serviceIds' ? s.services[1]))=1) rooms
   from public.operational_calendar_occurrences o
   where o.tenant_id=s.tenant_id and o.series_id=s.id and o.status='confirmed'
     and o.wall_start+o.duration_minutes*interval '1 minute' > (statement_timestamp() at time zone s.timezone)
 ) checks
)
select revision,id as series_id,outcome,
 case when outcome='candidate' then jsonb_build_object('series_id',id,'service_id',service_id,'required_people',2) end suggestion
from review order by outcome,id;
