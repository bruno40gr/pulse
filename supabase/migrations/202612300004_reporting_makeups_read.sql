-- Read-only attendance & makeup credit lifecycle reader (Reporting › ODE-107).
-- Preserves closed table posture: calendar, attendance, and makeup tables remain revoked from app roles.
begin;

create or replace function public.read_reporting_makeups(
  p_tenant uuid
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with holders_agg as (
    select
      ah.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', ah.person_id,
          'name', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
          'isPrimary', coalesce(ah.is_primary, false)
        )
        order by coalesce(ah.is_primary, false) desc, p.last_name, p.first_name, ah.person_id
      ) as holders
    from public.account_holders ah
    join public.people p on p.id = ah.person_id and p.tenant_id = p_tenant
    where ah.tenant_id = p_tenant
    group by ah.account_id
  ),
  reinstatements as (
    select
      a.credit_id,
      max(a.recorded_at) as reinstated_at
    from public.private_makeup_actions a
    where a.tenant_id = p_tenant
      and a.cancel_target is not null
    group by a.credit_id
  )
  select jsonb_build_object(
    'tenant', p_tenant,
    'occurrences', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'tenantId', p_tenant,
          'occurrenceId', occ.id,
          'enrollmentId', ser.enrollment_id,
          'accountId', st.account_id,
          'accountName', coalesce(acc.name, ''),
          'holders', coalesce(h.holders, '[]'::jsonb),
          'studentId', st.id,
          'studentPersonId', st.person_id,
          'studentName', coalesce(nullif(btrim(concat_ws(' ', sp.first_name, sp.last_name)), ''), ''),
          'instrument', nullif(btrim(enr.instrument), ''),
          'programName', coalesce(nullif(btrim(enr.session_name), ''), nullif(btrim(enr.service_type), ''), 'Lesson'),
          'instructorName', nullif(btrim(concat_ws(' ', tp.first_name, tp.last_name)), ''),
          'lessonDate', occ.original_date,
          'occurrenceStatus', occ.status,
          'attendanceStatus', att.status,
          'credit', case when mc.id is not null then jsonb_build_object(
            'id', mc.id,
            'status', mc.status,
            'reason', mc.reason,
            'policySource', mc.policy_source,
            'noticeHours', mc.notice_hours,
            'earnedAt', mc.earned_at,
            'expiresAt', mc.expires_at,
            'bookedOccurrenceId', mc.booked_occurrence_id,
            'bookedLessonDate', booked_occ.original_date,
            'reinstated', (rein.reinstated_at is not null),
            'reinstatedAt', rein.reinstated_at
          ) else null end
        )
        order by occ.original_date desc, occ.id asc
      )
      from public.operational_calendar_occurrences occ
      join public.operational_calendar_series ser
        on ser.id = occ.series_id and ser.tenant_id = p_tenant
      join public.students st
        on st.id = ser.student_id and st.tenant_id = p_tenant
      join public.people sp
        on sp.id = st.person_id and sp.tenant_id = p_tenant
      left join public.enrollments enr
        on enr.id = ser.enrollment_id and enr.tenant_id = p_tenant
      left join public.accounts acc
        on acc.id = st.account_id and acc.tenant_id = p_tenant
      left join holders_agg h
        on h.account_id = st.account_id
      left join public.people tp
        on tp.id = occ.teacher_person_id and tp.tenant_id = p_tenant
      left join public.operational_lesson_attendance att
        on att.tenant_id = p_tenant and att.occurrence_id = occ.id and att.student_person_id = st.person_id
      left join public.makeup_credits mc
        on mc.tenant_id = p_tenant and mc.source_occurrence_id = occ.id and mc.student_id = st.id
      left join public.operational_calendar_occurrences booked_occ
        on booked_occ.tenant_id = p_tenant and booked_occ.id = mc.booked_occurrence_id
      left join reinstatements rein
        on rein.credit_id = mc.id
      where occ.tenant_id = p_tenant
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.read_reporting_makeups(uuid) from public, anon, authenticated;
grant execute on function public.read_reporting_makeups(uuid) to service_role;

commit;
