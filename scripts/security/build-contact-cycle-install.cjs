/* eslint-disable @typescript-eslint/no-require-imports -- Offline SQL assembly only. */
const fs = require('node:fs')
const path = require('node:path')
const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8').trim()
const preflight = read('contact-cycle-install-preflight.sql').replace(/;$/, '')
const migrations = [
  '202612030700_makeup_credits.sql',
  '202612240006_contact_billing_assignments.sql',
  '202612240007_contact_cycle_drafts.sql',
]
const parts = migrations.map(name => {
  const sql = read('../../supabase/migrations/' + name)
  if ((sql.match(/^begin;$/gim) || []).length !== 1 || !/\ncommit;$/i.test(sql) ||
      (sql.match(/^commit;$/gim) || []).length !== 1) throw Error('Check transaction boundaries in ' + name)
  return '-- ' + name + '\n' + sql.replace(/^begin;$/im, '').replace(/\ncommit;$/i, '')
})
console.log(`-- Prepared for separate review. No automatic billing or subscription approvals.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
do $gate$
declare report record;
begin
  select * into strict report from (
${preflight}
  ) checks;
  if report.needs_review<>0 then raise exception 'Cycle prerequisites failed: %',report.details; end if;
end $gate$;

${parts.join('\n\n')}

do $verify$
declare role_name text;
begin
  if exists(select from public.contact_billing_terms t left join public.contact_billing_links l
     using(tenant_id,account_id,student_id,enrollment_id)
     where l.native_id is distinct from t.enrollment_id or l.approval is not null)
     or exists(select from public.contact_cycle_drafts)
     or exists(select from public.makeup_credits) then raise exception 'Unexpected migration data'; end if;
  if exists(select from pg_class where oid in ('public.contact_billing_links'::regclass,
    'public.contact_cycle_drafts'::regclass,'public.makeup_credits'::regclass) and not relrowsecurity)
    then raise exception 'Missing row security'; end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(role_name,'public.contact_billing_links','SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege(role_name,'public.contact_cycle_drafts','SELECT,INSERT,UPDATE,DELETE')
       or (role_name<>'service_role' and has_table_privilege(role_name,'public.makeup_credits','SELECT,INSERT,UPDATE,DELETE'))
       or exists(select from pg_proc where pronamespace='public'::regnamespace and proname in
         ('record_contact_billing_cycle','calculate_contact_cycle_draft','preview_contact_cycle_draft','save_contact_cycle_draft')
         and has_function_privilege(role_name,oid,'EXECUTE'))
      then raise exception 'Unexpected privileges for %',role_name; end if;
  end loop;
end $verify$;
commit;`)
