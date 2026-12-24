-- Billing ef290458, before migrations 202612240001 through 004.
-- One SELECT. Inspects PostgreSQL metadata only. No customer rows or secrets.
-- Run in the Odeon SQL Editor. Return the results grid only.
-- A clear result checks prerequisites, not migration execution or balances.
with required_columns(rel,fields,kind) as (values
 ('students','id tenant_id account_id','uuid'),
 ('native_enrollment_identities','tenant_id account_id student_id enrollment_id','uuid'),
 ('enrollments','id tenant_id student_id','uuid'),
 ('enrollments','status service_type plan_name','text'),
 ('enrollments','custom_fields','jsonb'),
 ('contact_charges','tenant_id account_id id student_id created_by','uuid'),
 ('contact_charges','cents credit','integer'),
 ('contact_charges','issued_at','timestamp with time zone'),
 ('contact_charges','due','date'),
 ('contact_charges','invoice_detail','jsonb')
), required_keys(rel,cols) as (values
 ('students',array['account_id','id','tenant_id']),
 ('contact_charges',array['account_id','id','tenant_id']),
 ('native_enrollment_identities',array['enrollment_id'])
), checks(label,ok) as (
 select 'PostgreSQL 14 or newer', current_setting('server_version_num')::int>=140000
 union all select 'btree_gist available',exists(select from pg_available_extensions where name='btree_gist')
 union all select 'Role '||r,to_regrole(r) is not null from unnest(array['anon','authenticated','service_role']) r
 union all select rel||'.'||f||' expected '||kind,exists(
   select from pg_attribute where attrelid=to_regclass('public.'||rel)
     and attname=f and not attisdropped and atttypid=to_regtype(kind))
 from required_columns cross join lateral unnest(string_to_array(fields,' ')) f
 union all select rel||' unique key ('||array_to_string(cols,', ')||')',exists(
   select from pg_index i where indrelid=to_regclass('public.'||rel)
     and indisvalid and indisunique and indimmediate and indpred is null and indexprs is null
     and array(select a.attname::text from unnest(i.indkey) with ordinality k(num,pos)
       join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.num
       where k.pos<=i.indnkeyatts order by a.attname::text collate "C")=cols)
 from required_keys
 union all select 'Existing function '||fn,exists(select from pg_proc
   where oid=to_regprocedure('public.'||fn||'(uuid,uuid,uuid,jsonb)') and prorettype='jsonb'::regtype)
 from unnest(array['contact_invoice_workspace','contact_billing']) fn
 union all select 'Unused relation name '||n,to_regclass('public.'||n) is null
 from unnest(array['billing_native_scope','contact_billing_terms','contact_billing_periods',
 'contact_tuition_coverage','contact_tuition_invoice','contact_tuition_totals','contact_tuition_lines']) n
 union all select 'Unused function name '||n,not exists(select from pg_proc
   where pronamespace='public'::regnamespace and proname=n)
 from unnest(array['guard_billing_period','guard_tuition_coverage','claim_contact_tuition',
 'protect_contact_billing_history','review_contact_period','issue_contact_tuition',
 'create_contact_tuition','review_contact_migration','preview_contact_reconciliation']) n
 union all select 'Invoice trigger name available',not exists(select from pg_trigger
   where tgrelid=to_regclass('public.contact_charges') and tgname='issue_contact_tuition')
)
select count(*) as checks, count(*) filter(where ok is not true) as needs_review,
 coalesce(string_agg(label,E'\n' order by label) filter(where ok is not true),'All prerequisites checked here passed') as details
from checks;
