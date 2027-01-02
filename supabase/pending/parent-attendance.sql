-- Parent portal attendance: read-only, after the existing parent authorization RPC.
-- The trusted service route supplies only the student IDs in its granted schedule.
-- No table permission is added for anon/authenticated. Review and rehearse before applying.
begin;
set local lock_timeout='5s';
create or replace function public.parent_attendance_for_students(p_tenant uuid,p_students uuid[])
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
  with scoped as (
    select st.id,st.person_id
    from public.students st
    where st.tenant_id=p_tenant and st.id=any(p_students)
  ), history as (
    select distinct o.id,st.id student,e.instrument,o.wall_start,o.duration_minutes,
      concat_ws(' ',teacher.first_name,teacher.last_name) teacher,
      case when o.status='cancelled' then 'Cancelled'
           else coalesce(a.status,'Not recorded') end attendance,
      exists(select from public.makeup_credits mc where mc.tenant_id=p_tenant and mc.student_id=st.id
        and mc.booked_occurrence_id=o.id and mc.status in ('booked','used')) makeup
    from public.operational_calendar_occurrences o
    join public.operational_calendar_series s on s.tenant_id=o.tenant_id and s.id=o.series_id
    left join public.operational_calendar_series_students m on m.tenant_id=s.tenant_id and m.series_id=s.id
    join scoped st on st.id=coalesce(m.student_id,s.student_id)
    join public.enrollments e on e.tenant_id=s.tenant_id and e.id=coalesce(m.enrollment_id,s.enrollment_id) and e.student_id=st.id
    left join public.people teacher on teacher.tenant_id=s.tenant_id and teacher.id=o.teacher_person_id
    left join public.operational_lesson_attendance a on a.tenant_id=o.tenant_id and a.occurrence_id=o.id and a.student_person_id=st.person_id
    where o.tenant_id=p_tenant and o.status in ('confirmed','cancelled')
      and o.wall_start+make_interval(mins=>o.duration_minutes) <= (statement_timestamp() at time zone s.timezone)
      and (m.series_id is null or (m.joined_on<=o.original_date and (m.left_on is null or m.left_on>o.original_date)))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'studentId',student,'program',coalesce(nullif(instrument,''),'Lesson'),
    'date',to_char(wall_start,'YYYY-MM-DD'),'time',to_char(wall_start,'HH24:MI'),'duration',duration_minutes,
    'teacher',teacher,'makeup',makeup,'status',attendance) order by wall_start desc,id,student),'[]'::jsonb) from history
$$;
revoke all on function public.parent_attendance_for_students(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.parent_attendance_for_students(uuid,uuid[]) to service_role;
commit;
