-- Read one account's current subscriptions independently of any history import.
-- Calendar months are estimate windows only. Never infer a debit or due date.
begin;
create function public.read_contact_tuition_outlook(
  p_tenant uuid, p_account uuid, p_actor uuid, p_auth_source text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  setup jsonb;
  zone text;
  first_day date;
  last_day date;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  select w.state->'setup' into strict setup from public.academy_workspaces w where w.tenant_id=p_tenant;
  zone := setup#>>'{school,0,values,timezone}';
  if zone is null or zone='' then return null; end if;
  first_day := (date_trunc('month',now() at time zone zone)+interval '1 month')::date;
  last_day := (first_day+interval '1 month')::date;
  return (
    select jsonb_build_object('tenant',p_tenant,'account',p_account,'month',first_day,
      'services',setup->'services','plans',setup->'plans','subscriptions',
      coalesce(jsonb_agg(jsonb_build_object(
        'student',s.id,'enrollment',e.id,'title',coalesce(nullif(e.instrument,''),e.plan_name),
        'format',e.service_type,'planName',e.plan_name,'service',e.custom_fields->>'service_id',
        'plan',e.custom_fields->>'plan_id','minutes',e.custom_fields->>'duration',
        'lessons',cal.lessons,'length',cal.duration,'complete',cal.complete,
        'terms',case when t.enrollment_id is not null then jsonb_build_object(
          'rate',t.rate_cents,'basis',t.basis,'cadence',t.cadence,'start',t.starts_on,
          'end',t.ends_before,'period',period.item) end
      ) order by s.id,e.id),'[]'::jsonb))
    from public.students s
    join public.enrollments e on e.student_id=s.id and e.tenant_id=s.tenant_id
    left join public.contact_billing_terms t on
      (t.tenant_id,t.account_id,t.student_id,t.enrollment_id)=(s.tenant_id,s.account_id,s.id,e.id)
    left join lateral (
      select jsonb_build_object('start',p.service_start,'end',p.service_end,
        'issue',p.issue_date,'total',v.cents,'covered',exists(
          select from public.contact_tuition_coverage c where c.period_id=p.id)) item
      from public.contact_billing_periods p
      left join public.contact_tuition_totals v on v.period_id=p.id
      where p.enrollment_id=t.enrollment_id and p.service_end>(now() at time zone zone)::date
        and not exists (select from public.contact_tuition_coverage c
          where c.period_id=p.id and c.service_start=p.service_start and c.service_end=p.service_end)
      order by p.service_start limit 1
    ) period on true
    left join lateral (
      select count(o.id) lessons,
        case when min(o.duration_minutes)=max(o.duration_minutes) then min(o.duration_minutes) end duration,
        count(distinct r.id)=1 and bool_and(r.timezone=zone and r.starts_on<=first_day
          and r.through_date>=last_day-1 and (r.cancel_from is null or r.cancel_from>=last_day)) complete
      from public.operational_calendar_series r
      left join public.operational_calendar_occurrences o on o.tenant_id=r.tenant_id and o.series_id=r.id
        and o.status='confirmed' and o.wall_start>=first_day and o.wall_start<last_day
      where r.tenant_id=e.tenant_id and r.enrollment_id=e.id and r.student_id=s.id
        and r.starts_on<last_day and r.through_date>=first_day and (r.cancel_from is null or r.cancel_from>first_day)
    ) cal on true
    where s.tenant_id=p_tenant and s.account_id=p_account and e.status='active'
      and coalesce(lower(e.custom_fields->>'status'),'active')='active'
      and (t.enrollment_id is null or t.ends_before is null or t.ends_before>(now() at time zone zone)::date)
      and (t.enrollment_id is not null or e.plan_name ilike '%monthly%' or e.plan_name='Ongoing subscription'
        or e.custom_fields->>'plan_id' is not null)
  );
end $$;
revoke all on function public.read_contact_tuition_outlook(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.read_contact_tuition_outlook(uuid,uuid,uuid,text) to service_role;
commit;
