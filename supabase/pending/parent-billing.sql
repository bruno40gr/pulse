-- Contacts › ODE-120. Install after parent-access and native payments.
begin;
set local lock_timeout='5s';
create table public.parent_billing_requests (
  id uuid primary key,
  tenant_id uuid not null,
  account_id uuid not null,
  requester uuid not null,
  grant_id uuid not null references public.parent_portal_grants(id),
  kind text not null check (kind in ('invoice','payer')),
  student_id uuid not null,
  enrollment_id uuid,
  proposed uuid,
  period_start date,
  period_end date,
  purpose text,
  summary text not null,
  status text not null check (status in ('awaiting','pending','withdrawn','declined','reviewed')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  reviewer uuid,
  reviewed_at timestamptz
);
alter table public.parent_billing_requests enable row level security;
revoke all on public.parent_billing_requests from public,anon,authenticated,service_role;
create index family_request_scope on public.parent_billing_requests(tenant_id,account_id,created_at desc);
create unique index family_request_invoice on public.parent_billing_requests
 (tenant_id,account_id,requester,student_id,period_start,period_end,purpose) where kind='invoice' and status='pending';
create unique index family_request_payer on public.parent_billing_requests
 (tenant_id,account_id,enrollment_id) where kind='payer' and status in ('awaiting','pending');

create function public.family_billing(p_tenant uuid,p_login uuid,p_command jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  family jsonb; me uuid; acct uuid; grant_key uuid; options jsonb; learner jsonb; plan jsonb;
  action text:=p_command->>'action'; target uuid:=(p_command->>'id')::uuid;
  candidate uuid:=(p_command->>'payer')::uuid; first_day date:=(p_command->>'from')::date;
  last_day date:=(p_command->>'to')::date; purpose_text text:=p_command->>'purpose';
begin
  family:=public.parent_login_schedule(p_tenant,p_login);
  me:=(family#>>'{holder,id}')::uuid;
  acct:=(family->>'accountId')::uuid;
  select id into grant_key from public.parent_portal_grants where tenant_id=p_tenant and account_id=acct
    and login_id=p_login and person_id=me and revoked_at is null for share;
  if not found then raise insufficient_privilege; end if;
  -- No email, staff data or payment credentials in the holder picker.
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',concat_ws(' ',p.first_name,p.last_name)) order by p.id),'[]')
    into options from public.people p
    where p.tenant_id=p_tenant and p.id<>me and btrim(concat_ws(' ',p.first_name,p.last_name))<>'' and exists(select from public.parent_email_holder(p_tenant,lower(btrim(p.email))) h
      where h.account_id=acct and h.person_id=p.id);
  if action in ('invoice','payer') then
    -- Expire orphaned requests before enforcing uniqueness for a replacement.
    update public.parent_billing_requests r set status='withdrawn',responded_at=now()
      where r.tenant_id=p_tenant and r.account_id=acct and r.status in ('awaiting','pending')
        and (not exists(select from public.parent_portal_grants g where g.id=r.grant_id and g.revoked_at is null)
          or (r.kind='payer' and not exists(select from public.account_holders h
            where h.tenant_id=p_tenant and h.account_id=acct and h.person_id=r.proposed)));
    select s into learner from jsonb_array_elements(family->'students') s where s->>'id'=p_command->>'student';
    if learner is null then raise insufficient_privilege; end if;
    if action='invoice' then
      if first_day is null or last_day is null or first_day>last_day or
        coalesce(purpose_text,'') not in ('Itemized invoice','Reimbursement','Tax records') then raise invalid_parameter_value; end if;
    else
      select s into plan from jsonb_array_elements(family->'subscriptions') s
        where s->>'studentId'=learner->>'id' and s->>'id'=p_command->>'plan';
      if plan is null or not exists(select from jsonb_array_elements(options) o where o->>'id'=candidate::text)
        then raise insufficient_privilege; end if;
    end if;
    insert into public.parent_billing_requests(id,tenant_id,account_id,requester,grant_id,kind,student_id,enrollment_id,
      proposed,period_start,period_end,purpose,summary,status)
    values(target,p_tenant,acct,me,grant_key,action,(learner->>'id')::uuid,(plan->>'id')::uuid,candidate,
      first_day,last_day,purpose_text,concat_ws(' · ',learner->>'name',plan->>'program',purpose_text,
        case when action='invoice' then first_day::text||' – '||last_day::text end),
      case when action='invoice' then 'pending' else 'awaiting' end);
  elsif action in ('withdraw','accept','decline') then
    update public.parent_billing_requests r set
      status=case action when 'withdraw' then 'withdrawn' when 'accept' then 'pending' else 'declined' end,
      responded_at=now()
    where r.id=target and r.tenant_id=p_tenant and r.account_id=acct and
      ((action='withdraw' and r.grant_id=grant_key and r.status in ('pending','awaiting')) or
       (action in ('accept','decline') and r.proposed=me and r.status='awaiting' and
        exists(select from public.parent_portal_grants g where g.id=r.grant_id and g.revoked_at is null) and
        exists(select from jsonb_array_elements(family->'subscriptions') s where s->>'id'=r.enrollment_id::text
          and s->>'studentId'=r.student_id::text)));
    if not found then raise insufficient_privilege; end if;
  elsif action is distinct from 'read' then raise invalid_parameter_value;
  end if;
  return jsonb_build_object('holders',options,'payers',coalesce((
    select jsonb_agg(btrim(concat_ws(' ',p.first_name,p.last_name)) order by p.last_name,p.first_name,p.id)
    from public.service_invoice_payers v join public.account_holders h using(tenant_id,account_id,person_id)
    join public.people p on p.tenant_id=v.tenant_id and p.id=v.person_id
    where v.tenant_id=p_tenant and v.account_id=acct and v.verified_at<=now() and v.revoked_at is null
      and (p.id=me or exists(select from jsonb_array_elements(options) o where o->>'id'=p.id::text))
      and btrim(concat_ws(' ',p.first_name,p.last_name))<>''),'[]'),'requests',coalesce((
    select jsonb_agg(jsonb_build_object('id',r.id,'summary',r.summary,'kind',r.kind,'status',r.status,
      'mine',r.requester=me,'date',r.created_at::date,'payer',concat_ws(' ',p.first_name,p.last_name)) order by r.created_at desc)
    from public.parent_billing_requests r
    left join public.people p on p.tenant_id=r.tenant_id and p.id=r.proposed
    join public.parent_portal_grants g on g.id=r.grant_id and g.revoked_at is null
    where r.tenant_id=p_tenant and r.account_id=acct
      and (r.proposed is null or exists(select from public.account_holders h where h.tenant_id=p_tenant
        and h.account_id=acct and h.person_id=r.proposed)) and (r.grant_id=grant_key or r.proposed=me)
      and exists(select from jsonb_array_elements(family->'students') s where s->>'id'=r.student_id::text)
    ),'[]'),'transactions',coalesce((
    select jsonb_agg(jsonb_build_object('id',e.id,'invoice',x.charge_id,'date',e.day,'method',r.method,
      'cents',e.cents) order by e.day desc,e.logged desc,e.id,x.charge_id)
    from public.contact_cash_receipts r join public.contact_cash_allocations x
      on (x.tenant_id,x.account_id,x.receipt_id)=(r.tenant_id,r.account_id,r.id)
    cross join lateral (
      select r.id,coalesce(r.paid_on,(r.received_at at time zone 'America/Los_Angeles')::date) as day,r.received_at as logged,x.cents
      union all select f.id,f.returned_on,f.recorded_at,-f.cents from public.contact_manual_returns f
      where (f.tenant_id,f.account_id,f.receipt_id,f.charge_id)=(x.tenant_id,x.account_id,x.receipt_id,x.charge_id)
    ) e where r.tenant_id=p_tenant and r.account_id=acct and r.payer_person_id=me
      and exists(select from jsonb_array_elements(family->'invoices') i where i->>'id'=x.charge_id::text)
    ),'[]'));
end $$;
revoke all on function public.family_billing(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.family_billing(uuid,uuid,jsonb) to service_role;

-- Review acknowledges a request. It cannot issue an invoice, move debt or authorize a payment.
create function public.review_family_billing(p_tenant uuid,p_account uuid,p_actor uuid,p_id uuid,p_status text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  if p_id is not null then
    update public.parent_billing_requests r set status=p_status,reviewer=p_actor,reviewed_at=now()
    where r.tenant_id=p_tenant and r.account_id=p_account and r.id=p_id and r.status='pending'
      and p_status in ('reviewed','declined')
      and exists(select from public.parent_portal_grants g where g.id=r.grant_id and g.revoked_at is null);
    if not found then raise insufficient_privilege; end if;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'summary',r.summary,'date',r.created_at::date,
    'requester',concat_ws(' ',a.first_name,a.last_name),'payer',concat_ws(' ',p.first_name,p.last_name))
    order by r.created_at) from public.parent_billing_requests r
    join public.parent_portal_grants g on g.id=r.grant_id and g.revoked_at is null
    join public.people a on a.tenant_id=r.tenant_id and a.id=r.requester
    left join public.people p on p.tenant_id=r.tenant_id and p.id=r.proposed
    where r.tenant_id=p_tenant and r.account_id=p_account and r.status='pending'),'[]');
end $$;
revoke all on function public.review_family_billing(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_family_billing(uuid,uuid,uuid,uuid,text) to service_role;
commit;
