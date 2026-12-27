begin;
-- Orders have no calendar slot. Store the agreed terms, independent of later edits.
create table public.service_orders (
 tenant_id uuid not null, id uuid not null, account_id uuid not null references public.accounts(id),
 service_id text not null, description text not null, staff_id text, staff_name text,
 basis text not null check (basis in ('fixed','hour','day')),
 timing text not null check (timing in ('booking','completion','manual')),
 quantity integer not null check (quantity>0), rate integer not null check(rate>0),
 cents integer not null check(cents between 1 and 999999999),
 created_by uuid not null, created_at timestamptz not null default now(),
 payer_id uuid, payer_revision uuid,
 completed_by uuid, completed_at timestamptz, invoice_id uuid, request jsonb not null,
 primary key(tenant_id,id), unique(tenant_id,account_id,invoice_id),
 foreign key(tenant_id,account_id,invoice_id) references public.contact_charges(tenant_id,account_id,id)
);
alter table public.service_orders enable row level security;
revoke all on public.service_orders from public,anon,authenticated,service_role;
grant select on public.service_orders to service_role;

-- Keep the original request immutable for retries. Record each recipient change separately.
create table public.service_order_payer_changes (
 revision uuid primary key, tenant_id uuid not null, order_id uuid not null,
 prior_payer uuid, payer_id uuid not null, changed_by uuid not null,
 changed_at timestamptz not null default clock_timestamp(),
 foreign key(tenant_id,order_id) references public.service_orders(tenant_id,id)
);
alter table public.service_order_payer_changes enable row level security;
revoke all on public.service_order_payer_changes from public,anon,authenticated,service_role;

create function public.service_order_action(p_tenant uuid,p_actor uuid,p_auth_source text,p_action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 key_id uuid:=(p_action->>'id')::uuid;
 op text:=p_action->>'op';
 item public.service_orders%rowtype;
 setup jsonb;
 svc jsonb;
 staff text;
 qty integer;
 rate_cents bigint;
 total bigint;
 zone text;
 issue boolean:=false;
 label text;
begin
 if p_auth_source is distinct from 'supabase' or not exists (
   select 1 from public.tenant_memberships m join public.roles r on (m.tenant_id,m.role_id)=(r.tenant_id,r.id)
   where m.id=p_actor and m.tenant_id=p_tenant and m.status='active' and r.key='owner'
 ) then raise insufficient_privilege; end if;
 if key_id is null or op is null or op not in ('create','complete','issue','reassign') then raise exception 'invalid action'; end if;
 perform pg_advisory_xact_lock(hashtextextended('order:'||p_tenant::text||key_id::text,0));
 select * into item from public.service_orders where tenant_id=p_tenant and id=key_id for update;
 if found and op='create' then
   if item.request is distinct from p_action then raise exception 'conflicting retry' using errcode='PT409'; end if;
 elsif op='create' then
   select state->'setup' into strict setup from public.academy_workspaces where tenant_id=p_tenant for share;
   select s->'values' into strict svc from jsonb_array_elements(setup->'services') s where s->>'id'=p_action->>'service';
   if (svc->>'bookingKind'='order' and svc->>'enabled' is distinct from 'No'
       and length(trim(svc->>'name')) between 1 and 90 and svc->>'orderRate' ~ '^[0-9]{1,7}([.][0-9]{1,2})?$'
       and svc->>'orderBasis' in ('fixed','hour','day') and svc->>'invoiceTiming' in ('booking','completion','manual')
       and svc->>'orderBasis'=p_action->>'basis' and svc->>'invoiceTiming'=p_action->>'timing'
       and svc->>'name'=p_action->>'name' and p_action->>'quantity' ~ '^[1-9][0-9]{0,5}$') is not true
       then raise exception 'check service' using errcode='PT409'; end if;
   qty:=(p_action->>'quantity')::integer;
   rate_cents:=((svc->>'orderRate')::numeric*100)::bigint;
   total:=case svc->>'orderBasis' when 'hour' then round(rate_cents*qty/60.0) else rate_cents*qty end;
   if (svc->>'orderBasis'='fixed' and qty<>1) or total not between 1 and 999999999
      or total::text is distinct from p_action->>'cents' or rate_cents::text is distinct from p_action->>'rate'
      then raise exception 'check price' using errcode='PT409'; end if;
   perform 1 from public.accounts where tenant_id=p_tenant and id=(p_action->>'account')::uuid for share;
   if not found then raise no_data_found; end if;
   if nullif(p_action->>'staff','') is not null then
     select t#>>'{values,name}' into strict staff from jsonb_array_elements(setup->'teachers') t
       where t->>'id'=p_action->>'staff' and t#>>'{values,enabled}' is distinct from 'No';
   end if;
   perform public.service_invoice_recipient(p_tenant,(p_action->>'account')::uuid,p_action->>'payer');
   insert into public.service_orders(tenant_id,id,account_id,service_id,description,staff_id,staff_name,basis,timing,quantity,rate,cents,created_by,request,payer_id)
   values(p_tenant,key_id,(p_action->>'account')::uuid,p_action->>'service',svc->>'name',nullif(p_action->>'staff',''),staff,
      svc->>'orderBasis',svc->>'invoiceTiming',qty,rate_cents,total,p_actor,p_action,(p_action->>'payer')::uuid) returning * into item;
   issue:=item.timing='booking';
 elsif item.id is null then raise no_data_found;
 elsif item.payer_revision::text is distinct from p_action->>'revision' then
   raise exception 'payer changed' using errcode='PT409';
 elsif op='reassign' then
   if item.invoice_id is not null then raise exception 'already invoiced' using errcode='PT409'; end if;
   if p_action->>'payer' is null then raise exception 'choose a payer' using errcode='PT412'; end if;
   perform public.service_invoice_recipient(p_tenant,item.account_id,p_action->>'payer');
   if item.payer_id is distinct from (p_action->>'payer')::uuid then
     item.payer_revision:=gen_random_uuid();
     insert into public.service_order_payer_changes(revision,tenant_id,order_id,prior_payer,payer_id,changed_by)
       values(item.payer_revision,p_tenant,key_id,item.payer_id,(p_action->>'payer')::uuid,p_actor);
     update public.service_orders set payer_id=(p_action->>'payer')::uuid,payer_revision=item.payer_revision
       where tenant_id=p_tenant and id=key_id;
   end if;
 elsif op='complete' and item.completed_at is null then
   update public.service_orders set completed_at=now(),completed_by=p_actor where tenant_id=p_tenant and id=key_id;
   issue:=item.timing='completion';
 elsif op='issue' then
   if item.timing<>'manual' then raise exception 'wrong timing' using errcode='PT409'; end if;
   issue:=true;
 end if;
 if issue and item.invoice_id is null then
   select state#>>'{setup,school,0,values,timezone}' into strict zone from public.academy_workspaces where tenant_id=p_tenant;
   if not exists(select 1 from pg_timezone_names where name=zone) then raise exception 'check school timezone' using errcode='PT409'; end if;
   item.invoice_id:=gen_random_uuid();
   label:=item.description||case item.basis when 'hour' then ' · '||item.quantity||' min' when 'day' then ' · '||item.quantity||case when item.quantity=1 then ' day' else ' days' end else '' end;
   perform public.contact_invoice_workspace(p_tenant,item.account_id,p_actor,jsonb_build_object(
     'kind','create','id',item.invoice_id,'student',null,'draft',false,'description',label,'cents',item.cents,
     'credit',0,'due',(now() at time zone zone)::date,'detail',jsonb_build_object('message','','serviceRecipient',
      public.service_invoice_recipient(p_tenant,item.account_id,item.payer_id::text),'fields','[]'::jsonb,
     'lines',jsonb_build_array(jsonb_build_object('description',label,'quantity',1,'rate',item.cents)))));
   update public.service_orders set invoice_id=item.invoice_id where tenant_id=p_tenant and id=key_id;
 end if;
 return jsonb_build_object('id',key_id,'invoice',item.invoice_id);
end $$;
revoke all on function public.service_order_action(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.service_order_action(uuid,uuid,text,jsonb) to service_role;
commit;
