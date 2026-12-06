/* eslint-disable @typescript-eslint/no-require-imports -- Network-isolated storage rehearsal. */
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-recurrence-storage-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
let created = false
try {
  // Never start Docker Desktop, pull an image, expose ports or contact a live DB.
  run(['info', '--format', '{{.ServerVersion}}'])
  run(['image', 'inspect', 'postgres:17'])
  run(['run', '--pull', 'never', '--detach', '--rm', '--name', name, '--network', 'none', '--memory', '512m', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17']); created = true
  let ready = false
  for (let i = 0; i < 80; i++) {
    try { run(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); ready = true; break } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) }
  }
  assert.ok(ready, 'Disposable PostgreSQL readiness')
  // Minimal FK fixtures only; this does NOT test the full scheduling migration chain.
  sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE tenant_memberships(id uuid PRIMARY KEY,tenant_id uuid);
    CREATE TABLE operational_calendar_series(id uuid PRIMARY KEY,tenant_id uuid,starts_on date,through_date date,UNIQUE(tenant_id,id));
    INSERT INTO tenant_memberships VALUES('${id(2)}','${id(1)}'),('${id(3)}','${id(99)}');
    INSERT INTO operational_calendar_series VALUES('${id(4)}','${id(1)}','2026-12-01','2026-12-31');`)
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611270017_ongoing_calendar_intent.sql'), 'utf8'))
  const state = () => sql(`SELECT jsonb_build_object('series',(SELECT jsonb_agg(s) FROM operational_calendar_series s),
    'recurrences',(SELECT jsonb_agg(r ORDER BY series_id) FROM operational_calendar_recurrences r),
    'history',(SELECT jsonb_agg(h ORDER BY revision) FROM operational_calendar_recurrence_history h));`)
  const insert = `INSERT INTO operational_calendar_recurrences(tenant_id,series_id,materialized_through,created_by_membership_id,updated_by_membership_id)
    VALUES('${id(1)}','${id(4)}','2026-12-31','${id(2)}','${id(2)}');`
  const initial = state()
  assert.equal(sql('SELECT count(*) FROM operational_calendar_recurrences;'), '0', 'Migration never converts existing schedules')
  sql(`BEGIN; ${insert} ROLLBACK;`); assert.equal(state(), initial, 'Initial intent and history roll back together')
  for (const statement of [insert.replaceAll(id(2), id(3)), insert.replaceAll(id(1), id(99)), insert.replace('2026-12-31', '2027-01-31')]) {
    assert.throws(() => sql(statement)); assert.equal(state(), initial)
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.throws(() => sql(`SET ROLE ${role}; ${insert}`))
    for (const table of ['operational_calendar_recurrences', 'operational_calendar_recurrence_history']) assert.throws(() => sql(`SET ROLE ${role}; SELECT * FROM ${table};`))
    for (const fn of ['validate_calendar_recurrence_state()', 'audit_calendar_recurrence_state()', 'check_calendar_recurrence_coverage()']) assert.equal(sql(`SELECT has_function_privilege('${role}','${fn}','EXECUTE');`), 'f')
  }
  sql(insert)
  assert.equal(sql('SELECT ends_on IS NULL FROM operational_calendar_recurrences;'), 't', 'Ongoing is not the materialization end date')
  const saved = state()
  for (const patch of ["ends_on='2026-11-30',revision=1", "materialized_through='2027-01-31',revision=1", 'revision=0', `created_by_membership_id='${id(3)}',revision=1`, "generation_status='blocked',revision=1", "blocked_reason='conflict',revision=1", "generation_status='blocked',blocked_reason='raw SQL error',revision=1"]) {
    assert.throws(() => sql(`UPDATE operational_calendar_recurrences SET ${patch};`)); assert.equal(state(), saved)
  }
  assert.throws(() => sql(`BEGIN; UPDATE operational_calendar_series SET through_date='2027-01-31'; COMMIT;`))
  assert.equal(state(), saved, 'Coverage cannot diverge at commit')
  sql(`BEGIN; UPDATE operational_calendar_series SET through_date='2027-01-31';
    UPDATE operational_calendar_recurrences SET materialized_through='2027-01-31',revision=1; COMMIT;`)
  assert.equal(sql('SELECT ends_on IS NULL FROM operational_calendar_recurrences;'), 't')
  assert.equal(sql('SELECT count(*) FROM operational_calendar_recurrence_history;'), '2')
  const extended = state()
  assert.throws(() => sql(`BEGIN; UPDATE operational_calendar_series SET through_date='2026-12-31';
    UPDATE operational_calendar_recurrences SET materialized_through='2026-12-31',revision=2; COMMIT;`))
  assert.equal(state(), extended)
  sql(`UPDATE operational_calendar_recurrences SET generation_status='blocked',blocked_reason='conflict',revision=2;`)
  assert.equal(sql('SELECT ends_on IS NULL FROM operational_calendar_recurrences;'), 't', 'Blocked generation never cancels enrollment')
  sql(`UPDATE operational_calendar_recurrences SET generation_status='ready',blocked_reason=NULL,revision=3;`)
  sql(`CREATE FUNCTION reject_recurrence_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic audit failure'; END $$;
    CREATE TRIGGER reject_history BEFORE INSERT ON operational_calendar_recurrence_history FOR EACH ROW EXECUTE FUNCTION reject_recurrence_history();`)
  const beforeFailure = state()
  assert.throws(() => sql(`UPDATE operational_calendar_recurrences SET ends_on='2027-01-15',revision=4;`))
  assert.equal(state(), beforeFailure, 'Audit failure rolls back intent')
  console.log('PASS isolated recurrence storage: no auto-conversion, ongoing intent, explicit ends, FK/tenant/ACL denial, revision/history, atomic coverage, blocked/recovery states and audit rollback. Full scheduling chain and generation NOT tested.')
} catch (error) {
  console.error(error.stderr?.toString() || error.message)
  process.exitCode = 1
} finally {
  if (created) run(['stop', name])
}