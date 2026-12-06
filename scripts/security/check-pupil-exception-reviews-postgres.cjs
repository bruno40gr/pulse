/* eslint-disable @typescript-eslint/no-require-imports -- Network-isolated synthetic PostgreSQL rehearsal. */
const { execFileSync, spawn } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-pupil-review-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 120000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const concurrent = text => new Promise(resolve => {
  const child = spawn('docker', ['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'])
  let stderr = '', stdout = ''
  child.stdout.on('data', data => { stdout += data })
  child.stderr.on('data', data => { stderr += data })
  child.on('error', error => resolve({ code: 1, stderr: String(error) }))
  child.on('close', code => resolve({ code, stderr, stdout }))
  child.stdin.end(text)
})
;(async () => {
  let created = false
  try {
    run(['run', '--detach', '--rm', '--name', name, '--network', 'none', '--memory', '512m', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17']); created = true
    let ready = false
    for (let i = 0; i < 80; i++) { try { run(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); ready = true; break } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) } }
    assert.ok(ready)
    sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE tenants(id uuid PRIMARY KEY);
      CREATE TABLE roles(id uuid PRIMARY KEY,tenant_id uuid,key text);
      CREATE TABLE tenant_memberships(id uuid PRIMARY KEY,tenant_id uuid,role_id uuid,status text,legacy_access_enabled boolean);
      CREATE TABLE people(id uuid PRIMARY KEY,tenant_id uuid,custom_fields jsonb);
      CREATE TABLE students(id uuid PRIMARY KEY,tenant_id uuid,person_id uuid);
      CREATE TABLE instructors(id uuid PRIMARY KEY,tenant_id uuid,person_id uuid);
      CREATE TABLE enrollments(id uuid PRIMARY KEY,tenant_id uuid,student_id uuid,status text,custom_fields jsonb,service_type text,plan_name text,instructor_person_id uuid);
      INSERT INTO tenants VALUES('${id(1)}'),('${id(99)}');
      INSERT INTO roles VALUES('${id(3)}','${id(1)}','owner');
      INSERT INTO tenant_memberships VALUES('${id(2)}','${id(1)}','${id(3)}','active',true);
      INSERT INTO people VALUES('${id(4)}','${id(1)}','{"external_id":"staff"}'),('${id(5)}','${id(1)}','{"external_id":"client"}');
      INSERT INTO students VALUES('${id(6)}','${id(1)}','${id(5)}');
      INSERT INTO instructors VALUES('${id(7)}','${id(1)}','${id(4)}');
      INSERT INTO enrollments VALUES('${id(8)}','${id(1)}','${id(6)}','active','{"status":"active","subscription_id":"sub","source_client_id":"client","source_staff_id":"staff"}','private','Private piano','${id(4)}');`)
    for (const file of ['202611240002_operational_calendar_corrections.sql', '202611140001_academy_workspace.sql', '202611240003_operational_calendar_preview.sql', '202611240004_operational_calendar_gateway.sql', '202611260002_operational_calendar_settings_gate.sql', '202611260003_operational_onboarding_policy.sql', '202611260004_operational_calendar_provisioning.sql', '202611260008_staff_work_settings.sql', '202611260009_operational_admin_assignments.sql', '202611260010_existing_pupil_exception_reviews.sql']) sql(readFileSync(resolve(__dirname, '../../supabase/migrations', file), 'utf8'))
    sql(`INSERT INTO academy_workspaces(tenant_id,revision,state) VALUES('${id(1)}',7,'{"snapshot":{"data":{"demoSchool":false}},"setup":{"school":[{"values":{"timezone":"America/Los_Angeles"}}]}}');`)
    const slot = { student_id: id(6), teacher_person_id: id(4), source_subscription_id: 'sub', source_client_id: 'client', source_staff_id: 'staff', service_id: 'piano', location_id: 'location', room_id: 'room', timezone: 'America/Los_Angeles', weekday: 2, lesson_time: '15:00:00', duration_minutes: 30, effective_from: '2026-12-01', through_date: '2026-12-29', reason: 'Preserve reviewed pupil time' }
    const call = (revision = -1, action = 'approve', value = slot, school = 7, actor = id(2), tenant = id(1)) => `SELECT review_existing_pupil_exception('${tenant}','${actor}','supabase',${school},'${id(8)}',${revision},'${action}',${value === null ? 'NULL' : `${quote(JSON.stringify(value))}::jsonb`});`
    const state = () => sql(`SELECT jsonb_build_object('reviews',(SELECT jsonb_agg(t) FROM operational_pupil_exception_reviews t),'history',(SELECT jsonb_agg(t) FROM operational_pupil_exception_history t),'school',(SELECT jsonb_agg(t) FROM academy_workspaces t),'series',(SELECT jsonb_agg(t) FROM operational_calendar_series t));`)
    const initial = state()
    sql(`BEGIN; ${call()} ROLLBACK;`); assert.equal(state(), initial, 'Caller rollback retains no review or audit')
    for (const patch of [{ revoked: false }, { source_subscription_id: 'other' }, { student_id: id(99) }, { teacher_person_id: id(99) }, { duration_minutes: 0 }, { weekday: 7 }, { reason: ' ' }, { through_date: '2028-12-01' }, { lesson_time: '23:45:00' }, { effective_from: '2026-02-30' }, { timezone: 'UTC' }]) {
      assert.throws(() => sql(call(-1, 'approve', { ...slot, ...patch }))); assert.equal(state(), initial)
    }
    for (const text of [call(-1, 'approve', slot, 6), call(-1, 'approve', slot, 7, id(99)), call(-1, 'approve', slot, 7, id(2), id(99)), `SET ROLE authenticated; ${call()}`, `SET ROLE service_role; SELECT * FROM operational_pupil_exception_reviews;`]) assert.throws(() => sql(text))
    for (const change of [`UPDATE enrollments SET service_type='semi';`, `UPDATE enrollments SET custom_fields=custom_fields||'{"lesson_format":"semi"}';`, `UPDATE enrollments SET status='pending';`, `UPDATE people SET custom_fields='{"external_id":"changed"}' WHERE id='${id(4)}';`, `INSERT INTO enrollments SELECT '${id(9)}',tenant_id,student_id,status,custom_fields,service_type,plan_name,instructor_person_id FROM enrollments;`]) {
      assert.throws(() => sql(`BEGIN; ${change} ${call()} COMMIT;`)); assert.equal(state(), initial)
    }
    sql(`CREATE FUNCTION reject_review_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;
      CREATE TRIGGER reject_review BEFORE INSERT ON operational_pupil_exception_history FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
    assert.throws(() => sql(call()), error => String(error.stderr).includes('synthetic audit failure')); assert.equal(state(), initial)
    sql('DROP TRIGGER reject_review ON operational_pupil_exception_history;')
    const result = JSON.parse(sql(`SET ROLE service_role; ${call()}`))
    assert.equal(result.approval.revision, 0); assert.equal(result.approval.approved_by_membership_id, id(2))
    const { createHarness } = require('./synthetic-harness.cjs')
    assert.ok(createHarness().load('lib/operational-availability-exception.ts').existingPupilAvailabilityException(result.approval), 'Stored contract agrees with pure parser')
    const saved = state(); assert.throws(() => sql(call()), error => String(error.stderr).includes('Stale exception')); assert.equal(state(), saved)
    const races = await Promise.all([concurrent(`BEGIN; ${call(0)} SELECT pg_sleep(0.1); COMMIT;`), concurrent(call(0))])
    assert.equal(races.filter(r => r.code === 0).length, 1); assert.match(races.find(r => r.code !== 0).stderr, /Stale exception revision/)
    assert.equal(JSON.parse(sql(call(1, 'revoke', null))).approval.revoked, true)
    assert.equal(sql('SELECT count(*) FROM operational_pupil_exception_history;'), '3')
    assert.equal(sql('SELECT revision FROM academy_workspaces;'), '7')
    assert.equal(sql('SELECT count(*) FROM operational_calendar_series;'), '0')
    const revoked = state()
    for (const action of ['approve', 'revoke']) {
      assert.throws(() => sql(`BEGIN;
        INSERT INTO operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
        VALUES('${id(20)}','${id(1)}','${id(8)}','${id(6)}','sub','client','staff','{}',repeat('a',64),'America/Los_Angeles','2026-12-01','2026-12-29');
        ${call(2, action, action === 'revoke' ? null : slot)} COMMIT;`), error => String(error.stderr).includes('Provisioned exception requires reservation review'))
      assert.equal(state(), revoked, 'Bound-series changes must not bypass reservation review')
    }
    assert.equal(sql("SELECT has_function_privilege('authenticated','review_existing_pupil_exception(uuid,uuid,text,bigint,uuid,bigint,text,jsonb)','EXECUTE');"), 'f')
    console.log('PASS isolated PostgreSQL: exact-source private reviews, strict contract, owner/tenant/ACL denial, stale school/review denial, shared/pending/source-edit denial, audit failure rollback, explicit rollback, concurrent revision race, revoke history, unchanged school and no bookings')
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260011_existing_pupil_provision_binding.sql'), 'utf8'))
    const setup = { school: [{ id: 'school', values: { timezone: slot.timezone } }], locations: [{ id: 'location', values: { name: 'Fictional School' }, rooms: [{ id: 'room', name: 'One', capacity: '2', serviceIds: ['piano'] }] }], teachers: [{ id: id(4), values: { name: 'Fictional Teacher', serviceIds: '["piano"]', availability: JSON.stringify(Array.from({ length: 7 }, (_, day) => ({ day, from: 540, to: 1080 }))) } }], services: [{ id: 'piano', values: { name: 'Piano' } }], policies: [], adminResponsibilities: [], calendarPolicy: [{ id: 'policy', values: { policy: JSON.stringify({ version: 1, capacity_unit: 'everyone', commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-31', series: [], blocks: [] }) } }] }
    sql(`UPDATE academy_workspaces SET state=${quote(JSON.stringify({ setup, snapshot: { data: { demoSchool: false } } }))}::jsonb;
      INSERT INTO operational_resource_bindings VALUES('${id(1)}','location','room','Fictional School','One','${id(2)}',now());`)
    sql(call(2))
    const proposal = { enrollment_id: id(8), series_id: id(20), settings_revision: 7, reason: 'Reviewed exact source schedule', starts_on: slot.effective_from, through_date: slot.through_date, weekday: slot.weekday, lesson_time: slot.lesson_time, duration_minutes: 30, teacher_person_id: id(4), location_id: slot.location_id, room_id: slot.room_id, service_id: slot.service_id, required_people: 2 }
    const provision = (action, value = proposal, fingerprint = null) => `SELECT operational_calendar_provision_gateway('${id(1)}','${id(2)}','supabase','${id(5)}','${action}',${quote(JSON.stringify(value))}::jsonb,${fingerprint ? quote(fingerprint) : 'NULL'});`
    const allState = () => sql(`SELECT jsonb_build_object('base',${quote('state')},'reviews',(SELECT jsonb_agg(t) FROM operational_pupil_exception_reviews t),'history',(SELECT jsonb_agg(t) FROM operational_pupil_exception_history t),'bindings',(SELECT jsonb_agg(t) FROM operational_pupil_exception_bindings t),'school',(SELECT jsonb_agg(t) FROM academy_workspaces t),'series',(SELECT jsonb_agg(t) FROM operational_calendar_series t),'segments',(SELECT jsonb_agg(t) FROM operational_calendar_segments t),'occurrences',(SELECT jsonb_agg(t) FROM operational_calendar_occurrences t),'receipts',(SELECT jsonb_agg(t) FROM operational_calendar_provisions t));`)
    const unbound = allState()
    const preview = JSON.parse(sql(provision('preview')))
    assert.equal(preview.exception_review.review_revision, 3)
    assert.equal(allState(), unbound, 'Preview rolls back binding, school, series and receipt')
    for (const patch of [{ lesson_time: '15:30:00' }, { room_id: 'other' }, { required_people: 3 }, { through_date: '2027-01-05' }]) {
      assert.throws(() => sql(provision('preview', { ...proposal, ...patch }))); assert.equal(allState(), unbound)
    }
    for (const change of [`UPDATE people SET custom_fields='{"external_id":"changed"}' WHERE id='${id(4)}';`, `UPDATE enrollments SET custom_fields=custom_fields||'{"lesson_format":"semi"}';`, `UPDATE operational_pupil_exception_reviews SET approval=approval||'{"revoked":true}';`, `UPDATE operational_pupil_exception_reviews SET school_revision=6;`, `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,serviceIds}','"[]"');`, `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,availability}','"[]"');`, `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,timeOff}',${quote(JSON.stringify(JSON.stringify([{ start: '2026-12-01', end: '2026-12-01', allDay: true }])))}::jsonb);`]) {
      assert.throws(() => sql(`BEGIN; ${change} ${provision('preview')} COMMIT;`)); assert.equal(allState(), unbound)
    }
    sql(`CREATE TRIGGER reject_binding BEFORE INSERT ON operational_pupil_exception_bindings FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
    assert.throws(() => sql(provision('preview')), error => String(error.stderr).includes('synthetic audit failure')); assert.equal(allState(), unbound)
    sql('DROP TRIGGER reject_binding ON operational_pupil_exception_bindings;')
    sql(`CREATE TRIGGER reject_receipt BEFORE INSERT ON operational_calendar_provisions FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
    assert.throws(() => sql(provision('preview')), error => String(error.stderr).includes('synthetic audit failure')); assert.equal(allState(), unbound)
    sql('DROP TRIGGER reject_receipt ON operational_calendar_provisions;')
    sql(call(3))
    assert.throws(() => sql(provision('apply', proposal, preview.fingerprint)), error => String(error.stderr).includes('Provisioning preview changed'))
    const renewed = JSON.parse(sql(provision('preview')))
    const applyRaces = await Promise.all([concurrent(`SET ROLE service_role; ${provision('apply', proposal, renewed.fingerprint)}`), concurrent(`SET ROLE service_role; ${provision('apply', proposal, renewed.fingerprint)}`)])
    assert.equal(applyRaces.filter(r => r.code === 0).length, 1, 'Concurrent apply has exactly one winner')
    const applied = JSON.parse(applyRaces.find(r => r.code === 0).stdout)
    assert.equal(applied.exception_review.review_revision, 4)
    assert.deepEqual(applied.exception_review, renewed.exception_review)
    assert.equal(sql('SELECT count(*) FROM operational_pupil_exception_bindings;'), '1')
    assert.equal(sql('SELECT count(*) FROM operational_calendar_provisions;'), '1')
    assert.equal(sql('SELECT approval FROM operational_pupil_exception_bindings;'), sql('SELECT approval FROM operational_pupil_exception_reviews;'))
    const bound = allState()
    assert.throws(() => sql(provision('apply', proposal, renewed.fingerprint))); assert.equal(allState(), bound)
    assert.throws(() => sql('SET ROLE service_role; SELECT * FROM operational_pupil_exception_bindings;'))
    assert.equal(sql("SELECT has_function_privilege('service_role','provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb)','EXECUTE');"), 'f')
    console.log('PASS isolated binding: exact review/source/series, preview rollback, stale review fingerprint, revoked/stale school/resource/qualification/shared/time-off denial, binding/receipt failure rollback, service-only gateway apply, independent binding read, retry denial; outside-hours still fail closed')
    sql(`DELETE FROM operational_calendar_provisions; DELETE FROM operational_pupil_exception_bindings;
      DELETE FROM operational_calendar_occurrences; DELETE FROM operational_calendar_segments; DELETE FROM operational_calendar_series;
      UPDATE academy_workspaces SET revision=7,state=${quote(JSON.stringify({ setup: { ...setup, teachers: [{ ...setup.teachers[0], values: { ...setup.teachers[0].values, availability: '[]' } }] }, snapshot: { data: { demoSchool: false } } }))}::jsonb;`)
    // Production's installed writer has one-space statement indentation. The
    // migration must preserve its body and insert the binding before validation.
    const installedWriter = sql("SELECT pg_get_functiondef('public.provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb)'::regprocedure);")
    assert.ok(installedWriter.includes('  INSERT INTO public.operational_calendar_segments VALUES(series,start_date,'))
    const availabilityUpgrade = readFileSync(resolve(__dirname, '../../supabase/migrations/202611260012_existing_pupil_availability_gate.sql'), 'utf8')
    const insertionBoundary = 'INSERT INTO public.operational_calendar_segments VALUES(series,start_date,'
    for (const changedWriter of [
      installedWriter.replace(insertionBoundary, 'INSERT INTO public.operational_calendar_segments VALUES(series,end_date,'),
      installedWriter.replace(insertionBoundary, `-- ${insertionBoundary}\n  ${insertionBoundary}`),
    ]) {
      sql(changedWriter)
      assert.throws(() => sql(availabilityUpgrade), error => String(error.stderr).includes('Unexpected provisioning binding boundary'))
      assert.equal(sql("SELECT to_regprocedure('public.bind_provisioned_pupil_review(uuid,uuid,uuid,text)') IS NULL;"), 't', 'Unexpected predecessors roll back the entire upgrade')
    }
    sql(installedWriter.replace('  INSERT INTO public.operational_calendar_segments VALUES(series,start_date,', ' INSERT INTO public.operational_calendar_segments VALUES(series,start_date,'))
    sql(availabilityUpgrade)
    const outside = allState()
    const outsidePreview = JSON.parse(sql(provision('preview')))
    assert.equal(allState(), outside, 'Outside-hours preview fully rolls back')
    for (const change of [
      `DELETE FROM operational_pupil_exception_history; DELETE FROM operational_pupil_exception_reviews;`,
      `UPDATE operational_pupil_exception_reviews SET approval=approval||'{"revoked":true}';`,
      `UPDATE enrollments SET status='pending';`,
      `UPDATE enrollments SET custom_fields=custom_fields||'{"lesson_format":"semi"}';`,
      `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,availabilityOverrides}',${quote(JSON.stringify(JSON.stringify([{ date: '2026-12-01', blocks: [] }])))}::jsonb);`,
      `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,timeOff}',${quote(JSON.stringify(JSON.stringify([{ start: '2026-12-01', end: '2026-12-01', allDay: true }])))}::jsonb);`,
      `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,serviceIds}','"[]"');`,
      `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,locations,0,rooms,0,capacity}','"1"');`,
    ]) {
      assert.throws(() => sql(`BEGIN; ${change} ${provision('preview')} COMMIT;`)); assert.equal(allState(), outside)
    }
    const policyChange = patch => `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,calendarPolicy,0,values,policy}',${quote(JSON.stringify(JSON.stringify({ ...JSON.parse(setup.calendarPolicy[0].values.policy), ...patch })))}::jsonb);`
    for (const patch of [{ commitments_reviewed_through: '2026-12-02' }, { blocks: [{ id: 'duty', teacher_person_id: id(4), start: '2026-12-01T15:00:00', end: '2026-12-01T15:30:00' }] }]) {
      assert.throws(() => sql(`BEGIN; ${policyChange(patch)} ${provision('preview')} COMMIT;`)); assert.equal(allState(), outside)
    }
    const otherEnrollment = `INSERT INTO enrollments SELECT '${id(9)}',tenant_id,student_id,status,custom_fields||'{"subscription_id":"another"}',service_type,plan_name,instructor_person_id FROM enrollments;`
    assert.throws(() => sql(`BEGIN; ${otherEnrollment} ${provision('preview', { ...proposal, enrollment_id: id(9), series_id: id(21) })} COMMIT;`), error => String(error.stderr).includes('Outside teacher availability'))
    assert.equal(allState(), outside, 'Another enrollment never inherits the exception')
    const conflict = `INSERT INTO operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
      VALUES('${id(22)}','${id(1)}','${id(9)}','${id(6)}','other-sub','client','staff','{}',repeat('b',64),'America/Los_Angeles','2026-12-01','2026-12-29');
      INSERT INTO operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
      VALUES('${id(1)}','${id(22)}','2026-12-01','2026-12-01T15:00:00',30,'${id(4)}','Fictional School','One');`
    assert.throws(() => sql(`BEGIN; ${otherEnrollment} ${conflict} ${provision('preview')} COMMIT;`), error => String(error.stderr).includes('Calendar resource overlap'))
    assert.equal(allState(), outside)
    assert.equal(sql("SELECT has_function_privilege('service_role','matches_bound_pupil_review(uuid,uuid,uuid,text,text,text)','EXECUTE');"), 'f')
    // A failed receipt must also remove the early binding.
    sql('CREATE TRIGGER reject_receipt BEFORE INSERT ON operational_calendar_provisions FOR EACH ROW EXECUTE FUNCTION reject_review_history();')
    assert.throws(() => sql(provision('preview')), error => String(error.stderr).includes('synthetic audit failure'))
    assert.equal(allState(), outside); sql('DROP TRIGGER reject_receipt ON operational_calendar_provisions;')
    sql(provision('apply', proposal, outsidePreview.fingerprint))
    const outsideBound = allState()
    const validate = `SELECT validate_operational_reservations('${id(1)}','${id(20)}');`
    sql(validate)
    for (const change of [
      `UPDATE academy_workspaces SET revision=revision+1;`,
      `UPDATE people SET custom_fields='{"external_id":"changed"}' WHERE id='${id(4)}';`,
      `UPDATE operational_pupil_exception_reviews SET revision=revision+1;`,
      `UPDATE operational_pupil_exception_reviews SET approval=approval||'{"revoked":true}';`,
      `UPDATE operational_calendar_occurrences SET wall_start=wall_start+interval '15 minutes';`,
      `UPDATE enrollments SET custom_fields=custom_fields||'{"lesson_format":"group"}';`,
    ]) {
      assert.throws(() => sql(`BEGIN; ${change} ${validate} COMMIT;`)); assert.equal(allState(), outsideBound)
    }
    assert.equal(sql("SELECT count(*) FROM pg_trigger WHERE tgname='operational_admin_settings';"), '1')
    assert.match(sql("SELECT pg_get_functiondef('validate_operational_reservations(uuid,uuid)'::regprocedure);"), /PERFORM public.validate_operational_admin/)
    assert.equal(sql('SELECT state#>>\'{setup,teachers,0,values,availability}\' FROM academy_workspaces;'), '[]')
    const occurrence = JSON.parse(sql(`SELECT row_to_json(o) FROM operational_calendar_occurrences o WHERE original_date='2026-12-01';`))
    const correction = (action, revision, scope, patch, fingerprint = null) => `SELECT operational_calendar_gateway('${id(1)}','${id(2)}','supabase','${action}','${id(20)}',${revision},'Reviewed correction','${scope}',${quote(JSON.stringify(patch))}::jsonb,${fingerprint ? quote(fingerprint) : 'NULL'});`
    const occurrencePatch = { occurrence_id: occurrence.id, wall_start: '2026-12-01T15:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'Fictional School', room: 'One', status: 'cancelled' }
    assert.throws(() => sql(correction('preview', 0, 'occurrence', { ...occurrencePatch, status: 'confirmed', wall_start: '2026-12-01T15:15:00' })), error => String(error.stderr).includes('Outside teacher availability'))
    assert.equal(allState(), outsideBound, 'Invalid correction rolls back its history and occurrence')
    const cancelledPreview = JSON.parse(sql(correction('preview', 0, 'occurrence', occurrencePatch)))
    sql(correction('apply', 0, 'occurrence', occurrencePatch, cancelledPreview.fingerprint))
    const changeId = sql(`SELECT id FROM operational_calendar_changes ORDER BY changed_at DESC LIMIT 1;`)
    const reversePatch = { change_id: changeId }
    const reversePreview = JSON.parse(sql(correction('preview', 1, 'reversal', reversePatch)))
    assert.throws(() => sql(`BEGIN; UPDATE operational_pupil_exception_reviews SET approval=approval||'{"revoked":true}'; ${correction('apply', 1, 'reversal', reversePatch, reversePreview.fingerprint)} COMMIT;`))
    sql(correction('apply', 1, 'reversal', reversePatch, reversePreview.fingerprint))
    assert.equal(sql(`SELECT status FROM operational_calendar_occurrences WHERE id='${occurrence.id}';`), 'confirmed')
    console.log('PASS outside-hours exact-pupil gate: early binding, preview/receipt rollback, revoked/stale/current-source/shared/qualification/capacity/time-off/dated-override denial, changed occurrence denial, unchanged general hours and preserved Admin wrapper/trigger')
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260013_pupil_review_lifecycle.sql'), 'utf8'))
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260015_pupil_review_operator.sql'), 'utf8'))
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260016_preserve_pupil_schedule.sql'), 'utf8'))
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611270017_ongoing_calendar_intent.sql'), 'utf8'))
    assert.equal(sql('SELECT count(*) FROM operational_calendar_recurrences;'), '0', 'Recurrence migration does not convert existing schedules')
    sql(`INSERT INTO operational_calendar_recurrences(tenant_id,series_id,materialized_through,created_by_membership_id,updated_by_membership_id)
      SELECT tenant_id,id,through_date,'${id(2)}','${id(2)}' FROM operational_calendar_series WHERE id='${id(20)}';`)
    assert.equal(sql(`SELECT ends_on IS NULL FROM operational_calendar_recurrences WHERE series_id='${id(20)}';`), 't')
    assert.equal(sql('SELECT count(*) FROM operational_calendar_recurrence_history;'), '1')
    // Rehearse first approval + schedule as one transaction on a fresh source pupil.
    sql(`INSERT INTO people VALUES('${id(45)}','${id(1)}','{"external_id":"client-initial"}');
      INSERT INTO students VALUES('${id(46)}','${id(1)}','${id(45)}');
      INSERT INTO enrollments SELECT '${id(48)}',tenant_id,'${id(46)}',status,custom_fields||'{"subscription_id":"sub-initial","source_client_id":"client-initial"}',service_type,plan_name,instructor_person_id FROM enrollments WHERE id='${id(8)}';`)
    const initialProposal={...proposal,enrollment_id:id(48),series_id:id(50),settings_revision:8,lesson_time:'17:00:00'}
    const preserve=(action,value=initialProposal,fingerprint=null,person=id(45),actor=id(2))=>`SELECT preserve_pupil_schedule_gateway('${id(1)}','${actor}','supabase','${person}','${action}',${quote(JSON.stringify(value))}::jsonb,${fingerprint?quote(fingerprint):'NULL'});`
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611270018_ongoing_calendar_initial_save.sql'), 'utf8'))
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611270019_initial_calendar_holds.sql'), 'utf8'))
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611270020_initial_calendar_held_window.sql'), 'utf8'))
    sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611270021_initial_recurrence_evidence.sql'), 'utf8'))
    const ongoing = (action, value=initialProposal, fingerprint=null, preserveTime=true, actor=id(2)) =>
      `SELECT save_initial_calendar_recurrence('${id(1)}','${actor}','supabase','${id(45)}','${action}',${quote(JSON.stringify(value))}::jsonb,${preserveTime},${fingerprint?quote(fingerprint):'NULL'});`
    const ongoingState = () => sql(`SELECT jsonb_build_object('existing',${quote(allState())}::jsonb,
      'intent',(SELECT jsonb_agg(r ORDER BY series_id) FROM operational_calendar_recurrences r),
      'audit',(SELECT jsonb_agg(h ORDER BY series_id,revision) FROM operational_calendar_recurrence_history h),
      'lifecycle',(SELECT jsonb_agg(l) FROM operational_enrollment_lifecycles l),
      'lifecycle_history',(SELECT jsonb_agg(h ORDER BY enrollment_id,revision) FROM operational_enrollment_lifecycle_history h));`)
    const noLifecycle = ongoingState()
    assert.throws(() => sql(ongoing('preview')), error => String(error.stderr).includes('lifecycle evidence'))
    assert.equal(ongoingState(), noLifecycle, 'Missing lifecycle evidence never becomes ongoing by default')
    sql(`INSERT INTO operational_enrollment_lifecycles(tenant_id,enrollment_id,revision,enrollment_sha256,source_sha256,timezone,starts_on,ends_on,holds,reviewed_by)
      SELECT tenant_id,id,0,encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'),repeat('b',64),'America/Los_Angeles','2026-01-01',NULL,'{}'::tsmultirange,'${id(2)}'
      FROM enrollments e WHERE id='${id(48)}';`)
    const ongoingBefore = ongoingState()
    const review = (action='preview',value=initialProposal,fingerprint=null,preserveTime=true,person=id(45),actor=id(2)) =>
      `SELECT initial_recurrence_gateway('${id(1)}','${actor}','supabase','${person}','${action}',${quote(JSON.stringify(value))}::jsonb,${preserveTime},${fingerprint?quote(fingerprint):'NULL'});`
    const evidencePreview = JSON.parse(sql(review()))
    const checkedResult = createHarness().load('lib/operational-calendar-provision.ts').validInitialRecurrenceResult
    // Execute the real POST handler with synthetic authentication only. Every
    // provisioning RPC runs as service_role in the disposable PostgreSQL DB.
    const apiRehearsal = async (value, change='', preserveTime=true) => {
      const h=createHarness()
      h.setScenario({env:{ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS:'true',ENABLE_OPERATIONAL_CALENDAR_PROVISIONING:'true',ENABLE_OPERATIONAL_CALENDAR_ONGOING_INITIAL_SAVE:'true',OPERATIONAL_CALENDAR_PREVIEW_SECRET:'synthetic-connected-initial-save-secret-32-bytes'},
        authUser:{id:'auth'},fixtures:{tenants:[{id:id(1)}],tenant_memberships:[{id:id(2),tenant_id:id(1),person_id:id(45),auth_user_id:'auth',role_id:id(3),status:'active'}],roles:[{id:id(3),tenant_id:id(1),key:'owner'}],role_permissions:[],permissions:[]},
        rpcResult:({name:rpc,payload})=>{
          assert.equal(rpc,'initial_recurrence_gateway')
          assert.equal(payload.p_tenant,id(1));assert.equal(payload.p_actor,id(2));assert.equal(payload.p_person,id(45))
          // Each call rolls back its synthetic hold fixture. Keep its review
          // timestamp stable across calls, representing ONE reviewed revision;
          // recreated/different reviews still have separate stale-token tests.
          const fixtureClock=change ? `CREATE FUNCTION pg_temp.fixture_lifecycle_clock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.reviewed_at:='2026-11-27T00:00:00Z'; RETURN NEW; END $$;
            CREATE TRIGGER zz_fixture_lifecycle_clock BEFORE UPDATE ON operational_enrollment_lifecycles FOR EACH ROW EXECUTE FUNCTION pg_temp.fixture_lifecycle_clock();` : ''
          try {
            return {data:JSON.parse(sql(`BEGIN; ${fixtureClock} ${change} SET LOCAL ROLE service_role; ${review(payload.p_action,payload.p_proposal,payload.p_preview_fingerprint,payload.p_preserve_time)} ROLLBACK;`)),error:null}
          } catch(error) { console.error(String(error.stderr||error)); throw error }
        }})
      const route=h.load('app/api/contacts/[id]/provision-schedule/route.ts')
      const request=body=>new Request(`http://synthetic.invalid/api/contacts/${id(45)}/provision-schedule?tenant=${id(1)}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
      const params={params:Promise.resolve({id:id(45)})}
      const response=await route.POST(request({action:'preview',proposal:value,ongoing:true,preserve_time:preserveTime}),params)
      assert.equal(response.status,200)
      const reviewed=await response.json()
      assert.equal(reviewed.evidence,undefined);assert.equal(reviewed.preview.evidence,undefined)
      const applied=await route.POST(request({action:'apply',proposal:value,ongoing:true,preserve_time:preserveTime,preview_token:reviewed.preview_token}),params)
      assert.equal(applied.status,200)
      const saved=await applied.json()
      assert.equal(saved.recurrence.ends_on,reviewed.preview.recurrence.ends_on)
      assert.equal(saved.series.occurrences.length,reviewed.preview.series.occurrences.length)
      return saved
    }
    assert.equal(checkedResult(evidencePreview.result,initialProposal,true,evidencePreview.evidence,true),true,'Database loads independent trusted evidence for actual preview')
    assert.equal(ongoingState(),ongoingBefore,'Connected evidence/preview path leaves no writes')
    assert.equal(JSON.parse(sql(`SET ROLE service_role; ${review()}`)).result.fingerprint,evidencePreview.result.fingerprint)
    for (const statement of [review('preview',initialProposal,null,true,id(5)),review('preview',initialProposal,null,true,id(45),id(99)),`SET ROLE anon; ${review()}`,`SET ROLE authenticated; ${review()}`,`SET ROLE service_role; ${review().replace('initial_recurrence_gateway','initial_recurrence_review')}`,`SET ROLE service_role; SELECT * FROM operational_enrollment_lifecycles;`]) {
      assert.throws(()=>sql(statement));assert.equal(ongoingState(),ongoingBefore)
    }
    for(const change of ["UPDATE operational_enrollment_lifecycles SET holds='{[\"2026-12-08 17:15:01\",\"2026-12-08 17:45\")}'::tsmultirange,revision=1;",`UPDATE people SET custom_fields='{"external_id":"changed"}' WHERE id='${id(45)}';`]) {
      assert.throws(()=>sql(`BEGIN; ${change} ${review()} COMMIT;`));assert.equal(ongoingState(),ongoingBefore)
    }
    for (const role of ['anon','authenticated','service_role']) {
      for (const table of ['operational_enrollment_lifecycles','operational_enrollment_lifecycle_history']) assert.throws(() => sql(`SET ROLE ${role}; SELECT * FROM ${table};`))
    }
    const ongoingPreview = JSON.parse(sql(ongoing('preview')))
    const initialResultGuard = createHarness().load('lib/operational-calendar-provision.ts').validInitialRecurrenceResult
    const initialEvidence = {tenant_id:id(1),enrollment_id:id(48),revision:0,timezone:'America/Los_Angeles',starts_on:'2026-01-01',ends_on:null,holds:[],source_subscription_id:'sub-initial',source_client_id:'client-initial',source_staff_id:'staff',location:'Fictional School',room:'One'}
    assert.equal(initialResultGuard(ongoingPreview,initialProposal,true,initialEvidence,true),true,'Real PostgreSQL ongoing preview passes response guard')
    assert.equal(ongoingPreview.recurrence.ends_on, null)
    assert.equal(ongoingPreview.recurrence.materialized_through, initialProposal.through_date)
    assert.equal(ongoingState(), ongoingBefore, 'Ongoing preview rolls back approval, bookings, intent, history and receipt')
    for (const statement of [ongoing('apply', initialProposal, 'f'.repeat(64)), ongoing('preview', initialProposal, null, true, id(99)), `SET ROLE service_role; ${ongoing('preview')}`, `SET ROLE authenticated; ${ongoing('preview')}`]) {
      assert.throws(() => sql(statement)); assert.equal(ongoingState(), ongoingBefore)
    }
    for (const patch of ["ends_on='2026-12-15'", "timezone='Europe/London'"]) {
      assert.throws(() => sql(`BEGIN; UPDATE operational_enrollment_lifecycles SET ${patch},revision=1; ${ongoing('preview')} COMMIT;`))
      assert.equal(ongoingState(), ongoingBefore)
    }
    assert.throws(() => sql(`BEGIN; UPDATE enrollments SET plan_name='Changed source terms' WHERE id='${id(48)}'; ${ongoing('preview')} COMMIT;`))
    assert.equal(ongoingState(), ongoingBefore)
    // A BEFORE INSERT sentinel proves held lessons are never inserted, even
    // transiently before validator/receipt execution or preview rollback.
    sql(`CREATE FUNCTION reject_held_initial_lesson() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.series_id='${id(50)}' AND NEW.original_date='2026-12-08' THEN RAISE EXCEPTION 'Held lesson reached INSERT'; END IF;
      RETURN NEW; END $$;
      CREATE TRIGGER reject_held_initial BEFORE INSERT ON operational_calendar_occurrences FOR EACH ROW EXECUTE FUNCTION reject_held_initial_lesson();`)
    const heldDates = ['2026-12-01','2026-12-15','2026-12-22','2026-12-29']
    const holdUpdate = `UPDATE operational_enrollment_lifecycles SET holds='{["2026-12-08 17:15","2026-12-08 17:45")}'::tsmultirange,revision=1;`
    const heldPreview = JSON.parse(sql(`BEGIN; ${holdUpdate} ${ongoing('preview')} ROLLBACK;`))
    const heldReview=JSON.parse(sql(`BEGIN; ${holdUpdate} ${review()} ROLLBACK;`))
    assert.equal(checkedResult(heldReview.result,initialProposal,true,heldReview.evidence,true),true)
    assert.equal(initialResultGuard(heldPreview,initialProposal,true,{...initialEvidence,revision:1,holds:[{starts_at:'2026-12-08T17:15:00',ends_at:'2026-12-08T17:45:00'}]},true),true,'Real held preview passes exact-date guard')
    assert.deepEqual(heldPreview.series.occurrences.map(o => o.original_date),heldDates)
    assert.equal(heldPreview.recurrence.ends_on,null)
    assert.equal(ongoingState(),ongoingBefore)
    // Recreating a rolled-back lifecycle review produces a new reviewed_at and
    // correctly stales its fingerprint. Preview/apply must share saved evidence.
    assert.throws(() => sql(`BEGIN; ${holdUpdate} ${ongoing('apply',initialProposal,heldPreview.fingerprint)} COMMIT;`), error => String(error.stderr).includes('Ongoing preview changed'))
    sql(`BEGIN; ${holdUpdate} DO $$ DECLARE p jsonb; r jsonb; BEGIN
      p:=public.save_initial_calendar_recurrence('${id(1)}','${id(2)}','supabase','${id(45)}','preview',${quote(JSON.stringify(initialProposal))}::jsonb,true);
      r:=public.save_initial_calendar_recurrence('${id(1)}','${id(2)}','supabase','${id(45)}','apply',${quote(JSON.stringify(initialProposal))}::jsonb,true,p->>'fingerprint');
      IF r#>'{series,occurrences}' IS NULL OR (SELECT jsonb_agg(x->'original_date' ORDER BY x->>'original_date') FROM jsonb_array_elements(r#>'{series,occurrences}') x) IS DISTINCT FROM '${JSON.stringify(heldDates)}'::jsonb
        THEN RAISE EXCEPTION 'Held apply dates differ'; END IF;
      IF (SELECT jsonb_array_length(after_image->'occurrences') FROM operational_calendar_provisions WHERE series_id='${id(50)}')<>4
        THEN RAISE EXCEPTION 'Receipt includes held dates'; END IF;
      END $$; ROLLBACK;`)
    assert.equal(ongoingState(),ongoingBefore)
    sql('DROP TRIGGER reject_held_initial ON operational_calendar_occurrences;')
    const allHeldUpdate = `UPDATE operational_enrollment_lifecycles SET holds='{["2026-12-01 00:00","2027-01-01 00:00")}'::tsmultirange,revision=1;`
    const allHeldPreview = JSON.parse(sql(`BEGIN; ${allHeldUpdate} ${ongoing('preview')} ROLLBACK;`))
    const allHeldReview=JSON.parse(sql(`BEGIN; ${allHeldUpdate} ${review()} ROLLBACK;`))
    assert.equal(checkedResult(allHeldReview.result,initialProposal,true,allHeldReview.evidence,true),true)
    assert.equal(initialResultGuard(allHeldPreview,initialProposal,true,{...initialEvidence,revision:1,holds:[{starts_at:'2026-12-01T00:00:00',ends_at:'2027-01-01T00:00:00'}]},true),true,'Real zero-booking preview passes exact-date guard')
    assert.deepEqual(allHeldPreview.series.occurrences,[])
    assert.equal(allHeldPreview.recurrence.ends_on,null)
    assert.equal(allHeldPreview.recurrence.initial_window_state,'held_no_bookings')
    assert.equal(ongoingState(),ongoingBefore,'Entirely held preview leaves no writes')
    sql(`BEGIN; ${allHeldUpdate} DO $$ DECLARE p jsonb; r jsonb; BEGIN
      p:=save_initial_calendar_recurrence('${id(1)}','${id(2)}','supabase','${id(45)}','preview',${quote(JSON.stringify(initialProposal))}::jsonb,true);
      r:=save_initial_calendar_recurrence('${id(1)}','${id(2)}','supabase','${id(45)}','apply',${quote(JSON.stringify(initialProposal))}::jsonb,true,p->>'fingerprint');
      IF r#>'{series,occurrences}' IS DISTINCT FROM '[]'::jsonb OR r#>>'{recurrence,initial_window_state}' IS DISTINCT FROM 'held_no_bookings'
        OR NOT EXISTS(SELECT 1 FROM operational_calendar_recurrences WHERE series_id='${id(50)}' AND ends_on IS NULL)
        OR NOT EXISTS(SELECT 1 FROM operational_calendar_recurrence_history WHERE series_id='${id(50)}')
        OR NOT EXISTS(SELECT 1 FROM operational_calendar_provisions WHERE series_id='${id(50)}' AND after_image->'occurrences'='[]'::jsonb AND after_image#>>'{recurrence,initial_window_state}'='held_no_bookings')
        THEN RAISE EXCEPTION 'All-held intent or receipt is dishonest'; END IF;
      IF NOT initial_calendar_date_eligible('${id(1)}','${id(48)}','2027-01-05 17:00',30)
        THEN RAISE EXCEPTION 'Candidate does not resume after hold'; END IF;
      END $$; ROLLBACK;`)
    assert.equal(ongoingState(),ongoingBefore,'Entirely held apply respects explicit rollback')
    for (const table of ['operational_calendar_recurrence_history','operational_calendar_provisions']) {
      sql(`CREATE TRIGGER reject_all_held BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
      assert.throws(() => sql(`BEGIN; ${allHeldUpdate} ${ongoing('preview')} COMMIT;`), error => String(error.stderr).includes('synthetic audit failure'))
      sql(`DROP TRIGGER reject_all_held ON ${table};`)
      assert.equal(ongoingState(),ongoingBefore,'All-held audit/receipt failure retains no partial state')
    }
    assert.throws(() => sql(`BEGIN; ${allHeldUpdate} ${ongoing('apply',initialProposal,ongoingPreview.fingerprint)} COMMIT;`), error => String(error.stderr).includes('Ongoing preview changed'))
    assert.equal(ongoingState(),ongoingBefore,'Lesson-booking fingerprint cannot authorize all-held intent')
    const noWeeklyDate = {...initialProposal,starts_on:'2026-12-02',through_date:'2026-12-02'}
    assert.throws(() => sql(`BEGIN; ${allHeldUpdate} ${ongoing('preview',noWeeklyDate)} COMMIT;`), error => String(error.stderr).includes('at least one occurrence'))
    assert.equal(ongoingState(),ongoingBefore,'No weekly candidate is not mislabelled held')
    for (const [holds,dates] of [
      ['{["2026-12-01 00:00","2026-12-15 00:00")}', ['2026-12-15','2026-12-22','2026-12-29']],
      ['{["2026-12-08 17:00","2026-12-08 17:01"),["2026-12-22 17:29","2026-12-22 18:00")}', ['2026-12-01','2026-12-15','2026-12-29']],
    ]) {
      const held = JSON.parse(sql(`BEGIN; UPDATE operational_enrollment_lifecycles SET holds=${quote(holds)}::tsmultirange,revision=1;
        ${ongoing('preview')} ROLLBACK;`))
      assert.deepEqual(held.series.occurrences.map(o => o.original_date),dates)
      assert.equal(ongoingState(),ongoingBefore)
    }
    // Time off on a held date is irrelevant; time off on a remaining lesson
    // must still fail. No catching validator errors and skipping conflicted weeks.
    const timedOff = day => `UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,timeOff}',${quote(JSON.stringify(JSON.stringify([{start:day,end:day,allDay:false,from:1020,to:1050}])))}::jsonb);`
    const heldTimeOff = JSON.parse(sql(`BEGIN; ${holdUpdate} ${timedOff('2026-12-08')} ${ongoing('preview')} ROLLBACK;`))
    assert.deepEqual(heldTimeOff.series.occurrences.map(o => o.original_date),heldDates)
    assert.equal(ongoingState(),ongoingBefore)
    assert.throws(() => sql(`BEGIN; ${holdUpdate} ${timedOff('2026-12-15')} ${ongoing('preview')} COMMIT;`), error => /time off/i.test(String(error.stderr)))
    assert.equal(ongoingState(),ongoingBefore)
    sql('CREATE TRIGGER reject_held_receipt BEFORE INSERT ON operational_calendar_provisions FOR EACH ROW EXECUTE FUNCTION reject_review_history();')
    assert.throws(() => sql(`BEGIN; ${holdUpdate} ${ongoing('preview')} COMMIT;`), error => String(error.stderr).includes('synthetic audit failure'))
    sql('DROP TRIGGER reject_held_receipt ON operational_calendar_provisions;')
    assert.equal(ongoingState(),ongoingBefore)
    console.log('PASS initial holds: held dates never reach INSERT; preview/apply agree; all-held intent saves zero bookings with honest receipt; candidate eligible after hold; no-weekday window denies. Rolling resumption NOT implemented.')
    const shortened = {...initialProposal,through_date:'2026-12-15'}
    const endedPreview = JSON.parse(sql(`BEGIN; UPDATE operational_enrollment_lifecycles SET ends_on='2026-12-15',revision=1;
      ${ongoing('preview',shortened)} ROLLBACK;`))
    assert.equal(endedPreview.recurrence.ends_on, '2026-12-15', 'Explicit lifecycle end remains an actual end')
    assert.equal(endedPreview.series.occurrences.length, 3)
    assert.equal(ongoingState(), ongoingBefore)
    for (const hold of ['{["2026-12-08 16:30","2026-12-08 17:00")}', '{["2026-12-08 17:30","2026-12-08 18:00")}', '{["2027-01-01 00:00","2027-02-01 00:00")}']) {
      const adjacentPreview = JSON.parse(sql(`BEGIN; UPDATE operational_enrollment_lifecycles SET holds=${quote(hold)}::tsmultirange,revision=1;
        ${ongoing('preview')} ROLLBACK;`))
      assert.equal(adjacentPreview.series.occurrences.length, 5, 'Adjacent/future holds do not exclude non-overlapping lessons')
      assert.equal(adjacentPreview.recurrence.ends_on, null)
      assert.equal(ongoingState(), ongoingBefore)
    }
    for (const patch of ["enrollment_sha256=repeat('d',64)", `tenant_id='${id(99)}'`, `reviewed_by='${id(99)}'`, "holds='{(\"2026-12-08 17:00\",\"2026-12-08 17:30\"]}'::tsmultirange", "holds='{(,\"2026-12-08 17:30\")}'::tsmultirange"]) {
      assert.throws(() => sql(`UPDATE operational_enrollment_lifecycles SET ${patch},revision=1;`))
      assert.equal(ongoingState(), ongoingBefore)
    }
    sql(`CREATE TRIGGER reject_lifecycle_audit BEFORE INSERT ON operational_enrollment_lifecycle_history FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
    assert.throws(() => sql("UPDATE operational_enrollment_lifecycles SET revision=1;"), error => String(error.stderr).includes('synthetic audit failure'))
    sql('DROP TRIGGER reject_lifecycle_audit ON operational_enrollment_lifecycle_history;')
    assert.equal(ongoingState(), ongoingBefore)
    // Changing lifecycle evidence, even without changing proposed lessons, stales a review.
    assert.throws(() => sql(`BEGIN; UPDATE operational_enrollment_lifecycles SET source_sha256=repeat('c',64),revision=1;
      ${ongoing('apply', initialProposal, ongoingPreview.fingerprint)} COMMIT;`), error => String(error.stderr).includes('Ongoing preview changed'))
    assert.equal(ongoingState(), ongoingBefore)
    for (const table of ['operational_calendar_recurrence_history', 'operational_calendar_provisions']) {
      sql(`CREATE TRIGGER reject_ongoing BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
      assert.throws(() => sql(ongoing('preview')), error => String(error.stderr).includes('synthetic audit failure'))
      sql(`DROP TRIGGER reject_ongoing ON ${table};`)
      assert.equal(ongoingState(), ongoingBefore)
    }
    sql(`CREATE TRIGGER reject_ongoing_receipt_update BEFORE UPDATE ON operational_calendar_provisions FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
    assert.throws(() => sql(ongoing('preview')), error => String(error.stderr).includes('synthetic audit failure'))
    sql('DROP TRIGGER reject_ongoing_receipt_update ON operational_calendar_provisions;')
    assert.equal(ongoingState(), ongoingBefore)
    sql(`BEGIN; ${ongoing('apply', initialProposal, ongoingPreview.fingerprint)}
      DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM operational_calendar_provisions WHERE series_id='${id(50)}' AND after_image->'recurrence'->'ends_on'='null'::jsonb)
      OR NOT EXISTS(SELECT 1 FROM operational_pupil_exception_bindings WHERE series_id='${id(50)}' AND approval->>'through_date'='${initialProposal.through_date}')
      OR NOT EXISTS(SELECT 1 FROM operational_calendar_recurrence_history WHERE series_id='${id(50)}')
      OR (SELECT count(*) FROM operational_calendar_occurrences WHERE series_id='${id(50)}')<>5
      THEN RAISE EXCEPTION 'Missing atomic ongoing receipt, narrow approval, lessons or audit'; END IF; END $$; ROLLBACK;`)
    assert.equal(ongoingState(), ongoingBefore)
    console.log('PASS ongoing initial save: source-bound lifecycle required; preview/apply rollback; explicit end/hold/source denial; lifecycle fingerprint; private ACL; atomic approval, bookings, recurrence audit and receipt. No worker/UI enabled.')
    const preserveBefore=allState()
    const preservePreview=JSON.parse(sql(`SET ROLE service_role; ${preserve('preview')}`))
    assert.equal(preservePreview.exception_review.approval.source_client_id,'client-initial')
    assert.equal(preservePreview.exception_review.review_revision,0)
    assert.equal(allState(),preserveBefore,'Initial preview rolls back approval/history/lessons/settings/receipt')
    for(const statement of [preserve('apply',initialProposal,'f'.repeat(64)),preserve('apply',{...initialProposal,lesson_time:'17:30:00'},preservePreview.fingerprint),preserve('preview',initialProposal,null,id(5)),preserve('preview',initialProposal,null,id(45),id(99)),`SET ROLE authenticated; ${preserve('preview')}`,preserve('preview',{...initialProposal,required_people:3}),preserve('preview',{...initialProposal,lesson_time:'15:00:00'})]) {
      assert.throws(()=>sql(statement));assert.equal(allState(),preserveBefore)
    }
    sql('CREATE TRIGGER reject_initial_receipt BEFORE INSERT ON operational_calendar_provisions FOR EACH ROW EXECUTE FUNCTION reject_review_history();')
    assert.throws(()=>sql(preserve('apply',initialProposal,preservePreview.fingerprint)))
    assert.equal(allState(),preserveBefore,'Failed booking leaves no initial approval')
    sql('DROP TRIGGER reject_initial_receipt ON operational_calendar_provisions;')
    sql(`BEGIN; ${preserve('apply',initialProposal,preservePreview.fingerprint)}
      DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM operational_pupil_exception_bindings WHERE series_id='${id(50)}') OR NOT EXISTS(SELECT 1 FROM operational_pupil_exception_history WHERE enrollment_id='${id(48)}' AND operator_reason='${initialProposal.reason}') THEN RAISE EXCEPTION 'Missing initial approval binding/audit'; END IF; END $$;
      ROLLBACK;`)
    assert.equal(allState(),preserveBefore)
    console.log('PASS first approval: one owner preview/apply for exact pupil approval plus lessons; no general-hour change; conflict/capacity/ownership/ACL denial; receipt failure rolls back approval; fingerprint binds schedule')
    const operator = (mode, revision=null, action=null, reason=null, fingerprint=null, school=null, actor=id(2), series=id(20)) => `SELECT pupil_exception_operator_gateway('${id(1)}','${actor}','supabase',${quote(mode)},'${series}',${school===null?'NULL':school},${revision===null?'NULL':revision},${action===null?'NULL':quote(action)},${reason===null?'NULL':quote(reason)},${fingerprint===null?'NULL':quote(fingerprint)});`
    const operatorState = () => sql(`SELECT jsonb_build_object('reviews',(SELECT jsonb_agg(t) FROM operational_pupil_exception_reviews t),'history',(SELECT jsonb_agg(t) FROM operational_pupil_exception_history t),'bindings',(SELECT jsonb_agg(t) FROM operational_pupil_exception_bindings t));`)
    const operatorBefore=operatorState()
    const operatorRead=JSON.parse(sql(`SET ROLE service_role; ${operator('read')}`))
    assert.equal(operatorRead.approval.revision,4)
    assert.ok(operatorRead.history.length>0)
    assert.equal(operatorState(),operatorBefore)
    const operatorPreview=JSON.parse(sql(operator('preview',4,'rereview','Owner reviewed exact saved lesson',null,8)))
    assert.equal(operatorState(),operatorBefore,'Operator preview rolls back audit and binding')
    assert.throws(()=>sql(operator('apply',4,'rereview','Changed reason',operatorPreview.fingerprint,8)))
    assert.throws(()=>sql(operator('preview',4,'revoke','Remove unsafe approval',null,8)),error=>String(error.stderr).includes('Outside teacher availability'))
    assert.equal(operatorState(),operatorBefore)
    sql(`BEGIN; ${operator('apply',4,'rereview','Owner reviewed exact saved lesson',operatorPreview.fingerprint,8)}
      DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM operational_pupil_exception_history WHERE revision=5 AND operator_reason='Owner reviewed exact saved lesson') THEN RAISE EXCEPTION 'Missing operator reason'; END IF; END $$; ROLLBACK;`)
    for(const role of ['anon','authenticated']) assert.throws(()=>sql(`SET ROLE ${role}; ${operator('read')}`))
    assert.throws(()=>sql(operator('read',null,null,null,null,null,id(99))))
    assert.throws(()=>sql(operator('read',null,null,null,null,null,id(2),id(99))))
    assert.equal(operatorState(),operatorBefore)
    console.log('PASS operator gateway: private owner read/history, exact rereview preview/apply rollback, bound action reason, unsafe revoke refusal, service-only ACL')
    const lifecycleState = () => sql(`SELECT jsonb_build_object('school',(SELECT jsonb_agg(t) FROM academy_workspaces t),'reviews',(SELECT jsonb_agg(t ORDER BY enrollment_id) FROM operational_pupil_exception_reviews t),'history',(SELECT jsonb_agg(t ORDER BY enrollment_id,revision) FROM operational_pupil_exception_history t),'bindings',(SELECT jsonb_agg(t ORDER BY series_id) FROM operational_pupil_exception_bindings t),'changes',(SELECT jsonb_agg(t ORDER BY after_revision) FROM operational_calendar_changes t),'occurrences',(SELECT jsonb_agg(t ORDER BY id) FROM operational_calendar_occurrences t));`)
    sql('UPDATE academy_workspaces SET revision=revision+1;')
    sql(validate)
    assert.equal(sql('SELECT revision FROM academy_workspaces;'), '9')
    const reviewGateway = (mode, revision, action, value, fingerprint = null, school = 9, enrollment = id(8), actor = id(2)) => `SELECT pupil_exception_review_gateway('${id(1)}','${actor}','supabase','${mode}',${school},'${enrollment}',${revision},'${action}',${value === null ? 'NULL' : `${quote(JSON.stringify(value))}::jsonb`},${fingerprint ? quote(fingerprint) : 'NULL'});`
    let stableLifecycle = lifecycleState()
    const rereview = JSON.parse(sql(reviewGateway('preview', 4, 'approve', slot)))
    assert.equal(lifecycleState(), stableLifecycle, 'Rereview preview rolls back review, binding and audit')
    assert.throws(() => sql(reviewGateway('apply', 4, 'approve', slot, 'f'.repeat(64))))
    assert.equal(lifecycleState(), stableLifecycle)
    sql(reviewGateway('apply', 4, 'approve', slot, rereview.fingerprint))
    assert.equal(sql('SELECT review_revision FROM operational_pupil_exception_bindings;'), '5')
    stableLifecycle = lifecycleState()
    assert.throws(() => sql(reviewGateway('preview', 5, 'revoke', null)), error => String(error.stderr).includes('Outside teacher availability'))
    assert.equal(lifecycleState(), stableLifecycle, 'Unsafe revoke leaves current approval and history unchanged')
    assert.throws(() => sql(reviewGateway('preview', 5, 'approve', { ...slot, lesson_time: '15:15:00' })))
    assert.equal(lifecycleState(), stableLifecycle)
    // A second pupil/series increments school revision without invalidating the first.
    sql(`INSERT INTO people VALUES('${id(15)}','${id(1)}','{"external_id":"client-two"}');
      INSERT INTO students VALUES('${id(16)}','${id(1)}','${id(15)}');
      INSERT INTO enrollments SELECT '${id(18)}',tenant_id,'${id(16)}',status,custom_fields||'{"subscription_id":"sub-two","source_client_id":"client-two"}',service_type,plan_name,instructor_person_id FROM enrollments WHERE id='${id(8)}';`)
    const slotTwo = { ...slot, student_id: id(16), source_subscription_id: 'sub-two', source_client_id: 'client-two', lesson_time: '16:00:00' }
    const secondReview = JSON.parse(sql(reviewGateway('preview', -1, 'approve', slotTwo, null, 9, id(18))))
    sql(reviewGateway('apply', -1, 'approve', slotTwo, secondReview.fingerprint, 9, id(18)))
    const secondProposal = { ...proposal, enrollment_id: id(18), series_id: id(30), settings_revision: 9, lesson_time: '16:00:00' }
    const secondProvision = (mode, fingerprint = null) => `SELECT operational_calendar_provision_gateway('${id(1)}','${id(2)}','supabase','${id(15)}','${mode}',${quote(JSON.stringify(secondProposal))}::jsonb,${fingerprint ? quote(fingerprint) : 'NULL'});`
    const secondPreview = JSON.parse(sql(secondProvision('preview')))
    sql(secondProvision('apply', secondPreview.fingerprint))
    sql(validate); sql(`SELECT validate_operational_reservations('${id(1)}','${id(30)}');`)
    assert.equal(sql('SELECT count(*) FROM operational_pupil_exception_bindings;'), '2')
    assert.equal(sql('SELECT revision FROM academy_workspaces;'), '10')
    assert.throws(() => sql(reviewGateway('preview', 5, 'approve', slot)), error => String(error.stderr).includes('Stale school settings revision'))
    stableLifecycle = lifecycleState()
    for (const change of [
      `UPDATE academy_workspaces SET revision=revision+1,state=jsonb_set(state,'{setup,teachers,0,values,serviceIds}','"[]"');`,
      `UPDATE academy_workspaces SET revision=revision+1,state=jsonb_set(state,'{setup,teachers,0,values,timeOff}',${quote(JSON.stringify(JSON.stringify([{ start: '2026-12-01', end: '2026-12-01', allDay: true }])))}::jsonb);`,
      `UPDATE academy_workspaces SET revision=revision+1,state=jsonb_set(state,'{setup,locations,0,rooms,0,capacity}','"1"');`,
    ]) {
      assert.throws(() => sql(change)); assert.equal(lifecycleState(), stableLifecycle, 'Settings cannot strand either pupil')
    }
    sql('CREATE TRIGGER reject_review BEFORE INSERT ON operational_pupil_exception_history FOR EACH ROW EXECUTE FUNCTION reject_review_history();')
    assert.throws(() => sql(reviewGateway('preview', 5, 'approve', slot, null, 10)), error => String(error.stderr).includes('synthetic audit failure'))
    assert.equal(lifecycleState(), stableLifecycle); sql('DROP TRIGGER reject_review ON operational_pupil_exception_history;')
    // Once ordinary availability covers the lessons, revocation is safe and audited.
    sql(`UPDATE academy_workspaces SET revision=revision+1,state=jsonb_set(state,'{setup,teachers,0,values,availability}',${quote(JSON.stringify(setup.teachers[0].values.availability))}::jsonb);`)
    const safeOperatorPreview=JSON.parse(sql(operator('preview',5,'revoke','Ordinary hours now cover lessons',null,11)))
    sql(`BEGIN; ${operator('apply',5,'revoke','Ordinary hours now cover lessons',safeOperatorPreview.fingerprint,11)} ROLLBACK;`)
    const revokePreview = JSON.parse(sql(reviewGateway('preview', 5, 'revoke', null, null, 11)))
    const revokeRaces = await Promise.all([concurrent(reviewGateway('apply', 5, 'revoke', null, revokePreview.fingerprint, 11)), concurrent(reviewGateway('apply', 5, 'revoke', null, revokePreview.fingerprint, 11))])
    assert.equal(revokeRaces.filter(r => r.code === 0).length, 1)
    assert.equal(sql(`SELECT approval->>'revoked' FROM operational_pupil_exception_bindings WHERE enrollment_id='${id(8)}';`), 'true')
    sql(validate)
    stableLifecycle = lifecycleState()
    assert.throws(() => sql(`UPDATE academy_workspaces SET revision=revision+1,state=jsonb_set(state,'{setup,teachers,0,values,availability}','"[]"');`))
    assert.equal(lifecycleState(), stableLifecycle, 'Revoked exception cannot resurrect after hours shrink')
    assert.throws(() => sql(`SET ROLE authenticated; ${reviewGateway('preview', 6, 'approve', slot, null, 11)}`))
    assert.equal(sql("SELECT has_function_privilege('service_role','review_existing_pupil_exception_before_lifecycle(uuid,uuid,text,bigint,uuid,bigint,text,jsonb)','EXECUTE');"), 'f')
    console.log('PASS lifecycle: two pupils survive provisioning/revision changes; settings revalidate all bound lessons; preview/audit rollback; stale requests deny; exact rereview; unsafe revoke denies; safe revoke retains history; concurrent revoke one winner; no resurrection or internal-role access')
    assert.equal(sql(`SELECT ends_on IS NULL FROM operational_calendar_recurrences WHERE series_id='${id(20)}';`), 't', 'Existing review/correction flows do not invent a recurrence end')
    assert.equal(sql('SELECT count(*) FROM operational_calendar_recurrence_history;'), '1', 'Existing flows do not silently rewrite recurrence intent')
    console.log('PASS recurrence storage compatibility: migration 017 loaded alongside operational predecessors; explicit intent on preserved series survives existing approval/operator/lifecycle checks. Automatic generation and ongoing approval NOT implemented.')
    const currentProposal = {...initialProposal,settings_revision:11}
    // General hours now cover this pupil. Ordinary path uses the same atomic intent writer.
    const ordinaryHeld = JSON.parse(sql(`BEGIN; ${holdUpdate} ${ongoing('preview',currentProposal,null,false)} ROLLBACK;`))
    assert.deepEqual(ordinaryHeld.series.occurrences.map(o => o.original_date),heldDates)
    assert.equal(ordinaryHeld.exception_review,undefined)
    const ordinaryAllHeld = JSON.parse(sql(`BEGIN; ${allHeldUpdate} ${ongoing('preview',currentProposal,null,false)} ROLLBACK;`))
    assert.deepEqual(ordinaryAllHeld.series.occurrences,[])
    assert.equal(ordinaryAllHeld.recurrence.initial_window_state,'held_no_bookings')
    assert.equal(ordinaryAllHeld.exception_review,undefined)
    assert.equal(sql("SELECT has_function_privilege('service_role','initial_calendar_window_held(uuid,jsonb)','EXECUTE');"),'f')
    for (const role of ['anon','authenticated','service_role']) assert.equal(sql(`SELECT has_function_privilege('${role}','initial_calendar_date_eligible(uuid,uuid,timestamp,integer)','EXECUTE');`),'f')
    const ordinaryPreview = JSON.parse(sql(ongoing('preview', currentProposal, null, false)))
    assert.equal(initialResultGuard(ordinaryPreview,currentProposal,true,initialEvidence,false),true)
    assert.equal(ordinaryPreview.exception_review, undefined)
    const connectedPreview=JSON.parse(sql(review('preview',currentProposal,null,false)))
    await apiRehearsal(currentProposal,'',false)
    const ongoingRaces = await Promise.all([concurrent(review('apply', currentProposal, connectedPreview.result.fingerprint, false)), concurrent(review('apply', currentProposal, connectedPreview.result.fingerprint, false))])
    assert.equal(ongoingRaces.filter(r => r.code===0).length, 1, 'Only one concurrent initial save commits')
    const connectedSaved=JSON.parse(ongoingRaces.find(r=>r.code===0).stdout)
    assert.equal(initialResultGuard(connectedSaved.result,currentProposal,false,connectedSaved.evidence,false),true,'Connected trusted-evidence save passes applied-result guard')
    console.log('PASS connected initial API: real POST preview/apply with isolated PostgreSQL service-role RPCs for ordinary/preserved/partial/all-held schedules; independent evidence, private helper/table denial and one concurrent save. No live access or automatic extension.')
    assert.equal(sql(`SELECT count(*) FROM operational_calendar_recurrences WHERE series_id='${id(50)}';`), '1')
    assert.equal(sql(`SELECT count(*) FROM operational_calendar_recurrence_history WHERE series_id='${id(50)}';`), '1')
    assert.equal(sql(`SELECT count(*) FROM operational_calendar_provisions WHERE series_id='${id(50)}';`), '1')
    assert.equal(sql(`SELECT count(*) FROM operational_calendar_occurrences WHERE series_id='${id(50)}';`), '5')
    assert.throws(() => sql('UPDATE operational_enrollment_lifecycles SET revision=1;'), error => String(error.stderr).includes('Ongoing lifecycle reconciliation required'))
    console.log('PASS ordinary ongoing initial save: concurrent requests commit one schedule, five lessons, one intent/history/receipt; bound lifecycle edits fail closed until reconciliation exists.')
    // Install rolling behavior AFTER historical bounded/exception compatibility
    // checks: ongoing now expressly refuses preserved-time approval.
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611270022_rolling_calendar_recurrence.sql'),'utf8'))
    const extend=(through='2027-01-31',series=id(50))=>`SELECT materialize_calendar_recurrence('${id(1)}','${series}','${through}');`
    const rollingState=()=>sql(`SELECT jsonb_build_object('series',(SELECT jsonb_agg(x) FROM operational_calendar_series x),'lessons',(SELECT jsonb_agg(x ORDER BY id) FROM operational_calendar_occurrences x),'recurrence',(SELECT jsonb_agg(x) FROM operational_calendar_recurrences x),'audit',(SELECT jsonb_agg(x ORDER BY series_id,revision) FROM operational_calendar_recurrence_history x));`)
    for(const role of ['anon','authenticated','service_role']) assert.throws(()=>sql(`SET ROLE ${role}; ${extend()}`))
    const beforeRolling=rollingState()
    const blocked=JSON.parse(sql(extend()))
    assert.equal(blocked.status,'blocked');assert.equal(blocked.reason,'commitment_coverage')
    assert.equal(sql(`SELECT through_date FROM operational_calendar_series WHERE id='${id(50)}';`),'2026-12-29')
    const blockedState=rollingState()
    assert.equal(JSON.parse(sql(extend())).status,'blocked');assert.equal(rollingState(),blockedState,'Blocked retries do not create duplicate history')
    assert.notEqual(blockedState,beforeRolling)
    // Explicitly reviewed future commitments; the generator never widens this.
    const coverage=through=>`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,calendarPolicy,0,values,policy}',to_jsonb(jsonb_set((state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb,'{commitments_reviewed_through}',to_jsonb('${through}'::text))::text)),revision=revision+1;`
    sql(coverage('2028-12-31'))
    // Individual manual correction identities must survive every future run.
    sql(`UPDATE operational_calendar_occurrences SET status='cancelled',is_exception=true WHERE series_id='${id(50)}' AND original_date='2026-12-08';
      UPDATE operational_calendar_occurrences SET wall_start='2026-12-15 17:30',is_exception=true WHERE series_id='${id(50)}' AND original_date='2026-12-15';`)
    const corrected=sql(`SELECT jsonb_agg(x ORDER BY original_date) FROM operational_calendar_occurrences x WHERE series_id='${id(50)}';`)
    const extensions=await Promise.all([concurrent(extend()),concurrent(extend())])
    assert.ok(extensions.every(r=>r.code===0),JSON.stringify(extensions))
    assert.deepEqual(extensions.map(r=>JSON.parse(r.stdout).status).sort(),['ready','unchanged'])
    assert.equal(sql(`SELECT count(*) FROM operational_calendar_occurrences WHERE series_id='${id(50)}';`),'9')
    assert.equal(sql(`SELECT jsonb_agg(x ORDER BY original_date) FROM operational_calendar_occurrences x WHERE series_id='${id(50)}' AND original_date<='2026-12-29';`),corrected)
    const firstExtended=rollingState()
    assert.equal(JSON.parse(sql(extend())).status,'unchanged');assert.equal(rollingState(),firstExtended)
    // The next window is ALL held. No lessons inserted; a following window resumes.
    // Exercise holds on the saved series in a rollback-only fixture; authoritative
    // lifecycle reconciliation remains a separate writer, never bypassed live.
    sql(`BEGIN; ALTER TABLE operational_enrollment_lifecycles DISABLE TRIGGER operational_enrollment_lifecycle_validate;
      UPDATE operational_enrollment_lifecycles SET holds='{["2027-02-01","2027-03-01")}'::tsmultirange,revision=revision+1 WHERE enrollment_id='${id(48)}';
      DO $$ DECLARE a jsonb; b jsonb; BEGIN
        a:=materialize_calendar_recurrence('${id(1)}','${id(50)}','2027-02-28');
        b:=materialize_calendar_recurrence('${id(1)}','${id(50)}','2027-03-31');
        IF a->>'status'<>'ready' OR a->>'added'<>'0' OR b->>'status'<>'ready' OR b->>'added'<>'5' THEN RAISE EXCEPTION 'Hold/resumption failed: % %',a,b; END IF;
      END $$; ROLLBACK;`)
    assert.equal(rollingState(),firstExtended)
    // Normal availability rejects the next period and rolls back every candidate.
    const unavailable=`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,availabilityWeeks}',to_jsonb('[{"week":"2027-02-01","blocks":[]}]'::text));`
    assert.equal(JSON.parse(sql(`BEGIN; ${unavailable} ${extend('2027-02-28')} ROLLBACK;`)).reason,'availability')
    assert.equal(rollingState(),firstExtended)
    const externalConflict=`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,calendarPolicy,0,values,policy}',to_jsonb(jsonb_set((state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb,'{blocks}','[{"id":"synthetic-conflict","teacher_person_id":"${id(4)}","start":"2027-02-02T17:00:00","end":"2027-02-02T17:30:00"}]')::text));`
    assert.equal(JSON.parse(sql(`BEGIN; ${externalConflict} ${extend('2027-02-28')} ROLLBACK;`)).reason,'conflict')
    assert.equal(rollingState(),firstExtended)
    sql(`CREATE TRIGGER reject_rolling_audit BEFORE INSERT ON operational_calendar_recurrence_history FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
    assert.throws(()=>sql(extend('2027-02-28')),error=>String(error.stderr).includes('synthetic audit failure'))
    assert.equal(rollingState(),firstExtended,'Audit failure leaves no partial lessons, coverage or blocked state')
    sql('DROP TRIGGER reject_rolling_audit ON operational_calendar_recurrence_history;')
    // DST gap/fold are refused, rather than shifting or duplicating a lesson.
    for(const through of ['2027-03-31','2027-11-30']) {
      const time=through.includes('-03-')?'02:30':'01:30'
      const change=`INSERT INTO operational_calendar_segments VALUES('${id(50)}','2027-02-01',0,'${time}',30,'${id(4)}','Fictional School','One');`
      assert.equal(JSON.parse(sql(`BEGIN; ${change} ${extend(through)} ROLLBACK;`)).reason,'timezone')
      assert.equal(rollingState(),firstExtended)
    }
    // New initial saves are ordinary-only after migration 022, even if legacy
    // exception machinery exists. Validate the actual POST handler as well.
    const nextProposal={...currentProposal,enrollment_id:id(58),series_id:id(60),settings_revision:Number(sql('SELECT revision FROM academy_workspaces;')),lesson_time:'16:30:00'}
    sql(`INSERT INTO enrollments SELECT '${id(58)}',tenant_id,student_id,status,custom_fields||'{"subscription_id":"ordinary-next"}',service_type,plan_name,instructor_person_id FROM enrollments WHERE id='${id(48)}';
      INSERT INTO operational_enrollment_lifecycles SELECT tenant_id,id,0,encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'),repeat('b',64),'America/Los_Angeles','2026-01-01',NULL,'{}'::tsmultirange,'${id(2)}',now() FROM enrollments e WHERE id='${id(58)}';`)
    await apiRehearsal(nextProposal,'',false)
    for(const [holds,expected] of [['{["2026-12-08 16:30","2026-12-08 17:00")}',4],['{["2026-12-01","2027-01-01")}',0]]) {
      const change=`UPDATE operational_enrollment_lifecycles SET holds=${quote(holds)}::tsmultirange,revision=1 WHERE enrollment_id='${id(58)}';`
      assert.equal((await apiRehearsal(nextProposal,change,false)).series.occurrences.length,expected)
    }
    assert.throws(()=>sql(review('preview',nextProposal,null,true)),error=>String(error.stderr).includes('Recurring lessons require normal availability'))
    // Long-lived series can pass their original one-year boundary in finite runs.
    for(const through of ['2027-12-01','2028-06-01']) assert.equal(JSON.parse(sql(extend(through))).status,'ready')
    assert.equal(sql(`SELECT ends_on IS NULL FROM operational_calendar_recurrences WHERE series_id='${id(50)}';`),'t')
    sql(`UPDATE operational_calendar_series SET cancel_from='2028-06-06 17:00' WHERE id='${id(50)}';`)
    const stopped=JSON.parse(sql(extend('2028-07-01')))
    assert.equal(stopped.status,'ready');assert.equal(stopped.added,0)
    assert.equal(JSON.parse(sql(extend('2028-07-01'))).status,'unchanged')
    console.log('PASS rolling recurrence: second/further periods, concurrent idempotency, preserved manual corrections, reviewed horizon blocking/recovery, holds/resumption, normal availability, multi-year coverage and cancellation. Private runner only; no live worker.')
    // Exercise the scheduled HTTP handler against real service-role PostgreSQL.
    const nextPreview=JSON.parse(sql(review('preview',nextProposal,null,false)))
    sql(review('apply',nextProposal,nextPreview.result.fingerprint,false))
    const workerSecret='synthetic-calendar-worker-postgres-secret-32-bytes'
    const workerHarness=createHarness()
    workerHarness.setScenario({env:{CALENDAR_RECURRENCE_SECRET:workerSecret,ENABLE_OPERATIONAL_CALENDAR_RECURRENCE_GENERATION:'true'},rpcResult:({name:rpc,payload})=>{
      assert.equal(rpc,'run_calendar_recurrence_generation');assert.equal(payload.p_limit,10)
      try { return {data:JSON.parse(sql('SET ROLE service_role; SELECT run_calendar_recurrence_generation(10);')),error:null} }
      catch(error) { console.error(String(error.stderr||error)); throw error }
    }})
    const workerRoute=workerHarness.load('app/api/internal/calendar-recurrence/route.ts')
    const workerRequest=()=>new Request('http://synthetic.invalid/api/internal/calendar-recurrence',{headers:{authorization:`Bearer ${workerSecret}`}})
    const generated=await workerRoute.GET(workerRequest())
    assert.equal(generated.status,200)
    const generatedSummary=await generated.json()
    assert.equal(generatedSummary.ready,1);assert.equal(generatedSummary.failed,0)
    const expectedThrough=sql("SELECT (clock_timestamp() AT TIME ZONE 'America/Los_Angeles')::date+84;")
    assert.equal(sql(`SELECT materialized_through FROM operational_calendar_recurrences WHERE series_id='${id(60)}';`),expectedThrough)
    const workerLessons=sql(`SELECT jsonb_agg(x ORDER BY original_date) FROM operational_calendar_occurrences x WHERE series_id='${id(60)}';`)
    assert.equal((await workerRoute.GET(workerRequest())).status,200)
    assert.equal(sql(`SELECT jsonb_agg(x ORDER BY original_date) FROM operational_calendar_occurrences x WHERE series_id='${id(60)}';`),workerLessons,'Scheduled retries do not change lessons')
    for(const role of ['anon','authenticated']) assert.throws(()=>sql(`SET ROLE ${role}; SELECT run_calendar_recurrence_generation(10);`))
    assert.throws(()=>sql('SET ROLE service_role; SELECT run_calendar_recurrence_generation(21);'))
    assert.throws(()=>sql('SET ROLE service_role; SELECT * FROM operational_calendar_generation_attempts;'))
    console.log('PASS scheduled recurrence: real HTTP/service-role runner extends ordinary schedule 12 weeks ahead; retries preserve lessons, failed lifecycle does not stop other pupils, no arbitrary dates/resources or private table access. Scheduler remains disabled/uninstalled live.')
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611270023_reconcile_calendar_lifecycle.sql'),'utf8'))
    const reconcile=(revision=0,end=null,holds='{}',digest='c'.repeat(64),actor=id(2),enrollment=id(58))=>
      `SELECT reconcile_calendar_enrollment_lifecycle('${id(1)}','${actor}','${enrollment}',${revision},${quote(digest)},${end?quote(end):'NULL'},${quote(holds)}::tsmultirange);`
    const reconciledState=()=>sql(`SELECT jsonb_build_object('rolling',${quote(rollingState())},'lifecycle',(SELECT jsonb_agg(x ORDER BY enrollment_id) FROM operational_enrollment_lifecycles x),'history',(SELECT jsonb_agg(x ORDER BY enrollment_id,revision) FROM operational_enrollment_lifecycle_history x),'reconciliations',(SELECT jsonb_agg(x ORDER BY id) FROM operational_calendar_lifecycle_reconciliations x));`)
    for(const role of ['anon','authenticated','service_role']) assert.throws(()=>sql(`SET ROLE ${role}; ${reconcile()}`))
    const reconciliationBefore=reconciledState()
    assert.throws(()=>sql(`UPDATE operational_enrollment_lifecycles SET ends_on='2026-12-15',revision=revision+1 WHERE enrollment_id='${id(58)}';`),error=>String(error.stderr).includes('Ongoing lifecycle reconciliation required'))
    assert.equal(reconciledState(),reconciliationBefore)
    for(const statement of [reconcile(1),reconcile(0,null,'{}','bad'),reconcile(0,null,'{}','c'.repeat(64),id(99)),reconcile(0,null,'{["2026-12-08 16:30:01","2026-12-08 17:00")}'),`BEGIN; UPDATE enrollments SET plan_name='unreviewed change' WHERE id='${id(58)}'; ${reconcile()} COMMIT;`]) {
      assert.throws(()=>sql(statement));assert.equal(reconciledState(),reconciliationBefore)
    }
    // Moved lessons are assessed at BOTH original identity and actual date;
    // manual cancellation and moved time/resource values are never overwritten.
    sql(`UPDATE operational_calendar_occurrences SET status='cancelled',is_exception=true WHERE series_id='${id(60)}' AND original_date='2026-12-01';
      UPDATE operational_calendar_occurrences SET wall_start='2027-01-05 16:00',is_exception=true WHERE series_id='${id(60)}' AND original_date='2026-12-08';`)
    const correctedBefore=reconciledState()
    const reconciledEnd=JSON.parse(sql(`BEGIN; ${reconcile(0,'2026-12-15')} ROLLBACK;`))
    assert.equal(reconciledEnd.status,'reconciled');assert.ok(reconciledEnd.released>0)
    assert.equal(reconciledState(),correctedBefore,'Caller rollback includes releases, lifecycle, metadata and audit')
    for(const table of ['operational_calendar_lifecycle_reconciliations','operational_enrollment_lifecycle_history','operational_calendar_recurrence_history']) {
      sql(`CREATE TRIGGER reject_reconcile_audit BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION reject_review_history();`)
      assert.throws(()=>sql(reconcile(0,'2026-12-15')),error=>String(error.stderr).includes('synthetic audit failure'))
      assert.equal(reconciledState(),correctedBefore,'Audit failure rolls back all reconciliation changes')
      sql(`DROP TRIGGER reject_reconcile_audit ON ${table};`)
    }
    // Concurrent source reviews: exactly one revision wins; stale retry refuses.
    const reconciliationRaces=await Promise.all([concurrent(reconcile(0,'2026-12-15')),concurrent(reconcile(0,'2026-12-15'))])
    assert.equal(reconciliationRaces.filter(r=>r.code===0).length,1)
    assert.equal(sql(`SELECT count(*) FROM operational_calendar_occurrences WHERE series_id='${id(60)}' AND status='confirmed' AND (original_date>'2026-12-15' OR wall_start::date>'2026-12-15');`),'0')
    assert.equal(JSON.parse(sql(extend('2027-03-01',id(60)))).status,'unchanged','Generation cannot cross revised source end')
    assert.equal(sql(`SELECT wall_start||'/'||status FROM operational_calendar_occurrences WHERE series_id='${id(60)}' AND original_date='2026-12-08';`),'2027-01-05 16:00:00/cancelled')
    const cancelledAfterEnd=sql(`SELECT jsonb_agg(x ORDER BY original_date) FROM operational_calendar_occurrences x WHERE series_id='${id(60)}' AND status='cancelled';`)
    const extendedEnd=JSON.parse(sql(reconcile(1,null)))
    assert.equal(extendedEnd.status,'reconciled')
    assert.equal(sql(`SELECT jsonb_agg(x ORDER BY original_date) FROM operational_calendar_occurrences x WHERE series_id='${id(60)}' AND status='cancelled';`),cancelledAfterEnd,'Reopening source does not resurrect cancellations')
    const reopenedState=reconciledState()
    assert.equal(JSON.parse(sql(reconcile(2,null))).status,'unchanged');assert.equal(reconciledState(),reopenedState)
    // A hold removes already reserved lessons without moving or deleting them.
    assert.equal(JSON.parse(sql(reconcile(2,null,'{["2026-12-15 16:30","2026-12-15 17:00")}'))).released,1)
    assert.equal(sql(`SELECT status FROM operational_calendar_occurrences WHERE series_id='${id(60)}' AND original_date='2026-12-15';`),'cancelled')
    // Previously omitted dates (no occurrence/tombstone) can be filled when a
    // reviewed hold ends. Fixture deletion is isolated and explicitly rolled back.
    const priorReleasing=reconciledState()
    const filled=JSON.parse(sql(`BEGIN;
      DELETE FROM operational_calendar_occurrences WHERE series_id='${id(60)}' AND original_date='2026-12-22';
      ${reconcile(3,null)} ROLLBACK;`))
    assert.equal(filled.added,1);assert.equal(reconciledState(),priorReleasing)
    const blockFill=`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,calendarPolicy,0,values,policy}',to_jsonb(jsonb_set((state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb,'{blocks}','[{"id":"reconcile-conflict","teacher_person_id":"${id(4)}","start":"2026-12-22T16:30:00","end":"2026-12-22T17:00:00"}]')::text));`
    assert.throws(()=>sql(`BEGIN; DELETE FROM operational_calendar_occurrences WHERE series_id='${id(60)}' AND original_date='2026-12-22'; ${blockFill} ${reconcile(3,null)} COMMIT;`),error=>String(error.stderr).includes('External reservation conflict'))
    assert.equal(reconciledState(),priorReleasing,'Conflicting fill rolls back lifecycle, releases and restored dates together')
    // Late historical changes refuse instead of rewriting past attendance.
    assert.throws(()=>sql(`BEGIN; UPDATE operational_calendar_occurrences SET wall_start='2026-11-24 16:30',original_date='2026-11-24' WHERE series_id='${id(60)}' AND original_date='2026-12-01';
      UPDATE operational_calendar_occurrences SET status='confirmed' WHERE series_id='${id(60)}' AND original_date='2026-11-24';
      ${reconcile(3,'2026-11-01')} COMMIT;`),error=>String(error.stderr).includes('Historical lifecycle change requires review'))
    assert.equal(reconciledState(),priorReleasing)
    console.log('PASS lifecycle reconciliation: atomic end/hold releases and audits, moved/manual cancellation preservation, no resurrection on reopening, fill omitted future dates, strict source/revision/owner/ACL checks, one concurrent winner, audit/caller rollback. Trusted source ingestion remains separate; no UI or messages added.')
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611270024_freeze_slot_retention.sql'),'utf8'))
    sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,policies}','[{"id":"freeze-policy","values":{"pauseSlot":"Hold the slot"}}]');`)
    const freezeConflict=(start='2026-12-15 16:30',end='2026-12-15 17:00',teacher=id(4),location='unrelated',room='unrelated',tenant=id(1),series='NULL')=>`SELECT calendar_freeze_slot_conflict('${tenant}',${series},'${teacher}','${location}','${room}','${start}','${end}','America/Los_Angeles');`
    assert.equal(sql(freezeConflict()),'t','Frozen slot remains occupied after lesson cancellation')
    assert.equal(sql(freezeConflict('2026-12-15 17:00','2026-12-15 17:30')),'f','Half-open adjacent slot is available')
    assert.equal(sql(freezeConflict('2026-12-15 16:30','2026-12-15 17:00',id(99))),'f','Unrelated resources remain available')
    assert.equal(sql(freezeConflict('2026-12-15 16:30','2026-12-15 17:00',id(4),'unrelated','unrelated',id(99))),'f','Other tenant holds never leak')
    assert.equal(sql(freezeConflict('2026-12-15 16:30','2026-12-15 17:00',id(4),'unrelated','unrelated',id(1),quote(id(60)))),'f','Own schedule is not a competing enrollment')
    const frozenResources=JSON.parse(sql(`SELECT jsonb_build_object('location',location,'room',room) FROM operational_calendar_segments WHERE series_id='${id(60)}' ORDER BY effective_from DESC LIMIT 1;`))
    assert.equal(sql(freezeConflict('2026-12-15 16:30','2026-12-15 17:00',id(99),frozenResources.location,frozenResources.room)),'t','Room protection is independent of teacher identity')
    const beforeFrozenConflict=reconciledState()
    const heldExternal=`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,calendarPolicy,0,values,policy}',to_jsonb(jsonb_set((state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb,'{blocks}','[{"id":"frozen-conflict","teacher_person_id":"${id(4)}","start":"2026-12-15T16:30:00","end":"2026-12-15T17:00:00"}]')::text));`
    assert.throws(()=>sql(`BEGIN; ${heldExternal} COMMIT;`),error=>String(error.stderr).includes('External reservation conflicts with a frozen regular slot'))
    assert.equal(reconciledState(),beforeFrozenConflict,'Settings conflict rolls back without altering freeze or schedule')
    assert.throws(()=>sql(`BEGIN; UPDATE operational_calendar_occurrences SET wall_start='2026-12-15 16:30' WHERE id=(SELECT id FROM operational_calendar_occurrences WHERE series_id<>'${id(60)}' AND status='confirmed' LIMIT 1); SELECT validate_calendar_freeze_slots('${id(1)}'); ROLLBACK;`),error=>String(error.stderr).includes('Booking conflicts with a frozen regular slot'))
    assert.throws(()=>sql(`BEGIN;
      INSERT INTO operational_admin_assignments(id,tenant_id,timezone,person_id,responsibility_id,responsibility_name,location_id,room_id,starts_on,through_date,starts_at,duration_minutes,repeat,include_ten_minute_break,notes)
        VALUES('${id(90)}','${id(1)}','America/Los_Angeles','${id(4)}','synthetic','Synthetic','location','room','2026-12-15','2026-12-15','16:30',30,'once',false,'');
      INSERT INTO operational_admin_occurrences VALUES('${id(1)}','${id(90)}','2026-12-15','confirmed');
      SELECT validate_calendar_freeze_slots('${id(1)}'); ROLLBACK;`),error=>String(error.stderr).includes('Admin conflicts with a frozen regular slot'))
    assert.equal(sql(`BEGIN; UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,policies,0,values,pauseSlot}','"Release the slot"'); ${freezeConflict()} ROLLBACK;`),'f')
    assert.throws(()=>sql(`BEGIN; UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,policies,0,values,pauseSlot}','""'); ${freezeConflict()} ROLLBACK;`),error=>String(error.stderr).includes('Reviewed freeze slot policy required'))
    // Reuse the private reviewed reconciler; a long hold must protect the slot
    // even beyond the generator's current materialization horizon.
    assert.equal(sql(`BEGIN; ${reconcile(3,null,'{["2026-12-15 00:00","2028-01-01 00:00")}')}
      ${freezeConflict('2027-12-14 16:30','2027-12-14 17:00')} ROLLBACK;`).split('\n').at(-1),'t')
    assert.equal(sql(`BEGIN; UPDATE operational_calendar_occurrences SET is_exception=true WHERE series_id='${id(60)}' AND original_date='2026-12-15'; ${freezeConflict()} ROLLBACK;`),'f','Explicit manual correction is not overwritten by a hold')
    assert.throws(()=>sql(`BEGIN;
      ${reconcile(3,null,'{["2026-12-15 00:00","2028-01-01 00:00")}')}
      UPDATE operational_calendar_segments SET lesson_time='16:30' WHERE series_id='${id(50)}';
      UPDATE operational_calendar_occurrences SET status='cancelled' WHERE series_id='${id(50)}';
      UPDATE operational_enrollment_lifecycles SET holds='{["2027-12-01","2028-01-01")}',revision=revision+1 WHERE enrollment_id='${id(48)}';
      SELECT validate_calendar_freeze_slots('${id(1)}'); ROLLBACK;`),error=>String(error.stderr).includes('Frozen regular slots overlap'))
    // A cancelled/end-scheduled series no longer retains the regular slot.
    assert.equal(sql(`BEGIN; UPDATE operational_calendar_series SET cancel_from='2026-12-15 00:00' WHERE id='${id(60)}'; ${freezeConflict()} ROLLBACK;`),'f')
    for(const role of ['anon','authenticated','service_role']) {
      assert.throws(()=>sql(`SET ROLE ${role}; ${freezeConflict()}`))
      assert.throws(()=>sql(`SET ROLE ${role}; SELECT validate_calendar_freeze_slots('${id(1)}');`))
    }
    console.log('PASS freeze slot retention: explicit Hold/Release policy, teacher and room conflicts, adjacent slots, tenant isolation, own-series exclusion, manual exceptions, unmaterialized future dates and runtime ACL denial. No live enablement.')
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611270025_reviewed_subscription_freeze.sql'),'utf8'))
    sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,policies,0,values,freezeFee}','"No fee"');`)
    const freezeProposal={enrollment_id:id(58),operation_id:id(91),revision:3,school_revision:Number(sql('SELECT revision FROM academy_workspaces;')),starts_on:'2027-01-12',returns_on:'2027-02-01',reason:'Family requested a temporary break'}
    const freeze=(mode,p=freezeProposal,fingerprint=null)=>`SELECT subscription_freeze_gateway('${id(1)}','${id(2)}','supabase','${mode}','${id(58)}',${quote(JSON.stringify(p))}::jsonb,${fingerprint?quote(fingerprint):'NULL'});`
    const freezeState=()=>sql(`SELECT jsonb_build_object('calendar',${quote('state')},'lifecycle',(SELECT jsonb_agg(x ORDER BY enrollment_id) FROM operational_enrollment_lifecycles x),'receipts',(SELECT jsonb_agg(x ORDER BY operation_id) FROM operational_subscription_freezes x),'occurrences',(SELECT jsonb_agg(x ORDER BY id) FROM operational_calendar_occurrences x),'audit',(SELECT jsonb_agg(x ORDER BY id) FROM operational_calendar_lifecycle_reconciliations x));`)
    const beforeFreeze=freezeState()
    const freezePreview=JSON.parse(sql(`SET ROLE service_role; ${freeze('preview')}`))
    assert.equal(freezeState(),beforeFreeze,'Preview rolls back lifecycle, reservations, audit and receipt')
    assert.equal(freezePreview.revision,4);assert.match(freezePreview.fingerprint,/^[a-f0-9]{64}$/)
    assert.throws(()=>sql(freeze('apply',freezeProposal,'a'.repeat(64))),error=>String(error.stderr).includes('Freeze preview changed'))
    assert.equal(freezeState(),beforeFreeze)
    sql('CREATE TRIGGER reject_freeze_receipt BEFORE INSERT ON operational_subscription_freezes FOR EACH ROW EXECUTE FUNCTION reject_review_history();')
    assert.throws(()=>sql(freeze('apply',freezeProposal,freezePreview.fingerprint)),error=>String(error.stderr).includes('synthetic audit failure'))
    assert.equal(freezeState(),beforeFreeze,'Receipt failure rolls back calendar and lifecycle')
    sql('DROP TRIGGER reject_freeze_receipt ON operational_subscription_freezes;')
    const frozenResult=JSON.parse(sql(`SET ROLE service_role; ${freeze('apply',freezeProposal,freezePreview.fingerprint)}`))
    assert.equal(frozenResult.revision,4)
    const afterFreeze=freezeState()
    assert.deepEqual(JSON.parse(sql(freeze('apply',freezeProposal,freezePreview.fingerprint))),frozenResult)
    assert.equal(freezeState(),afterFreeze,'Same operation retry returns durable receipt without extra changes')
    const displayed=JSON.parse(sql(freeze('read')))
    assert.equal(displayed.freezes.length,1);assert.equal(displayed.freezes[0].returns_on,'2027-02-01')
    assert.throws(()=>sql(freeze('preview',{...freezeProposal,operation_id:id(92)})),error=>String(error.stderr).includes('Stale freeze revision'))
    for(const role of ['anon','authenticated']) assert.throws(()=>sql(`SET ROLE ${role}; ${freeze('read')}`))
    assert.throws(()=>sql('SET ROLE service_role; SELECT * FROM operational_subscription_freezes;'))
    console.log('PASS dated Freeze: real service-role read/preview/apply, atomic preview rollback, signed-fingerprint binding, receipt rollback, idempotent retry, persisted return date, stale revision and private table ACL.')
    // The legacy-source fixture omits native enrollment tables. Use an
    // owner-checked input fixture for this wrapper, not native-writer acceptance.
    sql(`CREATE FUNCTION native_enrollment_inputs(p_tenant uuid,p_actor uuid,p_auth_source text)
      RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
        PERFORM operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
        RETURN jsonb_build_object('school',jsonb_build_object('setup',(SELECT state->'setup' FROM academy_workspaces WHERE tenant_id=p_tenant)));
      END $$;
      REVOKE ALL ON FUNCTION native_enrollment_inputs(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;`)
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611270026_freeze_availability_projection.sql'),'utf8'))
    const held=(from='2026-12-01',through='2027-02-15',tenant=id(1))=>`SELECT calendar_freeze_held_slots('${tenant}','${from}','${through}');`
    const retained=JSON.parse(sql(held())).filter(o=>o.series_id===id(60))
    assert.ok(retained.some(o=>o.wall_start==='2026-12-15T16:30:00'))
    assert.ok(retained.some(o=>o.wall_start==='2027-01-12T16:30:00'))
    assert.equal(retained.some(o=>o.wall_start>='2027-02-01T00:00:00'),false,'Return day is not held')
    assert.deepEqual(JSON.parse(sql(held('2026-12-01','2027-02-15',id(99)))),[],'Tenant holds do not leak')
    assert.deepEqual(JSON.parse(sql(`BEGIN; UPDATE operational_calendar_series SET cancel_from='2026-12-01' WHERE id='${id(60)}'; ${held()} ROLLBACK;`)).filter(o=>o.series_id===id(60)),[])
    assert.equal(JSON.parse(sql(`BEGIN; UPDATE operational_calendar_occurrences SET is_exception=true WHERE series_id='${id(60)}' AND original_date='2026-12-15'; ${held()} ROLLBACK;`)).some(o=>o.series_id===id(60)&&o.wall_start==='2026-12-15T16:30:00'),false,'Manual cancellation never becomes a held lesson')
    const changedSlots=JSON.parse(sql(`BEGIN;
      INSERT INTO operational_calendar_segments SELECT series_id,'2027-01-01',weekday,'17:30',duration_minutes,teacher_person_id,location,room FROM operational_calendar_segments WHERE series_id='${id(60)}' ORDER BY effective_from DESC LIMIT 1;
      ${held()} ROLLBACK;`)).filter(o=>o.series_id===id(60))
    assert.ok(changedSlots.some(o=>o.wall_start==='2027-01-12T17:30:00'))
    assert.equal(changedSlots.some(o=>o.wall_start==='2027-01-12T16:30:00'),false)
    assert.deepEqual(JSON.parse(sql(`BEGIN; UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,policies,0,values,pauseSlot}','"Release the slot"'); ${held()} ROLLBACK;`)),[])
    assert.throws(()=>sql(`BEGIN; UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,policies}','[]'); ${held()} ROLLBACK;`))
    assert.throws(()=>sql(held('2026-12-01','2040-01-01')))
    const wrapped=JSON.parse(sql(`SELECT native_enrollment_inputs('${id(1)}','${id(2)}','supabase');`))
    assert.ok(Array.isArray(wrapped.held_slots));assert.ok(wrapped.held_slots.length)
    assert.throws(()=>sql(`SELECT native_enrollment_inputs('${id(1)}','${id(99)}','supabase');`))
    for(const role of ['anon','authenticated','service_role']) {
      assert.throws(()=>sql(`SET ROLE ${role}; ${held()}`))
      assert.throws(()=>sql(`SET ROLE ${role}; SELECT native_enrollment_inputs('${id(1)}','${id(2)}','supabase');`))
    }
    assert.equal(freezeState(),afterFreeze,'Availability reads do not alter lessons, holds, receipts or audits')
    console.log('PASS held availability projection: future slots, return boundaries, manual exceptions, effective segments, cancellation, Hold/Release policy, tenant isolation, bounded horizon, owner-checked wrapper fixture and runtime ACL denial; no lesson writes.')
  } finally { if (created) run(['rm', '--force', name]) }
})().catch(error => { console.error(error); process.exitCode = 1 })