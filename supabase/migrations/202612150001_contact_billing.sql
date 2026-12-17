-- USD minor units. Account ownership uses students.account_id, never display links.
begin;
create table public.contact_charges (
  tenant_id uuid not null,
  account_id uuid not null references public.accounts(id) on delete restrict,
  id uuid not null,
  student_id uuid references public.students(id) on delete restrict,
  description text not null check (length(btrim(description)) between 1 and 120),
  cents integer not null check (cents between 1 and 999999999),
  credit integer not null check (credit >= 0 and credit < cents),
  due date not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  issued_by uuid,
  primary key (tenant_id, account_id, id)
);
alter table public.contact_charges enable row level security;
revoke all on public.contact_charges from public, anon, authenticated, service_role;

-- A cash receipt can cover several invoices. Never accept card details.
create table public.contact_cash_receipts (
  tenant_id uuid not null,
  account_id uuid not null,
  id uuid not null,
  actor uuid not null,
  received_at timestamptz not null default now(),
  cents integer not null check (cents between 1 and 999999999),
  scope_student uuid,
  primary key (tenant_id,account_id,id)
);
create table public.contact_cash_allocations (
  tenant_id uuid not null,
  account_id uuid not null,
  receipt_id uuid not null,
  charge_id uuid not null,
  cents integer not null check (cents > 0),
  primary key (tenant_id,account_id,receipt_id,charge_id),
  foreign key (tenant_id,account_id,receipt_id) references public.contact_cash_receipts,
  foreign key (tenant_id,account_id,charge_id) references public.contact_charges
);
alter table public.contact_cash_receipts enable row level security;
alter table public.contact_cash_allocations enable row level security;
revoke all on public.contact_cash_receipts, public.contact_cash_allocations from public,anon,authenticated,service_role;
create index contact_cash_charge on public.contact_cash_allocations(tenant_id,account_id,charge_id);

create function public.contact_billing(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  receipt public.contact_cash_receipts;
  balance record;
  unallocated integer;
  applied integer;
  account_name text;
  item public.contact_charges;
  target uuid := (p_action->>'id')::uuid;
  learner uuid := (p_action->>'student')::uuid;
begin
  select name into account_name from public.accounts where tenant_id=p_tenant and id=p_account;
  if not found then raise exception 'unknown account' using errcode='P0002'; end if;
  if p_action is not null then
    if p_actor is null then raise exception 'missing actor'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select * into item from public.contact_charges where tenant_id=p_tenant and account_id=p_account and id=target;
    if p_action->>'kind'='create' then
      if learner is not null then
        perform 1 from public.students where tenant_id=p_tenant and account_id=p_account and id=learner for share;
        if not found then raise exception 'wrong student' using errcode='P0002'; end if;
      end if;
      if item.id is null then
        insert into public.contact_charges(tenant_id,account_id,id,student_id,description,cents,credit,due,created_by,issued_at,issued_by)
        values(p_tenant,p_account,target,learner,p_action->>'description',(p_action->>'cents')::integer,
          (p_action->>'credit')::integer,(p_action->>'due')::date,p_actor,
          case when p_action->>'draft'='false' then now() end, case when p_action->>'draft'='false' then p_actor end);
      elsif (item.student_id,item.description,item.cents,item.credit,item.due,item.created_by,item.issued_at is null)
        is distinct from (learner,p_action->>'description',(p_action->>'cents')::integer,(p_action->>'credit')::integer,
          (p_action->>'due')::date,p_actor,(p_action->>'draft')::boolean) then
        raise exception 'conflicting retry' using errcode='P0001';
      end if;
    elsif p_action->>'kind'='issue' and item.id is not null then
      if item.student_id is not null then
        perform 1 from public.students where tenant_id=p_tenant and account_id=p_account and id=item.student_id for share;
        if not found then raise exception 'student moved' using errcode='P0002'; end if;
      end if;
      update public.contact_charges set issued_at=now(),issued_by=p_actor
        where tenant_id=p_tenant and account_id=p_account and id=target and issued_at is null;
    elsif p_action->>'kind'='cash' then
      unallocated := (p_action->>'cents')::integer;
      select * into receipt from public.contact_cash_receipts
        where tenant_id=p_tenant and account_id=p_account and id=target;
      if found then
        if (receipt.actor,receipt.cents,receipt.scope_student) is distinct from (p_actor,unallocated,learner) then
          raise exception 'conflicting retry' using errcode='P0001';
        end if;
      else
        insert into public.contact_cash_receipts(tenant_id,account_id,id,actor,cents,scope_student)
          values(p_tenant,p_account,target,p_actor,unallocated,learner);
        -- Reject stale confirmations. A concurrent payment must not spill onto another bill.
        if (p_action->>'expected')::bigint is distinct from (
          select coalesce(sum(c.cents-c.credit-coalesce((select sum(a.cents) from public.contact_cash_allocations a
            where a.tenant_id=p_tenant and a.account_id=p_account and a.charge_id=c.id),0)),0)
          from public.contact_charges c where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
            and (learner is null or c.student_id=learner)
        ) then raise exception 'balance changed' using errcode='P0001'; end if;
        for balance in select c.id,c.cents-c.credit-coalesce(sum(a.cents),0) as owed
          from public.contact_charges c left join public.contact_cash_allocations a
            on a.tenant_id=c.tenant_id and a.account_id=c.account_id and a.charge_id=c.id
          where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
            and (learner is null or c.student_id=learner)
          group by c.tenant_id,c.account_id,c.id order by c.due,c.issued_at,c.id
        loop
          exit when unallocated=0;
          applied := least(balance.owed,unallocated);
          if applied>0 then
            insert into public.contact_cash_allocations values(p_tenant,p_account,target,balance.id,applied);
            unallocated := unallocated-applied;
          end if;
        end loop;
        if unallocated<>0 then raise exception 'exceeds balance' using errcode='P0001'; end if;
      end if;
    else raise exception 'invalid action' using errcode='P0002';
    end if;
  end if;
  return jsonb_build_object('name',account_name,
    'students',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',concat_ws(' ',p.first_name,p.last_name)) order by p.first_name,s.id)
      from public.students s join public.people p on p.id=s.person_id and p.tenant_id=p_tenant
      where s.tenant_id=p_tenant and s.account_id=p_account),'[]'::jsonb),
    'charges',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'student',c.student_id,'description',c.description,
      'cents',c.cents,'credit',c.credit,'due',c.due,'draft',c.issued_at is null,'paid',coalesce((select sum(a.cents) from public.contact_cash_allocations a
        where a.tenant_id=c.tenant_id and a.account_id=c.account_id and a.charge_id=c.id),0)) order by c.created_at desc)
      from public.contact_charges c where c.tenant_id=p_tenant and c.account_id=p_account),'[]'::jsonb));
end $$;
revoke all on function public.contact_billing(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.contact_billing(uuid,uuid,uuid,jsonb) to service_role;
commit;
