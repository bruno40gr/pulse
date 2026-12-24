-- One hypothetical link between an existing invoice and a complete missing
-- cycle. The document dates are supplied for comparison only.
begin;
create function public.preview_contact_reconciliation(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_effective date,
  p_invoice uuid,p_start date,p_last date,p_issued date
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  review jsonb;
  bill public.contact_charges;
  anchor_day date;
  cycle integer;
  days integer;
  expected_start date;
  expected_end date;
  gap_last date;
begin
  if p_start is null or p_last is null or p_issued is null or p_effective is null
    or not (isfinite(p_start) and isfinite(p_last) and isfinite(p_issued) and isfinite(p_effective))
    or p_start>p_last or p_last>=p_effective then return null; end if;

  review := public.review_contact_migration(p_tenant,p_account,p_student,p_enrollment,p_effective);
  if review is null or review ? 'missingTerms' then return null; end if;
  select * into bill from public.contact_charges
    where tenant_id=p_tenant and account_id=p_account and student_id=p_student
      and id=p_invoice and issued_at is not null;
  if not found then return null; end if;
  if exists(select from public.contact_tuition_coverage
            where tenant_id=p_tenant and account_id=p_account and invoice_id=p_invoice)
     or exists(select from public.contact_tuition_lines
               where tenant_id=p_tenant and account_id=p_account and invoice_id=p_invoice)
  then return jsonb_build_object('status','linked'); end if;
  gap_last := (review#>>'{firstGap,last}')::date;
  if p_start is distinct from (review#>>'{firstGap,start}')::date or p_last>gap_last then
    return jsonb_build_object('status','outsideGap');
  end if;
  if p_issued>bill.due or p_issued>current_date then
    return jsonb_build_object('status','issueDate');
  end if;
  if review->>'currentBasis'<>'Fixed amount' or bill.credit<>0 or
     (bill.invoice_detail is not null and
       (jsonb_array_length(bill.invoice_detail->'lines') is distinct from 1 or
        bill.invoice_detail#>>'{lines,0,quantity}' is distinct from '1')) then
    return jsonb_build_object('status','itemized');
  end if;
  if bill.cents is distinct from (review->>'currentRateCents')::integer then
    return jsonb_build_object('status','price');
  end if;

  -- Advance from the original anchor so a February clamp cannot drift into March.
  anchor_day := (review->>'anchor')::date;
  if review->>'currentCadence'='Monthly' then
    cycle := (extract(year from p_start)-extract(year from anchor_day))*12
      + extract(month from p_start)-extract(month from anchor_day);
    expected_start := anchor_day+make_interval(months=>cycle);
    expected_end := anchor_day+make_interval(months=>cycle+1);
  else
    days := case review->>'currentCadence' when 'Weekly' then 7 when 'Every two weeks' then 14 end;
    cycle := (p_start-anchor_day)/days;
    expected_start := anchor_day+days*cycle;
    expected_end := expected_start+days;
  end if;
  if cycle not between 0 and 11999 or p_start is distinct from expected_start or
     p_last is distinct from expected_end-1 then
    return jsonb_build_object('status','cycle');
  end if;
  return jsonb_build_object('status','preview','invoice',bill.id,'cents',bill.cents,
    'start',p_start,'last',p_last,'issued',p_issued,
    'remainingStart',case when p_last<gap_last then p_last+1 end,'gapLast',gap_last);
end $$;
revoke all on function public.preview_contact_reconciliation(uuid,uuid,uuid,uuid,date,uuid,date,date,date)
  from public,anon,authenticated;
grant execute on function public.preview_contact_reconciliation(uuid,uuid,uuid,uuid,date,uuid,date,date,date)
  to service_role;
commit;
