/* eslint-disable @typescript-eslint/no-require-imports -- Docker-only synthetic predecessor/recovery rehearsal. */
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const [container, template] = process.argv.slice(2)
assert.match(container || '', /^pulse-rehearse-[0-9]+$/, 'Specify the existing isolated rehearsal container')
assert.match(template || '', /^event_[a-z0-9_]+$/, 'Specify a synthetic event rehearsal template database')
const database = `event_edit_guard_${process.pid}`
const sql = (text, db = database) => execFileSync('docker', ['exec', '-i', container, 'psql', '-X', '-At', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8', timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const read = file => readFileSync(resolve(__dirname, '../..', file), 'utf8')
const sessions = read('supabase/migrations/202612090009_operational_event_sessions.sql')
const actions = read('supabase/migrations/202612090010_operational_event_participant_actions.sql')
const migration = read('supabase/migrations/202612090011_operational_event_editing.sql')
const booking = sessions.slice(sessions.indexOf('CREATE FUNCTION public.book_operational_event_draft'), sessions.indexOf('REVOKE ALL ON FUNCTION public.book_operational_event_draft')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
const deferred = actions.slice(actions.indexOf('DO $$'), actions.indexOf('-- Extend the existing roster transaction'))
const body = migration.replace(/^BEGIN;/, '').replace(/COMMIT;\s*$/, '')
const signature = 'public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)'
const fingerprint = () => sql(`SELECT md5(string_agg(pg_get_functiondef(oid)||coalesce(proacl::text,''),'' ORDER BY proname)) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('book_operational_event_draft','update_operational_event_configuration','check_operational_event_configuration');`)
const mutate = (from, to) => `DO $drift$ DECLARE d text:=pg_get_functiondef('${signature}'::regprocedure); BEGIN IF strpos(d,$fragment$${from}$fragment$)=0 THEN RAISE EXCEPTION 'Fixture fragment absent'; END IF; EXECUTE replace(d,$fragment$${from}$fragment$,$fragment$${to}$fragment$); END $drift$;`
sql(`CREATE DATABASE ${database} TEMPLATE ${template};`, 'postgres')
console.log(`Synthetic Docker database retained for inspection: ${container}/${database}`)
const reject = (setup, label) => {
  const before = fingerprint()
  assert.throws(() => sql(`BEGIN; ${booking} ${setup} ${body} COMMIT;`), error => /Unexpected event booking predecessor/.test(String(error.stderr)), label)
  assert.equal(fingerprint(), before, 'Rejected migration changed installed functions or grants')
  console.log(`PASS fail-closed/atomic: ${label}`)
}
reject('', '009 without mandatory deferred-room predecessor 010')
for (const [from, to] of [
  ['IF previous.booked_event_id IS NOT NULL THEN', 'IF /* drift */ previous.booked_event_id IS NOT NULL THEN'],
  ['IF p_revision IS NULL', 'IF /* drift */ p_revision IS NULL'],
  ['saved:=public.manage_operational_event_draft', 'saved:= public.manage_operational_event_draft'],
  ['INSERT INTO public.operational_events(id,tenant_id', 'INSERT INTO public.operational_events( id,tenant_id'],
  ["CASE WHEN saved_type->>'requiresStaff'='Yes' THEN", "CASE /* drift */ WHEN saved_type->>'requiresStaff'='Yes' THEN"],
  ['FOR activity IN SELECT a FROM jsonb_array_elements', 'FOR activity IN /* drift */ SELECT a FROM jsonb_array_elements'],
  ['Event booked from complete editor', 'Changed booking audit label'],
  ["WHERE value<>'' LOOP", "WHERE value <>'' LOOP"],
  ['SET room_id=coalesce((SELECT min(room_id)', 'SET room_id=coalesce(( SELECT min(room_id)'],
]) reject(`${deferred} ${mutate(from, to)}`, `changed fragment: ${from}`)
reject(`${deferred} ${mutate('  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,', '--   INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,\n  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,')}`, 'repeated replacement fragment')

sql(`${booking} ${deferred}`)
const originalBooking = sql(`SELECT pg_get_functiondef('${signature}'::regprocedure);`)
sql(migration)
assert.equal(sql(`SELECT pg_get_functiondef('${signature}'::regprocedure);`), originalBooking, 'Migration modified the booking authority')
const installed = fingerprint()
sql(migration)
assert.equal(fingerprint(), installed, 'Repeated migration changed definitions or grants')
assert.equal(sql(`SELECT bool_and(prosecdef AND proconfig=ARRAY['search_path=pg_catalog, public']) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('update_operational_event_configuration','check_operational_event_configuration');`), 't')
for (const role of ['anon', 'authenticated']) assert.equal(sql(`SELECT bool_or(has_function_privilege('${role}',oid,'EXECUTE')) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('update_operational_event_configuration','check_operational_event_configuration');`), 'f')
assert.equal(sql(`SELECT bool_and(has_function_privilege('service_role',oid,'EXECUTE')) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('update_operational_event_configuration','check_operational_event_configuration');`), 't')
console.log('PASS canonical 009+010 install/reinstall, booking unchanged, security-definer search path and role grants')
sql(read('scripts/security/operational-event-sessions.integration.sql'))
console.log('PASS actual service-role booking/edit/roster/staffing/rollback integration')
console.log('PASS service-role save; complete application-row equality after booking/edit preflight and rejected staffing/capacity/revision/permission edits; intervening room booking rejected on save')
// Schema-only recovery while the app is held: retain all records and authorities
// installed before 011. No CASCADE, table removal, or data restore.
sql('BEGIN; DROP FUNCTION public.check_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint,boolean); DROP FUNCTION public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint); COMMIT;')
assert.equal(sql(`SELECT pg_get_functiondef('${signature}'::regprocedure);`), originalBooking)
assert.equal(sql("SELECT to_regprocedure('public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint)') IS NULL;"), 't')
sql(migration)
assert.equal(fingerprint(), installed)
sql(read('scripts/security/operational-event-sessions.integration.sql'))
console.log('PASS held-app function-only recovery and reinstall; integration rerun succeeds')