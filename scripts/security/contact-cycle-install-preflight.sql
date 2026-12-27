-- Read-only. Requires the original billing installation. Run before the cycle bundle.
with fields(rel,kind,cols) as (values
 ('tenants','uuid','id'),('students','uuid','id account_id tenant_id person_id'),
 ('people','uuid','id tenant_id'),('people','jsonb','custom_fields'),
 ('instructors','uuid','person_id tenant_id'),
 ('enrollments','uuid','tenant_id student_id id'),('enrollments','jsonb','custom_fields'),
 ('enrollments','text','service_type status instrument'),
 ('academy_workspaces','uuid','tenant_id'),('academy_workspaces','bigint','revision'),('academy_workspaces','jsonb','state'),
 ('operational_calendar_series','uuid','id enrollment_id tenant_id student_id'),
 ('operational_calendar_series','text','timezone'),('operational_calendar_series','date','starts_on through_date'),
 ('operational_calendar_series','timestamp without time zone','cancel_from'),
 ('operational_calendar_series_students','uuid','series_id tenant_id student_id enrollment_id'),
 ('operational_calendar_series_students','date','joined_on left_on'),
 ('operational_calendar_occurrences','uuid','tenant_id series_id id'),
 ('operational_calendar_occurrences','integer','duration_minutes'),
 ('operational_calendar_occurrences','date','original_date'),
 ('operational_calendar_occurrences','timestamp without time zone','wall_start'),
 ('operational_calendar_occurrences','text','status'),
 ('contact_charges','uuid','tenant_id account_id id issued_by student_id created_by'),
 ('contact_charges','timestamp with time zone','issued_at'),
 ('contact_charges','integer','cents credit'),('contact_charges','date','due'),
 ('contact_billing_terms','uuid','tenant_id account_id student_id enrollment_id'),
 ('contact_billing_periods','date','service_start service_end issue_date')
), checks(label,ok) as (
 select rel||'.'||col||' expected '||kind,exists(
   select from pg_attribute where attrelid=to_regclass('public.'||rel)
   and attname=col and not attisdropped and atttypid=kind::regtype)
 from fields cross join lateral unnest(string_to_array(cols,' ')) col
 union all select 'Required function '||sig,to_regprocedure('public.'||sig) is not null
 from unnest(array['operational_onboarding_owner(uuid,uuid,text)','protect_contact_billing_history()',
 'create_contact_tuition(uuid,uuid,uuid,uuid,uuid,uuid[],date,boolean)',
 'contact_invoice_workspace(uuid,uuid,uuid,jsonb)','issue_contact_tuition()']) sig
 union all select 'Required table with RLS '||rel,exists(select from pg_class where oid=to_regclass('public.'||rel) and relrowsecurity)
 from unnest(array['contact_tuition_coverage','contact_tuition_lines','contact_tuition_totals','contact_charges',
 'contact_billing_terms','contact_billing_periods']) rel
 union all select 'Existing object '||rel,to_regclass('public.'||rel) is null
 from unnest(array['contact_billing_enrollment_scope','contact_billing_links','contact_cycle_drafts','makeup_credits']) rel
 union all select 'Existing function '||fn,not exists(select from pg_proc where pronamespace='public'::regnamespace and proname=fn)
 from unnest(array['school_makeup_policy','link_native_billing_terms','record_contact_billing_cycle',
 'contact_subscription_covers_period','contact_cycle_discounts','contact_period_gross','calculate_contact_cycle_draft',
 'preview_contact_cycle_draft','save_contact_cycle_draft','recheck_contact_cycle_issue']) fn
 union all select 'One validated native identity foreign key',count(*)=1 from pg_constraint
 where conrelid=to_regclass('public.contact_billing_terms') and contype='f' and convalidated
 and confrelid=to_regclass('public.native_enrollment_identities')
 union all select 'Tuition coverage trigger',exists(select from pg_trigger where tgrelid=to_regclass('public.contact_charges')
 and tgname='issue_contact_tuition' and tgenabled in ('O','A') and tgfoid=to_regprocedure('public.issue_contact_tuition()'))
)
select count(*) checks, count(*) filter(where not ok) needs_review,
 string_agg(label,', ' order by label) filter(where not ok) details from checks;
