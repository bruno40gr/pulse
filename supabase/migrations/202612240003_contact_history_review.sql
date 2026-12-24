-- Prepared only. Verify historical continuity independently of the period
-- containing the proposed transition. No dates or amounts are backfilled.
begin;
create or replace function public.review_contact_migration(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_effective date
) returns jsonb language sql stable security definer set search_path = '' as $$
  with scope as (
    select e.id
    from public.enrollments e
    join public.students s on s.id=e.student_id and s.tenant_id=e.tenant_id
    where e.tenant_id=p_tenant and s.account_id=p_account and e.student_id=p_student
      and e.id=p_enrollment and e.status='active' and e.service_type='private'
      and e.plan_name='Ongoing subscription' and e.custom_fields->>'origin'='native_enrollment_v1'
      and isfinite(p_effective)
  ), periods as (
    select p.id,p.service_start,p.service_end,p.issue_date,
      daterange(p.service_start,p.service_end,'[)') as span
    from public.contact_billing_periods p join scope on scope.id=p.enrollment_id
  ), historical as (
    select p.*, v.period_id is null as missing_total,
      daterange(p.service_start,least(p.service_end,p_effective),'[)') as elapsed
    from periods p left join public.contact_tuition_totals v on v.period_id=p.id
    where p.service_start<p_effective
  )
  select case when t.enrollment_id is null then
    jsonb_build_object('effectiveFrom',p_effective,'missingTerms',true)
  else jsonb_build_object(
    'effectiveFrom',p_effective,'serviceStart',r.service_start,
    'serviceEndExclusive',r.service_end,'issueDate',r.issue_date,'anchor',t.cycle_anchor,
    'currentPlan',t.plan_id,'currentRateCents',t.rate_cents,'currentBasis',t.basis,
    'currentCadence',t.cadence,'currentRevision',t.setup_revision,
    'blockingInvoices',array(select distinct c.invoice_id from public.contact_tuition_coverage c
      join periods p on p.id=c.period_id where c.service_end>p_effective order by c.invoice_id),
    'periodReviewRequired',exists(select from periods where service_end>p_effective),
    'firstGap',(select jsonb_build_object('start',lower(gap),'last',upper(gap)-1)
      from unnest(datemultirange(daterange(t.starts_on,p_effective,'[)')) -
        coalesce((select range_agg(elapsed) from historical),'{}'::datemultirange)) gap
      order by lower(gap) limit 1),
    'missingTotals',(select count(*) from historical where missing_total),
    'incompleteCoverage',(select count(*) from historical h
      where not (h.elapsed <@ coalesce((select range_agg(daterange(c.service_start,c.service_end,'[)'))
        from public.contact_tuition_coverage c where c.period_id=h.id),'{}'::datemultirange))),
    'unlinkedInvoices',(select count(*) from public.contact_charges c
      where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
      and (c.student_id=p_student or c.student_id is null)
      and not exists(select from public.contact_tuition_coverage a
        where (a.tenant_id,a.account_id,a.invoice_id)=(c.tenant_id,c.account_id,c.id)))
  ) end
  from scope left join public.contact_billing_terms t on t.enrollment_id=scope.id
  left join periods r on r.span @> (p_effective-1)
  where t.enrollment_id is null or (t.ends_before is null and t.starts_on<p_effective
    and t.tenant_id=p_tenant and t.account_id=p_account and t.student_id=p_student)
$$;
revoke all on function public.review_contact_migration(uuid,uuid,uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.review_contact_migration(uuid,uuid,uuid,uuid,date) to service_role;
commit;
