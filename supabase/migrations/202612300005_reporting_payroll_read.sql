-- Read-only teaching hours & payroll verification reader (Reporting › ODE-108).
-- Preserves closed table posture: calendar and attendance tables remain revoked from app roles.
-- Teacher pay terms and Calendar › ODE-20 approved cover records return empty/unconfirmed until those upstream tables exist.
begin;

create or replace function public.read_reporting_payroll(
  p_tenant uuid
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with roster_counts as (
    select
      ss.series_id,
      count(distinct ss.student_id)::integer as student_count
    from public.operational_calendar_series_students ss
    where ss.tenant_id = p_tenant
    group by ss.series_id
  ),
  attendance_marked as (
    select
      att.occurrence_id,
      bool_or(att.status in ('Present', 'No-show', 'Excused absence')) as has_attendance
    from public.operational_lesson_attendance att
    where att.tenant_id = p_tenant
    group by att.occurrence_id
  )
  select jsonb_build_object(
    'tenant', p_tenant,
    'payTerms', '[]'::jsonb,
    'occurrences', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'tenantId', p_tenant,
          'occurrenceId', occ.id,
          'lessonDate', occ.original_date,
          'durationMinutes', occ.duration_minutes,
          'programName', coalesce(nullif(btrim(enr.session_name), ''), nullif(btrim(enr.service_type), ''), 'Lesson'),
          'instrument', nullif(btrim(enr.instrument), ''),
          'assignedTeacherId', enr.instructor_person_id,
          'assignedTeacherName', nullif(btrim(concat_ws(' ', ap.first_name, ap.last_name)), ''),
          'actualTeacherId', occ.teacher_person_id,
          'actualTeacherName', nullif(btrim(concat_ws(' ', tp.first_name, tp.last_name)), ''),
          'coverApproved', null,
          'occurrenceStatus', occ.status,
          'rosterSize', greatest(1, coalesce(rc.student_count, 1)),
          'teachingConfirmed', coalesce(am.has_attendance, false)
        )
        order by occ.original_date desc, occ.id asc
      )
      from public.operational_calendar_occurrences occ
      join public.operational_calendar_series ser
        on ser.id = occ.series_id and ser.tenant_id = p_tenant
      left join public.enrollments enr
        on enr.id = ser.enrollment_id and enr.tenant_id = p_tenant
      left join public.people tp
        on tp.id = occ.teacher_person_id and tp.tenant_id = p_tenant
      left join public.people ap
        on ap.id = enr.instructor_person_id and ap.tenant_id = p_tenant
      left join roster_counts rc
        on rc.series_id = ser.id
      left join attendance_marked am
        on am.occurrence_id = occ.id
      where occ.tenant_id = p_tenant
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.read_reporting_payroll(uuid) from public, anon, authenticated;
grant execute on function public.read_reporting_payroll(uuid) to service_role;

commit;
