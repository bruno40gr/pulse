-- Read-only recurring tuition & subscription movement reader (Reporting › ODE-106).
-- Preserves closed table posture: lifecycle, freeze, and billing term tables remain revoked from app roles.
-- Reads freeze intervals from operational_subscription_freezes when installed, falling back to operational_enrollment_lifecycles.holds.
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

  with tenant_enrollments as (
    select
      e.id as enrollment_id,
      e.student_id,
      st.person_id as student_person_id,
      st.account_id,
      a.name as account_name,
      nullif(btrim(concat_ws(' ', sp.first_name, sp.last_name)), '') as student_name,
      coalesce(nullif(btrim(e.session_name), ''), nullif(btrim(e.service_type), ''), 'Lesson plan') as program_name,
      nullif(btrim(e.instrument), '') as instrument,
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
  terms_agg as (
    select
      t.enrollment_id,
      min(t.starts_on) as first_term_start,
      jsonb_agg(
        jsonb_build_object(
          'startsOn', t.starts_on,
          'endsBefore', t.ends_before,
          'cadence', t.cadence,
          'rateCents', t.rate_cents,
          'planName', t.plan_id
        )
        order by t.starts_on asc
      ) as terms
    from public.contact_billing_terms t
    where t.tenant_id = p_tenant
    group by t.enrollment_id
  )
  select jsonb_build_object(
    'tenant', p_tenant,
    'subscriptions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'tenantId', p_tenant,
          'enrollmentId', te.enrollment_id,
          'accountId', te.account_id,
          'accountName', coalesce(te.account_name, ''),
          'holders', coalesce(h.holders, '[]'::jsonb),
          'studentId', te.student_id,
          'studentPersonId', te.student_person_id,
          'studentName', coalesce(te.student_name, ''),
          'programName', te.program_name,
          'instrument', te.instrument,
          'instructorName', te.instructor_name,
          'startsOn', coalesce(l.starts_on, tm.first_term_start),
          'endsOn', l.ends_on,
          'freezes', coalesce(v_freeze_map -> te.enrollment_id::text, lh.freezes, '[]'::jsonb),
          'terms', coalesce(tm.terms, '[]'::jsonb),
          'historyComplete', (l.enrollment_id is not null and tm.terms is not null)
        )
        order by te.student_name asc, te.enrollment_id asc
      )
      from tenant_enrollments te
      left join holders_agg h on h.account_id = te.account_id
      left join public.operational_enrollment_lifecycles l
        on l.tenant_id = p_tenant and l.enrollment_id = te.enrollment_id
      left join lifecycle_holds_agg lh on lh.enrollment_id = te.enrollment_id
      left join terms_agg tm on tm.enrollment_id = te.enrollment_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.read_reporting_tuition(uuid) from public, anon, authenticated;
grant execute on function public.read_reporting_tuition(uuid) to service_role;

commit;
