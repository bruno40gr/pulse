-- Refine read_reporting_tuition and read_reporting_payroll to use clean program/instrument labels,
-- real enrollment start/end dates, verified monthly tuition rates (billing terms + latest monthly Opus1 invoice fallback),
-- and lesson student names for Payroll Lessons taught (Reporting › ODE-106, Reporting › ODE-108).
begin;

create or replace function public.read_reporting_tuition(
  p_tenant uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_freeze_map jsonb := '{}'::jsonb;
  v_opus_monthly jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  if to_regclass('public.operational_subscription_freezes') is not null then
    execute $q$
      select coalesce(
        jsonb_object_agg(
          enrollment_id::text,
          freezes
        ),
        '{}'::jsonb
      )
      from (
        select
          f.enrollment_id,
          jsonb_agg(
            jsonb_build_object(
              'startsOn', f.starts_on,
              'returnsOn', f.returns_on,
              'reason', f.reason
            )
            order by f.starts_on asc, f.operation_id asc
          ) as freezes
        from public.operational_subscription_freezes f
        where f.tenant_id = $1
        group by f.enrollment_id
      ) s
    $q$ into v_freeze_map using p_tenant;
  end if;

  if to_regclass('public.opus_billing_invoices') is not null
     and to_regclass('public.opus_invoice_fields') is not null then
    execute $opus_q$
      with latest_snap as (
        select max(as_of) as as_of
        from public.opus_billing_invoices
        where tenant_id = $1
      )
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'accountId', s.account_id,
          'description', s.description,
          'totalCents', s.total_cents,
          'due', s.due
        )
      ), '[]'::jsonb)
      from (
        select distinct on (i.account_id, lower(coalesce(f.description, '')))
          i.account_id,
          f.description,
          i.total_cents,
          i.due
        from public.opus_billing_invoices i
        join latest_snap ls on ls.as_of = i.as_of
        join public.opus_invoice_fields f
          on f.tenant_id = i.tenant_id and f.as_of = i.as_of and f.invoice_id = i.invoice_id
        where i.tenant_id = $1
          and i.status <> 'Voided'
          and i.total_cents > 0
          and lower(coalesce(f.description, '')) like '%monthly%'
        order by i.account_id, lower(coalesce(f.description, '')), i.due desc
      ) s
    $opus_q$ into v_opus_monthly using p_tenant;
  end if;

  with tenant_enrollments as (
    select
      e.id as enrollment_id,
      e.student_id,
      st.person_id as student_person_id,
      st.account_id,
      a.name as account_name,
      nullif(btrim(concat_ws(' ', sp.first_name, sp.last_name)), '') as student_name,
      case
        when nullif(btrim(e.custom_fields->>'band_name'), '') is not null
          then btrim(e.custom_fields->>'band_name')
        when lower(coalesce(e.plan_name, '')) like '%tiny keys%' then 'Tiny Keys'
        when lower(coalesce(e.plan_name, '')) like '%kids n keys%' then 'Kids n Keys'
        when lower(coalesce(e.plan_name, '')) like '%little rockers%' then 'Little Rockers'
        when lower(coalesce(e.plan_name, '')) like '%rock city%' then 'Rock City'
        when nullif(btrim(e.instrument), '') is not null
          then btrim(e.instrument)
        when nullif(btrim(e.session_name), '') is not null
             and lower(btrim(e.session_name)) not in ('private', 'group', 'semi-private')
          then btrim(e.session_name)
        else 'Lesson'
      end as program_name,
      nullif(btrim(e.instrument), '') as instrument,
      nullif(btrim(e.plan_name), '') as plan_name,
      lower(coalesce(e.status, '')) as enrollment_status,
      case
        when (e.custom_fields->>'source_start_date') ~ '^\d{4}-\d{2}-\d{2}$'
          then (e.custom_fields->>'source_start_date')::date
        else null
      end as cf_start_date,
      case
        when (e.custom_fields->>'source_end_date') ~ '^\d{4}-\d{2}-\d{2}$'
          then (e.custom_fields->>'source_end_date')::date
        when (e.custom_fields->>'ended_at') ~ '^\d{4}-\d{2}-\d{2}$'
          then (e.custom_fields->>'ended_at')::date
        else null
      end as cf_end_date,
      case
        when (e.custom_fields->>'source_date') ~ '^\d{4}-\d{2}-\d{2}$'
          then (e.custom_fields->>'source_date')::date
        else null
      end as cf_source_date,
      e.created_at::date as created_day,
      nullif(btrim(concat_ws(' ', ip.first_name, ip.last_name)), '') as instructor_name
    from public.enrollments e
    join public.students st on st.id = e.student_id and st.tenant_id = p_tenant
    join public.people sp on sp.id = st.person_id and sp.tenant_id = p_tenant
    left join public.accounts a on a.id = st.account_id and a.tenant_id = p_tenant
    left join public.people ip on ip.id = e.instructor_person_id and ip.tenant_id = p_tenant
    where e.tenant_id = p_tenant
  ),
  holders_agg as (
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
  lifecycle_holds_agg as (
    select
      l.enrollment_id,
      jsonb_agg(
        jsonb_build_object(
          'startsOn', lower(h)::date,
          'returnsOn', upper(h)::date,
          'reason', null
        )
        order by lower(h) asc
      ) as freezes
    from public.operational_enrollment_lifecycles l
    cross join lateral unnest(l.holds) h
    where l.tenant_id = p_tenant
      and not lower_inf(h)
      and not upper_inf(h)
    group by l.enrollment_id
  ),
  opus_invoices as (
    select
      (elem->>'accountId')::uuid as account_id,
      elem->>'description' as description,
      (elem->>'totalCents')::integer as total_cents,
      (elem->>'due')::date as due
    from jsonb_array_elements(v_opus_monthly) elem
  ),
  terms_base as (
    select
      t.enrollment_id,
      min(t.starts_on) as first_term_start,
      jsonb_agg(
        jsonb_build_object(
          'startsOn', least(
            t.starts_on,
            coalesce(l.starts_on, te.cf_start_date, t.starts_on)
          ),
          'endsBefore', t.ends_before,
          'cadence', t.cadence,
          'rateCents', case
            when lower(coalesce(t.basis, '')) like '%lesson%'
                 and lower(coalesce(t.cadence, '')) = 'monthly'
              then t.rate_cents * 4
            else t.rate_cents
          end,
          'planName', coalesce(te.plan_name, t.plan_id)
        )
        order by t.starts_on asc
      ) as terms
    from public.contact_billing_terms t
    join tenant_enrollments te on te.enrollment_id = t.enrollment_id
    left join public.operational_enrollment_lifecycles l
      on l.tenant_id = p_tenant and l.enrollment_id = t.enrollment_id
    where t.tenant_id = p_tenant
    group by t.enrollment_id
  ),
  enriched as (
    select
      te.*,
      coalesce(l.starts_on, te.cf_start_date, tm.first_term_start, te.created_day) as effective_starts_on,
      coalesce(
        l.ends_on,
        te.cf_end_date,
        case when te.enrollment_status = 'ended' then coalesce(te.cf_source_date, te.created_day) end
      ) as effective_ends_on,
      coalesce(v_freeze_map -> te.enrollment_id::text, lh.freezes, '[]'::jsonb) as effective_freezes,
      coalesce(
        tm.terms,
        (
          select jsonb_build_array(
            jsonb_build_object(
              'startsOn', coalesce(l.starts_on, te.cf_start_date, te.created_day),
              'endsBefore', null,
              'cadence', 'Monthly',
              'rateCents', oi.total_cents,
              'planName', te.plan_name
            )
          )
          from opus_invoices oi
          where oi.account_id = te.account_id
            and (
              (te.instrument is not null and lower(oi.description) like '%' || lower(te.instrument) || '%')
              or (te.program_name is not null and lower(oi.description) like '%' || lower(te.program_name) || '%')
              or (te.plan_name is not null and lower(oi.description) like '%' || lower(split_part(te.plan_name, ' - ', 1)) || '%')
            )
          order by oi.due desc
          limit 1
        ),
        '[]'::jsonb
      ) as effective_terms
    from tenant_enrollments te
    left join public.operational_enrollment_lifecycles l
      on l.tenant_id = p_tenant and l.enrollment_id = te.enrollment_id
    left join lifecycle_holds_agg lh on lh.enrollment_id = te.enrollment_id
    left join terms_base tm on tm.enrollment_id = te.enrollment_id
  )
  select jsonb_build_object(
    'tenant', p_tenant,
    'subscriptions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'tenantId', p_tenant,
          'enrollmentId', en.enrollment_id,
          'accountId', en.account_id,
          'accountName', coalesce(en.account_name, ''),
          'holders', coalesce(h.holders, '[]'::jsonb),
          'studentId', en.student_id,
          'studentPersonId', en.student_person_id,
          'studentName', coalesce(en.student_name, ''),
          'programName', en.program_name,
          'instrument', en.instrument,
          'instructorName', en.instructor_name,
          'startsOn', en.effective_starts_on,
          'endsOn', en.effective_ends_on,
          'freezes', en.effective_freezes,
          'terms', en.effective_terms,
          'historyComplete', (en.effective_starts_on is not null)
        )
        order by en.student_name asc, en.enrollment_id asc
      )
      from enriched en
      left join holders_agg h on h.account_id = en.account_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.read_reporting_tuition(uuid) from public, anon, authenticated;
grant execute on function public.read_reporting_tuition(uuid) to service_role;

create or replace function public.read_reporting_payroll(
  p_tenant uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_occurrences jsonb := '[]'::jsonb;
  v_admin_occurrences jsonb := '[]'::jsonb;
begin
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
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'tenantId', p_tenant,
      'occurrenceId', occ.id,
      'lessonDate', occ.original_date,
      'durationMinutes', occ.duration_minutes,
      'programName', case
        when nullif(btrim(enr.custom_fields->>'band_name'), '') is not null
          then btrim(enr.custom_fields->>'band_name')
        when lower(coalesce(enr.plan_name, '')) like '%tiny keys%' then 'Tiny Keys'
        when lower(coalesce(enr.plan_name, '')) like '%kids n keys%' then 'Kids n Keys'
        when lower(coalesce(enr.plan_name, '')) like '%little rockers%' then 'Little Rockers'
        when lower(coalesce(enr.plan_name, '')) like '%rock city%' then 'Rock City'
        when nullif(btrim(enr.instrument), '') is not null
          then btrim(enr.instrument)
        when nullif(btrim(enr.session_name), '') is not null
             and lower(btrim(enr.session_name)) not in ('private', 'group', 'semi-private')
          then btrim(enr.session_name)
        else 'Lesson'
      end,
      'studentName', nullif(btrim(concat_ws(' ', sp.first_name, sp.last_name)), ''),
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
  ), '[]'::jsonb)
  into v_occurrences
  from public.operational_calendar_occurrences occ
  join public.operational_calendar_series ser
    on ser.id = occ.series_id and ser.tenant_id = p_tenant
  left join public.enrollments enr
    on enr.id = ser.enrollment_id and enr.tenant_id = p_tenant
  left join public.students st
    on st.id = enr.student_id and st.tenant_id = p_tenant
  left join public.people sp
    on sp.id = st.person_id and sp.tenant_id = p_tenant
  left join public.people tp
    on tp.id = occ.teacher_person_id and tp.tenant_id = p_tenant
  left join public.people ap
    on ap.id = enr.instructor_person_id and ap.tenant_id = p_tenant
  left join roster_counts rc
    on rc.series_id = ser.id
  left join attendance_marked am
    on am.occurrence_id = occ.id
  where occ.tenant_id = p_tenant;

  if to_regclass('public.operational_admin_assignments') is not null
     and to_regclass('public.operational_admin_occurrences') is not null then
    execute $admin_sql$
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'tenantId', $1,
          'occurrenceId', concat('admin:', a.id::text, ':', o.date::text),
          'shiftDate', o.date,
          'durationMinutes', a.duration_minutes,
          'responsibilityName', coalesce(nullif(btrim(a.responsibility_name), ''), 'Admin'),
          'staffPersonId', a.person_id,
          'staffName', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
          'occurrenceStatus', o.status
        )
        order by o.date desc, a.id asc
      ), '[]'::jsonb)
      from public.operational_admin_occurrences o
      join public.operational_admin_assignments a
        on a.id = o.assignment_id and a.tenant_id = $1
      left join public.people p
        on p.id = a.person_id and p.tenant_id = $1
      where o.tenant_id = $1
    $admin_sql$
    into v_admin_occurrences
    using p_tenant;
  end if;

  return jsonb_build_object(
    'tenant', p_tenant,
    'payTerms', '[]'::jsonb,
    'occurrences', v_occurrences,
    'adminOccurrences', v_admin_occurrences
  );
end;
$$;

revoke all on function public.read_reporting_payroll(uuid) from public, anon, authenticated;
grant execute on function public.read_reporting_payroll(uuid) to service_role;

commit;
