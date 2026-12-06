/* eslint-disable @typescript-eslint/no-require-imports -- Network-isolated synthetic repair rehearsal. */
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { staffSourceRepairSql } = require('./staff-source-repair.cjs')
const name = `pulse-staff-source-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
let created = false
try {
  run(['run', '--detach', '--rm', '--pull=never', '--name', name, '--network', 'none', '--memory', '512m', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17']); created = true
  let ready = false
  for (let i = 0; i < 80; i++) { try { run(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); ready = true; break } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) } }
  assert.ok(ready)
  sql(`CREATE TABLE public.people(id uuid PRIMARY KEY,tenant_id uuid,custom_fields jsonb);
    CREATE TABLE public.instructors(id uuid PRIMARY KEY,tenant_id uuid,person_id uuid);
    CREATE TABLE public.enrollments(id uuid PRIMARY KEY,tenant_id uuid,instructor_person_id uuid,status text,custom_fields jsonb);
    INSERT INTO people VALUES('${id(2)}','${id(1)}','{"unrelated":"keep"}'),('${id(4)}','${id(1)}','{}'),('${id(6)}','${id(9)}','{"external_id":"${id(3)}"}');
    INSERT INTO instructors VALUES('${id(7)}','${id(1)}','${id(2)}');
    INSERT INTO enrollments VALUES('${id(8)}','${id(1)}','${id(2)}','active','{"subscription_id":"sub","source_staff_id":"${id(3)}"}');`)
  const snapshot = () => sql("SELECT jsonb_build_object('people',(SELECT jsonb_agg(p ORDER BY id) FROM people p),'instructors',(SELECT jsonb_agg(p ORDER BY id) FROM instructors p),'enrollments',(SELECT jsonb_agg(p ORDER BY id) FROM enrollments p));")
  const repair = () => staffSourceRepairSql({ tenantId: id(1), mappings: [{ personId: id(2), sourceStaffId: id(3), expectedSubscriptions: 1, personMd5: sql(`SELECT md5(to_jsonb(p)::text) FROM people p WHERE id='${id(2)}';`) }] })
  const before = snapshot(), prepared = repair()
  sql(prepared)
  assert.equal(snapshot(), before, 'Default rehearsal never persists changes')
  // Test-only inspection inside the transaction, followed by its original rollback.
  const inspected = sql(prepared.replace('ROLLBACK;', `SELECT custom_fields->>'external_id',custom_fields->>'unrelated' FROM people WHERE id='${id(2)}'; ROLLBACK;`))
  assert.ok(inspected.includes(`${id(3)}|keep`))
  assert.equal(snapshot(), before)
  sql(`UPDATE people SET custom_fields='{"changed":true}' WHERE id='${id(2)}';`)
  assert.throws(() => sql(prepared), error => String(error.stderr).includes('Reviewed staff identity changed'))
  sql(`UPDATE people SET custom_fields='{"unrelated":"keep"}' WHERE id='${id(2)}';`)
  for (const [change, undo, message] of [
    [`UPDATE people SET custom_fields=custom_fields||'{"external_id":"already-linked"}' WHERE id='${id(2)}';`, `UPDATE people SET custom_fields=custom_fields-'external_id' WHERE id='${id(2)}';`, 'Reviewed staff identity changed'],
    [`UPDATE people SET custom_fields=custom_fields||'{"staff_status":"inactive"}' WHERE id='${id(2)}';`, `UPDATE people SET custom_fields=custom_fields-'staff_status' WHERE id='${id(2)}';`, 'Reviewed staff identity changed'],
    [`UPDATE people SET custom_fields='{"external_id":"${id(3)}"}' WHERE id='${id(4)}';`, `UPDATE people SET custom_fields='{}' WHERE id='${id(4)}';`, 'Source identity already owned'],
    [`DELETE FROM instructors;`, `INSERT INTO instructors VALUES('${id(7)}','${id(1)}','${id(2)}');`, 'Unique native instructor required'],
    [`UPDATE enrollments SET custom_fields=custom_fields||'{"source_staff_id":"different"}';`, `UPDATE enrollments SET custom_fields=custom_fields||'{"source_staff_id":"${id(3)}"}';`, 'Reviewed subscription assignments changed'],
    [`INSERT INTO enrollments VALUES('${id(10)}','${id(1)}','${id(4)}','pending','{"subscription_id":"other","source_staff_id":"${id(3)}"}');`, `DELETE FROM enrollments WHERE id='${id(10)}';`, 'Reviewed subscription assignments changed'],
  ]) {
    sql(change); const changed = snapshot()
    assert.throws(() => sql(repair()), error => String(error.stderr).includes(message))
    assert.equal(snapshot(), changed, 'Denied repair cannot partially update people')
    sql(undo)
  }
  const batch = staffSourceRepairSql({ tenantId: id(1), mappings: [
    { personId: id(2), sourceStaffId: id(3), expectedSubscriptions: 1, personMd5: sql(`SELECT md5(to_jsonb(p)::text) FROM people p WHERE id='${id(2)}';`) },
    { personId: id(4), sourceStaffId: id(5), expectedSubscriptions: 1, personMd5: sql(`SELECT md5(to_jsonb(p)::text) FROM people p WHERE id='${id(4)}';`) },
  ] })
  assert.throws(() => sql(batch), error => String(error.stderr).includes('Unique native instructor required'))
  assert.equal(snapshot(), before, 'A later invalid mapping leaves the earlier valid mapping unchanged')
  sql(`CREATE FUNCTION public.deny_source_repair() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic update denied'; END; $$;
    CREATE TRIGGER deny_source_repair BEFORE UPDATE ON people FOR EACH ROW EXECUTE FUNCTION public.deny_source_repair();`)
  assert.throws(() => sql(prepared), error => String(error.stderr).includes('Synthetic update denied'))
  assert.equal(snapshot(), before, 'Database update failure rolls back the whole repair')
  sql('DROP TRIGGER deny_source_repair ON people; DROP FUNCTION public.deny_source_repair();')
  // Explicit commit exists only in this isolated test, never in generated output.
  sql(prepared.replace('ROLLBACK;', 'COMMIT;'))
  assert.equal(sql(`SELECT custom_fields->>'external_id' FROM people WHERE id='${id(2)}';`), id(3))
  assert.throws(() => sql(prepared), error => String(error.stderr).includes('Reviewed staff identity changed'))
  console.log('PASS isolated staff source repair: rollback by default, exact missing identity, unrelated-field preservation, foreign-tenant isolation, stale/conflicting identity and assignment refusal, failed-repair rollback, explicit test-only commit and replay refusal')
} finally { if (created) run(['rm', '--force', name]) }