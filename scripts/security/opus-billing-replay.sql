-- Disposable PostgreSQL only. Load normalized, independently reviewed USD rows
-- into temporary staging. No app grants, CSV parser, permanent function or commit.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;
create temp table snapshots (like public.opus_billing_snapshots including all) on commit drop;
create temp table payers (like public.opus_billing_payers including all) on commit drop;
create temp table invoices (like public.opus_billing_invoices including all) on commit drop;
create temp table transactions (like public.opus_billing_transactions including all) on commit drop;
create temp table holds (like public.opus_billing_holds including all) on commit drop;

create function pg_temp.full_id(value text) returns boolean language sql immutable as $$
  select value ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
$$;

create function pg_temp.replay(school uuid, day_key date, expected_accounts integer,
  expected_balance bigint, expected_holds integer) returns text
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  part text;
  parts constant text[] := array['snapshots','payers','invoices','transactions','holds'];
  invalid boolean;
  occupied boolean := false;
  present boolean;
begin
  if school is null or day_key is null or not isfinite(day_key)
    or not exists (select from pg_temp.snapshots)
    or (select count(*) from pg_temp.snapshots) is distinct from expected_accounts
    or (select sum(balance_cents) from pg_temp.snapshots) is distinct from expected_balance
    or (select count(*) from pg_temp.holds) is distinct from expected_holds
    or exists (select from pg_temp.snapshots where not reviewed) then
    raise exception 'Incomplete review manifest';
  end if;
  if exists (select from pg_temp.payers where not pg_temp.full_id(payer_id))
    or exists (select from pg_temp.invoices where not pg_temp.full_id(invoice_id) or not isfinite(due))
    or exists (select from pg_temp.holds where not pg_temp.full_id(source_id))
    or exists (select from pg_temp.transactions where not pg_temp.full_id(transaction_id)
      or not isfinite(posted_at) or not isfinite(funded_at)) then
    raise exception 'Invalid source key or date';
  end if;
  -- The workspace requires a full, voided cash reversal. An absent original
  -- stays absent; a supplied original requires a reciprocal, scoped match.
  if exists (select from pg_temp.transactions t join pg_temp.invoices i using (invoice_id)
    where t.evidence in ('cash_original','cash_reversal') and
      (i.status <> 'Voided' or i.total_cents is distinct from abs(t.cents::bigint)
       or (t.evidence='cash_original' and not exists
         (select from pg_temp.transactions r where r.original_id=t.transaction_id)))) then
    raise exception 'Invalid reversal evidence';
  end if;

  perform pg_advisory_xact_lock(hashtext(school::text),day_key-date '2000-01-01');
  foreach part in array parts loop
    execute format('select exists(select from pg_temp.%I where tenant_id<>$1 or as_of<>$2),
      exists(select from public.%I where tenant_id=$1 and as_of=$2)',part,'opus_billing_'||part)
      into invalid,present using school,day_key;
    if invalid then raise exception 'Mixed snapshot scope'; end if;
    occupied := occupied or present;
  end loop;
  foreach part in array parts loop
    if occupied then
      -- Compare every column in both directions, including nulls and evidence.
      execute format('with stored as (select * from public.%I where tenant_id=$1 and as_of=$2)
        select exists((table stored except all table pg_temp.%I)
          union all (table pg_temp.%I except all table stored))', 'opus_billing_'||part,part,part)
        into invalid using school,day_key;
      if invalid then raise exception 'Conflicting snapshot replay'; end if;
    else
      execute format('insert into public.%I table pg_temp.%I','opus_billing_'||part,part);
    end if;
  end loop;
  if exists (select from pg_temp.snapshots s
    where public.read_opus_billing(school,s.account_id,day_key) is null) then
    raise exception 'Snapshot failed account reconciliation';
  end if;
  return case when occupied then 'unchanged' else 'loaded' end;
end $$;

do $$
declare
  t uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  d date := '2026-12-19'; p text := gen_random_uuid(); q text := gen_random_uuid();
  i text := gen_random_uuid(); j text := gen_random_uuid(); h text := gen_random_uuid();
  first_version tid;
begin
  insert into public.tenants(id,name) values(t,'Replay fixture');
  insert into public.accounts(id,tenant_id,name) values(a,t,'Account'),(b,t,'Prospect');
  insert into pg_temp.snapshots values(t,a,'fixture',d,1,2,5250,true),(t,b,'fixture',d,1,0,4000,true);
  insert into pg_temp.payers values(t,a,d,p,'review A'),(t,b,d,q,'review B');
  insert into pg_temp.invoices values(t,a,d,i,'#same',p,null,'Open',d,10500,5250,5250),
    (t,b,d,j,'#same',q,null,'Open',d,4000,0,4000);
  insert into pg_temp.transactions values
    (t,a,d,gen_random_uuid(),i,p,d,null,'Credit Card','Successful',5250,null,300,'matched_successful_card',p),
    (t,a,d,gen_random_uuid(),i,p,d,null,'Credit Card','Failed',5250,null,null,'failed_attempt',p);
  insert into pg_temp.holds values(t,d,'transaction',h,-16000,'refund pending','fixture');
  begin
    update pg_temp.invoices set invoice_id='#same' where account_id=b;
    perform pg_temp.replay(t,d,2,9250,1);
    assert false;
  exception when raise_exception then assert sqlerrm='Invalid source key or date'; end;
  begin
    update pg_temp.holds set as_of=d-1;
    perform pg_temp.replay(t,d,2,9250,1);
    assert false;
  exception when raise_exception then assert sqlerrm='Mixed snapshot scope'; end;
  begin
    update pg_temp.snapshots set transaction_count=1 where account_id=b;
    perform pg_temp.replay(t,d,2,9250,1);
    assert false;
  exception when raise_exception then assert sqlerrm='Snapshot failed account reconciliation'; end;
  assert not exists(select from public.opus_billing_snapshots where tenant_id=t);
  assert not exists(select from public.opus_billing_holds where tenant_id=t);
  assert pg_temp.replay(t,d,2,9250,1)='loaded';
  select ctid into strict first_version from public.opus_billing_snapshots where tenant_id=t and account_id=a;
  assert pg_temp.replay(t,d,2,9250,1)='unchanged';
  begin
    update pg_temp.transactions set surcharge_cents=null;
    perform pg_temp.replay(t,d,2,9250,1);
    assert false;
  exception when raise_exception then assert sqlerrm='Conflicting snapshot replay'; end;
  begin
    update pg_temp.payers set mapping_evidence='changed';
    perform pg_temp.replay(t,d,2,9250,1);
    assert false;
  exception when raise_exception then assert sqlerrm='Conflicting snapshot replay'; end;
  begin
    delete from pg_temp.holds;
    perform pg_temp.replay(t,d,2,9250,0);
    assert false;
  exception when raise_exception then assert sqlerrm='Conflicting snapshot replay'; end;
  assert exists(select from public.opus_billing_snapshots where tenant_id=t and account_id=a and ctid=first_version);
  assert public.read_opus_billing(t,b,d) @> '{"expectedBalance":4000,"students":[]}'::jsonb;
  if to_regclass('public.contact_cash_receipts') is not null then assert not exists(select from public.contact_cash_receipts where tenant_id=t); end if;
  if to_regclass('public.contact_charges') is not null then assert not exists(select from public.contact_charges where tenant_id=t); end if;
  assert not exists(select from public.enrollments where tenant_id=t);
end $$;

-- Volume and status coverage only. Synthetic ownership and amounts cannot
-- establish source mappings. Use a second tenant with the same snapshot date.
truncate pg_temp.snapshots,pg_temp.payers,pg_temp.invoices,pg_temp.transactions,pg_temp.holds;
do $$
declare
  t uuid := gen_random_uuid(); a uuid := gen_random_uuid(); p text := gen_random_uuid();
  d date := '2026-12-19'; result jsonb;
begin
  insert into public.tenants(id,name) values(t,'Synthetic volume');
  insert into public.accounts(id,tenant_id,name) values(a,t,'Volume');
  insert into pg_temp.snapshots values(t,a,'synthetic',d,3516,1477,3900,true);
  insert into pg_temp.payers values(t,a,d,p,'synthetic mapping');
  insert into pg_temp.invoices
    select t,a,d,gen_random_uuid(),'#repeat',p,null,
      case when n<=2889 then 'Closed' when n<=3477 then 'Voided' else 'Open' end,
      d,case when n<=235 then null when n<=2889 then 0 else 100 end,0,case when n>3477 then 100 else 0 end
    from generate_series(1,3516) n;
  insert into pg_temp.transactions
    select t,a,d,gen_random_uuid(),invoice_id,p,d,null,'Credit Card','Failed',100,null,null,'failed_attempt',p
    from pg_temp.invoices where status='Closed' and total_cents is not null order by invoice_id limit 1477;
  insert into pg_temp.holds values(t,d,'transaction',gen_random_uuid(),-100,'unverified','synthetic');
  assert pg_temp.replay(t,d,1,3900,1)='loaded';
  assert pg_temp.replay(t,d,1,3900,1)='unchanged';
  result := public.read_opus_billing(t,a,d);
  assert jsonb_array_length(result->'invoices')=3516 and jsonb_array_length(result->'transactions')=1477;
  assert (select count(*) from jsonb_array_elements(result->'invoices') x where x->'totalCents'='null'::jsonb)=235;
  assert not exists(select from jsonb_array_elements(result->'transactions') x where x->'receiptEligible' is distinct from 'false'::jsonb);
end $$;

-- Fictional, independently approved self-payer. Never infer eligibility from email.
truncate pg_temp.snapshots,pg_temp.payers,pg_temp.invoices,pg_temp.transactions,pg_temp.holds;
do $$
declare
  t uuid := gen_random_uuid(); crm uuid := gen_random_uuid(); lead uuid := gen_random_uuid();
  holder uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); payer text := gen_random_uuid();
  d date := '2026-12-19'; reminder public.follow_ups; result jsonb;
  contact_before jsonb; inquiry_before jsonb; events_before jsonb;
begin
  insert into public.tenants(id,name) values(t,'Account-only replay');
  insert into public.crm_contacts(id,tenant_id,full_name) values(crm,t,'Example Prospect');
  insert into public.lead_intakes(id,tenant_id,contact_id,intake_type,source_form,payload)
    values(lead,t,crm,'lesson_inquiry','trial','{"follow_up_at":"2026-12-23T18:00:00Z","follow_up_note":"Keep reminder"}');
  insert into public.lead_events(id,tenant_id,lead_intake_id,contact_id,event_type)
    select gen_random_uuid(),t,lead,crm,'note' from generate_series(1,
      26-(select count(*)::int from public.lead_events where tenant_id=t));
  select jsonb_agg(to_jsonb(e) order by id) into events_before from public.lead_events e where tenant_id=t;
  assert jsonb_array_length(events_before)=26;
  select to_jsonb(c) into strict contact_before from public.crm_contacts c where id=crm;
  select to_jsonb(l)-'updated_at'-'person_id' into strict inquiry_before from public.lead_intakes l where id=lead;
  select * into strict reminder from public.follow_ups where tenant_id=t and lead_intake_id=lead;
  assert reminder.status='open' and reminder.person_id is null;
  insert into public.people(id,tenant_id,first_name,last_name) values(holder,t,'Example','Prospect');
  insert into public.accounts(id,tenant_id,name) values(acct,t,'Example Prospect');
  insert into public.account_holders(tenant_id,account_id,person_id,relationship,is_primary)
    values(t,acct,holder,'self',true);
  update public.lead_intakes set person_id=holder where tenant_id=t and id=lead and contact_id=crm and person_id is null;
  assert found;
  update public.lead_intakes set person_id=gen_random_uuid() where tenant_id=t and id=lead and person_id is null;
  assert not found;
  insert into pg_temp.snapshots values(t,acct,'fixture',d,1,0,4000,true);
  insert into pg_temp.payers values(t,acct,d,payer,'fixture only');
  insert into pg_temp.invoices values(t,acct,d,gen_random_uuid(),'#trial',payer,null,'Open',d,4000,0,4000);
  assert pg_temp.replay(t,d,1,4000,0)='loaded';
  assert pg_temp.replay(t,d,1,4000,0)='unchanged';
  result := public.read_opus_billing(t,acct,d);
  assert result @> '{"expectedBalance":4000,"invoiceCount":1,"transactionCount":0,"invoices":[{"student":null,"remainingCents":4000}]}';
  assert result->'students'='[]'::jsonb and result->'transactions'='[]'::jsonb;
  assert (select jsonb_agg(to_jsonb(e) order by id) from public.lead_events e where tenant_id=t)=events_before;
  assert exists(select from public.crm_contacts c where id=crm and to_jsonb(c)=contact_before);
  assert exists(select from public.lead_intakes l where id=lead and person_id=holder
    and to_jsonb(l)-'updated_at'-'person_id'=inquiry_before);
  assert (select count(*) from public.follow_ups where tenant_id=t)=1;
  assert exists(select from public.follow_ups f where f.id=reminder.id and f.person_id=holder
    and f.version=reminder.version+1 and to_jsonb(f)-'updated_at'-'version'-'person_id'
      =to_jsonb(reminder)-'updated_at'-'version'-'person_id');
  assert not exists(select from public.students where tenant_id=t);
  assert not exists(select from public.enrollments where tenant_id=t);
  if to_regclass('public.contact_charges') is not null then assert not exists(select from public.contact_charges where tenant_id=t); end if;
  if to_regclass('public.contact_cash_receipts') is not null then assert not exists(select from public.contact_cash_receipts where tenant_id=t); end if;
end $$;
rollback;