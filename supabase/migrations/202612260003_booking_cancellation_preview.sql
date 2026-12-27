begin;
-- Preview only. Calculate from the current booking, including changes to its time.
create function public.booking_cancellation_preview(
  p_state jsonb, p_booking text, p_service text, p_amount bigint, p_paid bigint, p_now timestamptz
) returns jsonb language plpgsql stable set search_path='' as $$
declare
  booking jsonb;
  policy jsonb;
  zone text := p_state#>>'{setup,school,0,values,timezone}';
  hours text;
  local_start timestamp;
  starts timestamptz;
  timely boolean;
  action text;
  treatment text;
  review constant jsonb := '{"action":"review"}';
begin
  if (p_amount>0 and p_paid between 0 and p_amount and isfinite(p_now)
      and jsonb_array_length(p_state#>'{setup,school}')=1
      and length(trim(p_service))>0) is not true then return review; end if;
  select b into strict booking from jsonb_array_elements(p_state#>'{snapshot,data,calendarBookings}') b
    where b->>'id'=p_booking;
  select service->'values' into strict policy from jsonb_array_elements(p_state#>'{setup,services}') service
    where service->>'id'=p_service;
  hours := policy->>'cancellationNoticeHours';
  if (booking->>'status'='Scheduled' and booking->>'repeat'='once'
    and hours ~ '^[0-9]{1,5}$' and booking->>'date' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
    and booking->>'time' ~ '^([01][0-9]|2[0-3]):(00|30)$'
    and exists(select 1 from pg_timezone_names where name=zone)) is not true then return review; end if;
  local_start := ((booking->>'date')||' '||(booking->>'time'))::timestamp;
  starts := local_start at time zone zone;
  -- Reject skipped or repeated wall times and leave no-shows to staff.
  if starts<=p_now or starts at time zone zone <> local_start
    or (starts-interval '1 hour') at time zone zone = local_start
    or (starts+interval '1 hour') at time zone zone = local_start then return review; end if;
  timely := starts-p_now >= make_interval(hours=>hours::integer);
  action := policy->>(case when timely then 'cancellationTimelyAction' else 'cancellationLateAction' end);
  if action='retain' then
    return jsonb_build_object('action','retain','timely',timely,'due',p_amount-p_paid);
  end if;
  if action is distinct from 'waive' then return review; end if;
  treatment := policy->>'cancellationPaidAction';
  if p_paid>0 and (treatment in ('refund','credit')) is not true then return review; end if;
  return jsonb_build_object('action','waive','timely',timely,'waive',p_amount-p_paid,
    'refund',case when treatment='refund' then p_paid else 0 end,
    'credit',case when treatment='credit' then p_paid else 0 end);
exception when no_data_found or too_many_rows or data_exception then return review;
end $$;
revoke all on function public.booking_cancellation_preview(jsonb,text,text,bigint,bigint,timestamptz)
  from public,anon,authenticated,service_role;

create or replace function public.booking_invoice_review(p_tenant uuid,p_booking text,p_actor uuid,p_auth_source text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  result jsonb;
  owner_access boolean;
  service_key text;
begin
  select r.key='owner' and p_auth_source='supabase' into owner_access
  from public.tenant_memberships m join public.roles r on r.tenant_id=m.tenant_id and r.id=m.role_id
  where m.id=p_actor and m.tenant_id=p_tenant and m.status='active';
  if not found then raise exception 'No membership' using errcode='42501'; end if;

  select case when owner_access then jsonb_build_object(
      'linked',true,'amount',c.cents-c.credit,'paid',coalesce((
        select sum(a.cents) from public.contact_cash_allocations a
        where (a.tenant_id,a.account_id,a.charge_id)=(i.tenant_id,i.account_id,i.invoice_id)
      ),0))
    else jsonb_build_object('linked',true) end,i.service_id into result,service_key
  from public.booking_invoices i
  join public.contact_charges c on (c.tenant_id,c.account_id,c.id)=(i.tenant_id,i.account_id,i.invoice_id)
  where i.tenant_id=p_tenant and i.booking_id=p_booking;
  if owner_access and result->>'linked'='true' then
    result := result || jsonb_build_object('cancellation',public.booking_cancellation_preview(
      (select state from public.academy_workspaces where tenant_id=p_tenant),
      p_booking,service_key,(result->>'amount')::bigint,(result->>'paid')::bigint,statement_timestamp()));
  end if;
  return coalesce(result,jsonb_build_object('linked',false));
end $$;
revoke all on function public.booking_invoice_review(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.booking_invoice_review(uuid,text,uuid,text) to service_role;
commit;
