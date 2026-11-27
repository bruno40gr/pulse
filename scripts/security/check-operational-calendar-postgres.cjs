/* eslint-disable @typescript-eslint/no-require-imports -- Disposable network-isolated synthetic PostgreSQL rehearsal. */
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-calendar-corrections-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const patch = changes => ({ effective_from: '2026-12-09', weekday: 3, lesson_time: '17:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One', ...changes })
const occurrence = changes => ({ occurrence_id: id(30), wall_start: '2026-12-02T14:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One', status: 'confirmed', ...changes })
const call = (revision, scope, value, options = {}) => `SELECT public.correct_operational_calendar('${options.tenant || id(1)}','${options.actor || id(2)}',${quote(options.auth || 'supabase')},'${options.series || id(10)}',${revision},${quote(options.reason ?? 'Synthetic schedule correction')},${quote(scope)},${quote(JSON.stringify(value))}::jsonb);`
const image = () => sql(`SELECT public.operational_calendar_image('${id(10)}');`)
let checks = 0
const denied = (statement, message) => {
  const before = sql(`SELECT jsonb_build_object('image',public.operational_calendar_image('${id(10)}'),'revision',(SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}'),'audit',(SELECT count(*) FROM public.operational_calendar_changes));`)
  assert.throws(() => sql(statement), error => String(error.stderr).includes(message))
  assert.equal(sql(`SELECT jsonb_build_object('image',public.operational_calendar_image('${id(10)}'),'revision',(SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}'),'audit',(SELECT count(*) FROM public.operational_calendar_changes));`), before, 'Rejected operation must be atomic')
  checks++
}
let created = false
try {
  run(['run', '--detach', '--rm', '--name', name, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17']); created = true
  let ready = false
  for (let n = 0; n < 100; n++) {
    try { run(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); ready = true; break } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) }
  }
  assert.ok(ready, 'Final TCP listener must be ready')
  sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.tenants(id uuid PRIMARY KEY);
    CREATE TABLE public.roles(id uuid PRIMARY KEY, tenant_id uuid, key text);
    CREATE TABLE public.tenant_memberships(id uuid PRIMARY KEY, tenant_id uuid, role_id uuid, status text, legacy_access_enabled boolean);
    CREATE TABLE public.people(id uuid PRIMARY KEY, tenant_id uuid, custom_fields jsonb);
    CREATE TABLE public.students(id uuid PRIMARY KEY, tenant_id uuid, person_id uuid);
    CREATE TABLE public.instructors(id uuid PRIMARY KEY, tenant_id uuid, person_id uuid);
    CREATE TABLE public.enrollments(id uuid PRIMARY KEY, tenant_id uuid, student_id uuid, status text, custom_fields jsonb);
    INSERT INTO public.tenants VALUES('${id(1)}'),('${id(99)}');
    INSERT INTO public.roles VALUES('${id(3)}','${id(1)}','owner');
    INSERT INTO public.tenant_memberships VALUES('${id(2)}','${id(1)}','${id(3)}','active',true);
    INSERT INTO public.people VALUES('${id(4)}','${id(1)}','{}'),('${id(5)}','${id(1)}','{"external_id":"synthetic-client"}');
    INSERT INTO public.students VALUES('${id(6)}','${id(1)}','${id(5)}');
    INSERT INTO public.instructors VALUES('${id(7)}','${id(1)}','${id(4)}');
    INSERT INTO public.enrollments VALUES('${id(8)}','${id(1)}','${id(6)}','active',
      '{"status":"active","subscription_id":"synthetic-subscription","source_client_id":"synthetic-client","source_staff_id":"synthetic-staff"}');`)
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611240002_operational_calendar_corrections.sql'), 'utf8'))
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611140001_academy_workspace.sql'), 'utf8'))
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611240003_operational_calendar_preview.sql'), 'utf8'))
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611240004_operational_calendar_gateway.sql'), 'utf8'))
  sql(`INSERT INTO public.operational_calendar_series VALUES('${id(10)}','${id(1)}','${id(8)}','${id(6)}',
    'synthetic-subscription','synthetic-client','synthetic-staff','{"original_slot":"Wednesday 17:00","source_hash":"synthetic"}',
    '${'a'.repeat(64)}','America/Los_Angeles','2026-12-01','2026-12-31',0);
    INSERT INTO public.operational_calendar_segments VALUES('${id(10)}','2026-12-01',3,'17:00',30,'${id(4)}','School','One');
    INSERT INTO public.operational_calendar_occurrences(id,tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room,is_exception,source_evidence)
    VALUES('${id(30)}','${id(1)}','${id(10)}','2026-12-02','2026-12-02 17:00',30,'${id(4)}','School','One',false,'{}'),
    ('${id(31)}','${id(1)}','${id(10)}','2026-12-09','2026-12-10 14:00',30,'${id(4)}','School','One',true,'{"source_occurrence_key":"synthetic-exception"}'),
    ('${id(32)}','${id(1)}','${id(10)}','2026-12-16','2026-12-16 17:00',30,'${id(4)}','School','One',false,'{}');`)
  const original = image()
  const source = sql(`SELECT source_evidence FROM public.operational_calendar_series;`)
  const readSeries = `SELECT public.operational_calendar_gateway('${id(1)}','${id(2)}','supabase','read','${id(10)}');`
  assert.equal(JSON.parse(sql(readSeries)).id, id(10))
  // Reproduce BandOS removal and independently stale source mappings. Each
  // denied read must leave schedule history, revision and audit untouched.
  const readDenials = [
    `UPDATE public.enrollments SET status='ended' WHERE id='${id(8)}';`,
    `UPDATE public.enrollments SET custom_fields=custom_fields || '{"status":"ended","ended_source":"removed from band"}' WHERE id='${id(8)}';`,
    `UPDATE public.enrollments SET status=NULL WHERE id='${id(8)}';`,
    ...['status', 'subscription_id', 'source_client_id', 'source_staff_id'].map(key =>
      `UPDATE public.enrollments SET custom_fields=custom_fields - '${key}' WHERE id='${id(8)}';`),
    `UPDATE public.students SET tenant_id='${id(99)}' WHERE id='${id(6)}';`,
    `UPDATE public.people SET custom_fields='{"external_id":"changed"}' WHERE id='${id(5)}';`,
    `INSERT INTO public.enrollments SELECT '${id(88)}',tenant_id,student_id,status,custom_fields FROM public.enrollments WHERE id='${id(8)}';`,
    `INSERT INTO public.people VALUES('${id(89)}','${id(1)}','{"external_id":"synthetic-client"}');`,
  ]
  for (const mutation of readDenials) {
    denied(`BEGIN; ${mutation} ${readSeries} ROLLBACK;`, 'Source ownership or active lifecycle requires review')
    assert.equal(JSON.parse(sql(readSeries)).id, id(10), 'Rollback restores readable active source')
  }
  console.log(`PASS: ${readDenials.length} source/lifecycle read denials preserve stored history`)
  // Cancellation is a calendar-only operation. Actual moved starts, not their
  // original recurrence keys, determine which side of the boundary they occupy.
  const endPatch = { cancel_from: '2026-12-09T17:00:00' }
  const endCall = call(0, 'end_schedule', endPatch)
  const endPreviewCall = endCall.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')
  const lifecycleRead = readSeries.replace("'read'", "'review_lifecycle'")
  sql(`BEGIN;
    UPDATE public.enrollments SET status='ended', custom_fields=custom_fields || '{"status":"ended","ended_source":"removed from band"}' WHERE id='${id(8)}';
    UPDATE public.operational_calendar_occurrences SET wall_start='2026-12-08 14:00',is_exception=true WHERE id='${id(32)}';
    INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room,status,is_exception)
      VALUES('${id(1)}','${id(10)}','2026-12-23','2026-12-09 17:00',30,'${id(4)}','School','One','confirmed',true),
      ('${id(1)}','${id(10)}','2026-12-30','2026-12-30 17:00',30,'${id(4)}','School','One','cancelled',false);
    DO $test$ DECLARE preview jsonb; result jsonb; old_image jsonb; receipt uuid; BEGIN
      old_image := public.operational_calendar_image('${id(10)}');
      preview := public.preview_operational_calendar_correction('${id(1)}','${id(2)}','supabase','${id(10)}',0,'Band removal reviewed','end_schedule','${JSON.stringify(endPatch)}');
      IF public.operational_calendar_image('${id(10)}') IS DISTINCT FROM old_image THEN RAISE EXCEPTION 'Preview mutated history'; END IF;
      IF preview->'after'->>'cancel_from' <> '2026-12-09T17:00:00' THEN RAISE EXCEPTION 'Missing cancellation boundary'; END IF;
      result := public.apply_operational_calendar_correction('${id(1)}','${id(2)}','supabase','${id(10)}',0,'Band removal reviewed','end_schedule','${JSON.stringify(endPatch)}',preview->>'fingerprint');
      receipt := (result->>'change_id')::uuid;
      IF (SELECT count(*) FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}' AND status='confirmed') <> 2 THEN RAISE EXCEPTION 'Wrong actual-start boundary'; END IF;
      IF (SELECT count(*) FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}' AND status='cancelled') <> 3 THEN RAISE EXCEPTION 'Exceptions or prior cancellations lost'; END IF;
      IF (SELECT status FROM public.enrollments WHERE id='${id(8)}') <> 'ended' THEN RAISE EXCEPTION 'Enrollment lifecycle mutated'; END IF;
      BEGIN
        PERFORM public.correct_operational_calendar('${id(1)}','${id(2)}','supabase','${id(10)}',1,'Unsafe restore','reversal',jsonb_build_object('change_id',receipt));
        RAISE EXCEPTION 'Ended source reversal accepted';
      EXCEPTION WHEN SQLSTATE 'P0001' THEN
        IF SQLERRM <> 'Source ownership or active lifecycle requires review' THEN RAISE; END IF;
      END;
      UPDATE public.enrollments SET status='active',custom_fields=custom_fields || '{"status":"active"}' WHERE id='${id(8)}';
      BEGIN
        PERFORM public.correct_operational_calendar('${id(1)}','${id(2)}','supabase','${id(10)}',1,'Unsafe regeneration','series_from_date','${JSON.stringify(patch())}');
        RAISE EXCEPTION 'Cancelled series regenerated';
      EXCEPTION WHEN SQLSTATE 'P0001' THEN
        IF SQLERRM <> 'Ended schedule requires reviewed reversal' THEN RAISE; END IF;
      END;
      PERFORM public.correct_operational_calendar('${id(1)}','${id(2)}','supabase','${id(10)}',1,'Reviewed active restore','reversal',jsonb_build_object('change_id',receipt));
      IF public.operational_calendar_image('${id(10)}') IS DISTINCT FROM old_image THEN RAISE EXCEPTION 'Reversal did not preserve exact history'; END IF;
    END $test$;
    ROLLBACK;`)
  assert.equal(image(), original, 'Cancellation rehearsal leaves baseline unchanged')
  denied(`BEGIN; UPDATE public.enrollments SET status='ended',custom_fields=custom_fields || '{"status":"ended"}' WHERE id='${id(8)}'; ${readSeries} ROLLBACK;`, 'Source ownership or active lifecycle requires review')
  assert.equal(JSON.parse(sql(`BEGIN; UPDATE public.enrollments SET status='ended',custom_fields=custom_fields || '{"status":"ended"}' WHERE id='${id(8)}'; ${lifecycleRead} ROLLBACK;`)).lifecycle_review, true)
  for (const value of ['', '2026-02-30T17:00:00', '2026-12-09T17:00:00Z', '2026-11-30T17:00:00']) {
    assert.throws(() => sql(call(0, 'end_schedule', { cancel_from: value })))
    assert.equal(image(), original)
  }
  // Approval goes stale even when only enrollment evidence changes.
  const approvedEnd = JSON.parse(sql(endPreviewCall))
  denied(`BEGIN; UPDATE public.enrollments SET custom_fields=custom_fields || '{"review_note":"changed"}' WHERE id='${id(8)}'; ${endCall.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(approvedEnd.fingerprint)});`)} ROLLBACK;`, 'Calendar preview changed; review again')
  for (const boundary of ['2026-03-08T02:30:00', '2026-11-01T01:30:00']) {
    denied(`BEGIN; UPDATE public.operational_calendar_series SET starts_on='2026-03-01',through_date='2027-02-28' WHERE id='${id(10)}'; ${call(0, 'end_schedule', { cancel_from: boundary })} ROLLBACK;`, 'Ambiguous or nonexistent calendar wall time')
  }
  denied(`BEGIN; ${endCall} ${call(1, 'occurrence', occurrence())} ROLLBACK;`, 'Ended schedule requires reviewed reversal')
  // A new conflicting reservation must block restoring cancelled lessons.
  denied(`BEGIN; ${endCall}
    INSERT INTO public.operational_calendar_series SELECT '${id(12)}',tenant_id,enrollment_id,student_id,'synthetic-conflict',source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date,0,NULL FROM public.operational_calendar_series WHERE id='${id(10)}';
    INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room) VALUES('${id(1)}','${id(12)}','2026-12-10','2026-12-10 14:00',30,'${id(4)}','School','One');
    SELECT public.correct_operational_calendar('${id(1)}','${id(2)}','supabase','${id(10)}',1,'Conflicting restore','reversal',jsonb_build_object('change_id',(SELECT id FROM public.operational_calendar_changes WHERE series_id='${id(10)}' AND after_revision=1))); ROLLBACK;`, 'Calendar resource overlap')
  console.log('PASS: cancellation preview/apply, actual-start exceptions, prior cancellations, ended-source review, active-only reversal, regeneration guard and source-evidence staleness')
  // Every case exercises rollback-only preview, fingerprint-checked apply and
  // audited reversal in one connection. Setup and all resulting writes roll back.
  const weeklyCases = [
    { name: 'retained Wednesday consumes Thursday effective week', effective: '2026-12-03', weekday: 4, dates: ['2026-12-02'] },
    { name: 'same-day change replaces Wednesday with Thursday', effective: '2026-12-02', weekday: 4, dates: ['2026-12-03'] },
    { name: 'change before Wednesday replaces it with Thursday', effective: '2026-12-01', weekday: 4, dates: ['2026-12-03'] },
    { name: 'same-weekday edit updates rather than suppresses occurrence', effective: '2026-12-02', weekday: 3, dates: ['2026-12-02'], wall: '2026-12-02T16:00:00' },
    { name: 'earlier weekday does not backfill before effective date', effective: '2026-12-03', weekday: 2, dates: ['2026-12-02'] },
    { name: 'Saturday retained occurrence consumes its week', effective: '2026-12-05', weekday: 6, dates: ['2026-12-02'] },
    { name: 'Sunday starts a new commitment week', effective: '2026-12-06', weekday: 0, dates: ['2026-12-06'], week: '2026-12-06', setup: `DELETE FROM public.operational_calendar_occurrences WHERE id='${id(31)}';` },
    { name: 'cancelled exception still consumes original week', effective: '2026-12-03', weekday: 4, dates: ['2026-12-02'], setup: `UPDATE public.operational_calendar_occurrences SET status='cancelled',is_exception=true WHERE id='${id(30)}';` },
    { name: 'moved exception consumes original week not destination week', effective: '2026-12-03', weekday: 4, dates: ['2026-12-02'], destinationWeek: true, setup: `UPDATE public.operational_calendar_occurrences SET wall_start='2026-12-08 14:00',is_exception=true WHERE id='${id(30)}'; DELETE FROM public.operational_calendar_occurrences WHERE id='${id(31)}';` },
  ]
  for (const scenario of weeklyCases) {
    const correction = patch({ effective_from: scenario.effective, weekday: scenario.weekday, lesson_time: '16:00:00' })
    const args = `'${id(1)}','${id(2)}','supabase','${id(10)}',0,'Synthetic weekly boundary','series_from_date',${quote(JSON.stringify(correction))}::jsonb`
    const week = scenario.week || '2026-11-29'
    assert.equal(sql(`BEGIN; ${scenario.setup || ''}
      DO $$ DECLARE before_state jsonb; preview jsonb; applied jsonb; dates jsonb; BEGIN
        before_state := public.operational_calendar_image('${id(10)}');
        preview := public.preview_operational_calendar_correction(${args});
        IF public.operational_calendar_image('${id(10)}') IS DISTINCT FROM before_state
          OR (SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}') <> 0
          OR EXISTS(SELECT 1 FROM public.operational_calendar_changes)
        THEN RAISE EXCEPTION 'Boundary preview persisted changes'; END IF;
        applied := public.apply_operational_calendar_correction(${args},preview->>'fingerprint');
        IF EXISTS(SELECT 1 FROM jsonb_array_elements(before_state->'occurrences') retained
          WHERE ((retained->>'is_exception')::boolean OR (retained->>'original_date')::date < '${scenario.effective}'::date)
            AND NOT ((public.operational_calendar_image('${id(10)}')->'occurrences') @> jsonb_build_array(retained)))
        THEN RAISE EXCEPTION 'Retained occurrence identity, state or evidence changed'; END IF;
        SELECT coalesce(jsonb_agg(original_date ORDER BY original_date),'[]'::jsonb) INTO dates
          FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}'
            AND original_date >= '${week}'::date AND original_date < '${week}'::date + 7;
        IF dates IS DISTINCT FROM ${quote(JSON.stringify(scenario.dates))}::jsonb
        THEN RAISE EXCEPTION 'Unexpected boundary dates: %',dates; END IF;
        IF ${scenario.wall ? `NOT EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE id='${id(30)}' AND wall_start=${quote(scenario.wall)}::timestamp)` : 'false'}
        THEN RAISE EXCEPTION 'Same-date occurrence was not updated in place'; END IF;
        IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}'
          GROUP BY original_date - extract(dow FROM original_date)::integer HAVING count(*) > 1)
        THEN RAISE EXCEPTION 'Duplicate original-week commitment'; END IF;
        IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}'
          AND original_date > '2026-12-12' AND extract(dow FROM original_date)=${scenario.weekday}
          AND wall_start::time='16:00' AND NOT is_exception)
        THEN RAISE EXCEPTION 'Later weeks did not regenerate'; END IF;
        IF ${scenario.destinationWeek ? `NOT EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}' AND original_date='2026-12-10' AND NOT is_exception)` : 'false'}
        THEN RAISE EXCEPTION 'Exception destination week incorrectly consumed'; END IF;
        PERFORM public.correct_operational_calendar('${id(1)}','${id(2)}','supabase','${id(10)}',1,
          'Synthetic boundary reversal','reversal',jsonb_build_object('change_id',applied->>'change_id'));
        IF public.operational_calendar_image('${id(10)}') IS DISTINCT FROM before_state
          OR (SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}') <> 2
          OR (SELECT count(*) FROM public.operational_calendar_changes) <> 2
        THEN RAISE EXCEPTION 'Boundary reversal failed to restore exact image with audit'; END IF;
      END $$; SELECT true; ROLLBACK;`), 't', scenario.name)
    assert.equal(image(), original, `${scenario.name}: fixture restored`)
  }
  const gateway = (action, options = {}) => `SELECT public.operational_calendar_gateway('${options.tenant || id(1)}','${options.actor || id(2)}','supabase',${quote(action)},'${id(10)}',0,'Synthetic gateway review','occurrence',${quote(JSON.stringify(occurrence()))}::jsonb,${quote(options.fingerprint || '')});`
  assert.equal(JSON.parse(sql(`SET ROLE service_role; ${gateway('list')}`)).length, 1)
  assert.equal(JSON.parse(sql(`SET ROLE service_role; ${gateway('read')}`)).id, id(10))
  const gatewayPreview = JSON.parse(sql(`SET ROLE service_role; ${gateway('preview')}`))
  assert.equal(image(), original, 'Service gateway preview leaves data unchanged')
  sql(`BEGIN; SET LOCAL ROLE service_role; ${gateway('apply', { fingerprint: gatewayPreview.fingerprint })} ROLLBACK;`)
  denied(`SET ROLE service_role; ${gateway('list', { tenant: id(99) })}`, 'authorization')
  denied(`SET ROLE service_role; ${gateway('read', { actor: id(99) })}`, 'authorization')
  denied(`SET ROLE service_role; ${gateway('erase')}`, 'Explicit calendar action')
  for (const role of ['anon','authenticated']) denied(`SET ROLE ${role}; ${gateway('list')}`, 'permission denied')
  assert.equal(sql(`SELECT public.operational_calendar_unique_instant('2026-12-02 14:00','America/Los_Angeles') = '2026-12-02 22:00Z';`), 't')
  denied(`SELECT public.operational_calendar_unique_instant('2026-03-08 02:30','America/Los_Angeles');`, 'nonexistent')
  denied(`SELECT public.operational_calendar_unique_instant('2026-11-01 01:30','America/Los_Angeles');`, 'Ambiguous')
  const previewCall = call(0, 'series_from_date', patch({ weekday: 4, lesson_time: '16:00:00' })).replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')
  const previewOne = JSON.parse(sql(previewCall))
  const previewTwo = JSON.parse(sql(previewCall))
  assert.equal(previewOne.fingerprint, previewTwo.fingerprint, 'Generated UUIDs must not make repeated previews unstable')
  assert.equal(image(), original, 'Preview rolls back every schedule mutation')
  assert.equal(sql('SELECT count(*) FROM public.operational_calendar_changes;'), '0', 'Preview leaves no audit receipt')
  assert.equal(sql(`SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}';`), '0')
  const applyPreview = fingerprint => call(0, 'series_from_date', patch({ weekday: 4, lesson_time: '16:00:00' }))
    .replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(fingerprint)});`)
  denied(applyPreview('b'.repeat(64)), 'preview changed')
  sql(`UPDATE public.operational_calendar_series SET source_evidence=source_evidence || '{"maintenance_note":"synthetic changed evidence"}' WHERE id='${id(10)}';`)
  denied(applyPreview(previewOne.fingerprint), 'preview changed')
  sql(`UPDATE public.operational_calendar_series SET source_evidence=source_evidence - 'maintenance_note' WHERE id='${id(10)}';`)
  sql(`BEGIN; ${applyPreview(previewOne.fingerprint)} ROLLBACK;`)
  assert.equal(image(), original, 'Rehearsed apply can be transactionally rolled back')
  for (const role of ['anon', 'authenticated', 'service_role']) {
    denied(`SET ROLE ${role}; ${call(0, 'occurrence', occurrence())}`, 'permission denied')
    denied(`SET ROLE ${role}; SELECT * FROM public.operational_calendar_series;`, 'permission denied')
    denied(`SET ROLE ${role}; DELETE FROM public.operational_calendar_changes;`, 'permission denied')
    denied(`SET ROLE ${role}; ${previewCall}`, 'permission denied')
    denied(`SET ROLE ${role}; ${applyPreview(previewOne.fingerprint)}`, 'permission denied')
    denied(`SET ROLE ${role}; SELECT public.read_operational_calendar_series('${id(1)}','${id(2)}','supabase','${id(10)}');`, 'permission denied')
  }
  denied(call(0, 'occurrence', occurrence(), { tenant: id(99) }), 'authorization')
  denied(call(0, 'occurrence', occurrence(), { series: id(99) }), 'unavailable')
  denied(call(0, 'occurrence', occurrence(), { actor: id(99) }), 'authorization')
  denied(call(0, 'occurrence', occurrence(), { auth: 'forged' }), 'authorization')
  denied(call(0, 'occurrence', occurrence(), { reason: ' ' }), 'Invalid correction')
  denied(previewCall.replace(id(2), id(99)), 'authorization')
  denied(`SELECT public.read_operational_calendar_series('${id(99)}','${id(2)}','supabase','${id(10)}');`, 'authorization')
  for (const [mutation, restore, message] of [
    ["UPDATE public.roles SET key='admin';", "UPDATE public.roles SET key='owner';", 'authorization'],
    ["UPDATE public.tenant_memberships SET status='suspended';", "UPDATE public.tenant_memberships SET status='active';", 'authorization'],
    ["UPDATE public.enrollments SET status='pending';", "UPDATE public.enrollments SET status='active';", 'ownership'],
    [`UPDATE public.students SET tenant_id='${id(99)}';`, `UPDATE public.students SET tenant_id='${id(1)}';`, 'ownership'],
    ["UPDATE public.people SET custom_fields='{}' WHERE custom_fields ? 'external_id';", `UPDATE public.people SET custom_fields='{"external_id":"synthetic-client"}' WHERE id='${id(5)}';`, 'ownership'],
    [`UPDATE public.people SET custom_fields='{"staff_status":"inactive"}' WHERE id='${id(4)}';`, `UPDATE public.people SET custom_fields='{}' WHERE id='${id(4)}';`, 'Teacher'],
  ]) { sql(mutation); denied(call(0, 'occurrence', occurrence()), message); sql(restore) }
  denied(call(0, 'occurrence', occurrence({ occurrence_id: id(99) })), 'unavailable')
  denied(call(0, 'occurrence', occurrence({ wall_start: '2027-01-01T14:00:00' })), 'horizon')
  denied(call(0, 'occurrence', occurrence({ wall_start: '2026-12-02T14:00:00Z' })), 'wall occurrence')
  denied(call(0, 'series_from_date', patch({ effective_from: '2026-12-09', lesson_time: '23:45:00' })), 'check constraint')
  denied(call(0, 'series_from_date', patch({ effective_from: '2027-01-01' })), 'Effective date')
  denied(call(0, 'series_from_date', patch({ billing: 'must not be accepted' })), 'fields')
  denied(`BEGIN ISOLATION LEVEL REPEATABLE READ; ${call(0, 'occurrence', occurrence())}`, 'read committed')
  const moved = JSON.parse(sql(call(0, 'occurrence', occurrence())))
  assert.equal(moved.revision, 1)
  assert.equal(sql(`SELECT wall_start='2026-12-02 14:00' AND is_exception FROM public.operational_calendar_occurrences WHERE id='${id(30)}';`), 't')
  assert.equal(sql(`SELECT lesson_time='17:00' FROM public.operational_calendar_segments;`), 't', 'Move must not change series')
  denied(call(0, 'occurrence', occurrence()), 'Stale')
  const series = JSON.parse(sql(call(1, 'series_from_date', patch({ weekday: 4, lesson_time: '16:00:00' }))))
  assert.equal(series.revision, 2)
  assert.equal(sql(`SELECT wall_start='2026-12-10 14:00' AND source_evidence->>'source_occurrence_key'='synthetic-exception' FROM public.operational_calendar_occurrences WHERE id='${id(31)}';`), 't', 'Existing exception and evidence survive weekday change')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_occurrences WHERE original_date BETWEEN '2026-12-06' AND '2026-12-12';`), '1', 'Weekday change must not create another lesson beside a preserved exception')
  assert.equal(sql(`SELECT wall_start='2026-12-02 14:00' FROM public.operational_calendar_occurrences WHERE id='${id(30)}';`), 't', 'Past occurrence untouched')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_occurrences WHERE original_date='2026-12-16';`), '0')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_occurrences WHERE original_date='2026-12-17' AND wall_start='2026-12-17 16:00' AND status='confirmed';`), '1')
  denied(call(2, 'reversal', { change_id: moved.change_id }), 'later edits')
  const reversed = JSON.parse(sql(call(2, 'reversal', { change_id: series.change_id })))
  assert.equal(reversed.revision, 3)
  denied(call(3, 'reversal', { change_id: series.change_id }), 'later edits')
  assert.equal(sql(call(3, 'reversal', { change_id: reversed.change_id })).includes('"revision": 4'), true, 'Reversals are audited and themselves reversible')
  // Restore the original through audited head-only reversals, never bypass revision checks.
  const head = sql(`SELECT id FROM public.operational_calendar_changes WHERE after_revision=4;`)
  sql(call(4, 'reversal', { change_id: head }))
  const cancelled = JSON.parse(sql(call(5, 'occurrence', occurrence({ status: 'cancelled' }))))
  assert.equal(sql(`SELECT status FROM public.operational_calendar_occurrences WHERE id='${id(30)}';`), 'cancelled')
  sql(call(6, 'reversal', { change_id: cancelled.change_id }))
  assert.equal(sql(`SELECT source_evidence FROM public.operational_calendar_series;`), source)
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_changes WHERE actor_membership_id='${id(2)}' AND reason='Synthetic schedule correction' AND before_image <> after_image AND changed_at IS NOT NULL;`), '7')
  // Another operational series blocks student, teacher and room conflicts.
  sql(`INSERT INTO public.operational_calendar_series SELECT '${id(11)}', tenant_id, enrollment_id, student_id,
    'synthetic-other-subscription', source_client_id, source_staff_id, source_evidence, proposal_sha256, timezone, starts_on, through_date, 0
    FROM public.operational_calendar_series WHERE id='${id(10)}';
    INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    VALUES('${id(1)}','${id(11)}','2026-12-02','2026-12-02 15:00',30,'${id(4)}','School','One');`)
  denied(call(7, 'occurrence', occurrence({ wall_start: '2026-12-02T15:00:00' })), 'overlap')
  denied(call(7, 'occurrence', occurrence({ wall_start: '2026-12-02T15:15:00' })), 'overlap')
  sql(call(7, 'occurrence', occurrence({ wall_start: '2026-12-02T15:30:00' })))
  sql(`INSERT INTO public.operational_calendar_segments VALUES('${id(10)}','2026-12-20',3,'17:00',30,'${id(4)}','School','One');`)
  denied(call(8, 'series_from_date', patch({ effective_from: '2026-12-01', weekday: 3, lesson_time: '15:00:00' })), 'later scheduled change')
  sql(`DELETE FROM public.operational_calendar_segments WHERE series_id='${id(10)}' AND effective_from='2026-12-20';`)
  sql(`UPDATE public.operational_calendar_series SET timezone='UTC' WHERE id='${id(11)}';`)
  denied(call(8, 'occurrence', occurrence({ wall_start: '2026-12-02T16:00:00' })), 'Mixed school timezones')
  sql(`UPDATE public.operational_calendar_series SET timezone='America/Los_Angeles' WHERE id='${id(11)}';`)
  sql(`UPDATE public.tenant_memberships SET legacy_access_enabled=false;`)
  denied(call(8, 'occurrence', occurrence(), { auth: 'legacy' }), 'authorization')
  sql(`UPDATE public.tenant_memberships SET legacy_access_enabled=true;`)
  sql(`CREATE FUNCTION public.reject_calendar_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;
    CREATE TRIGGER reject_calendar_audit BEFORE INSERT ON public.operational_calendar_changes FOR EACH ROW EXECUTE FUNCTION public.reject_calendar_audit();`)
  denied(call(8, 'occurrence', occurrence({ wall_start: '2026-12-02T16:00:00' })), 'synthetic audit failure')
  sql(`DROP TRIGGER reject_calendar_audit ON public.operational_calendar_changes;`)
  assert.notEqual(image(), original)
  assert.equal(sql(`SELECT count(*) FROM public.enrollments WHERE status='active' AND custom_fields->>'status'='active';`), '1', 'No subscription lifecycle mutation')
  const racingCorrection = call(8, 'occurrence', occurrence({ wall_start: '2026-12-02T16:30:00' }))
  const racingPreview = JSON.parse(sql(racingCorrection.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')))
  const racingApply = racingCorrection.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(')
    .replace(/\);$/, `,${quote(racingPreview.fingerprint)});`)
  // Separate database clients race the same approved revision. No shared JS mocks.
  const race = statement => JSON.parse(execFileSync(process.execPath, ['-e', `
    const { execFile } = require('node:child_process');
    const [name, statement] = process.argv.slice(1);
    const attempt = () => new Promise(resolve => {
      const child = execFile('docker', ['exec','-i',name,'psql','-X','-At','-U','postgres','-v','ON_ERROR_STOP=1'], { timeout: 45000 },
        (error, stdout, stderr) => resolve({ ok: !error, output: stdout, stale: stderr.includes('Stale calendar revision') }));
      child.stdin.end(statement);
    });
    Promise.all([attempt(), attempt()]).then(results => console.log(JSON.stringify(results)));
  `, name, statement], { encoding: 'utf8', timeout: 60000 }))
  const races = race(racingApply)
  assert.equal(races.filter(result => result.ok).length, 1, 'Only one racing apply succeeds')
  assert.equal(races.filter(result => !result.ok && result.stale).length, 1, 'Other racing apply sees stale revision')
  assert.equal(sql(`SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}';`), '9')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_changes WHERE series_id='${id(10)}' AND after_revision=9;`), '1', 'Exactly one audit receipt for the winning apply')
  const racingEnd = call(9, 'end_schedule', endPatch)
  const endApproval = JSON.parse(sql(racingEnd.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')))
  const endingRaces = race(racingEnd.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(endApproval.fingerprint)});`))
  assert.equal(endingRaces.filter(result => result.ok).length, 1, 'Only one cancellation apply succeeds')
  assert.equal(endingRaces.filter(result => !result.ok && result.stale).length, 1, 'Other cancellation apply sees stale revision')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_changes WHERE series_id='${id(10)}' AND after_revision=10 AND scope='end_schedule';`), '1', 'Exactly one cancellation receipt')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}' AND wall_start >= '2026-12-09 17:00' AND status='confirmed';`), '0', 'No future confirmed lessons after racing cancellation')
  console.log('PASS: two-client cancellation apply race has one winner and one audit receipt')
  // Apply the removal prerequisite after the standalone correction regressions:
  // its enrollment trigger intentionally prevents their unsafe ended fixtures.
  sql(`CREATE TABLE public.band_memberships(tenant_id uuid,person_id uuid,band_name text);
    ALTER TABLE public.enrollments ADD COLUMN service_type text, ADD COLUMN session_name text,
      ADD COLUMN instrument text, ADD COLUMN instructor_person_id uuid;
    INSERT INTO public.band_memberships VALUES('${id(1)}','${id(5)}','Synthetic band');
    UPDATE public.enrollments SET service_type='band',session_name='Synthetic band' WHERE id='${id(8)}';`)
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260001_band_calendar_removal.sql'), 'utf8'))
  const removal = (action, fingerprint = null, targets = [id(8)]) => `SELECT public.remove_band_member_with_calendar('${id(1)}','${id(2)}','supabase','${id(5)}','Synthetic band',${quote(action)},${fingerprint === null ? 'NULL' : quote(fingerprint)},ARRAY[${targets.map(quote).join(',')}]::uuid[]);`
  sql(`UPDATE public.operational_calendar_series SET cancel_from=NULL WHERE id='${id(10)}';`)
  const inspected = JSON.parse(sql(removal('inspect')))
  const blockedRemoval = JSON.parse(sql(removal('remove', inspected.fingerprint)))
  assert.equal(blockedRemoval.calendar_review_required, true)
  assert.equal(sql(`SELECT status FROM public.enrollments WHERE id='${id(8)}';`), 'active')
  assert.equal(sql('SELECT count(*) FROM public.band_memberships;'), '1')
  denied(`UPDATE public.enrollments SET status='ended' WHERE id='${id(8)}';`, 'Calendar cancellation review required')
  denied(`DELETE FROM public.band_memberships WHERE person_id='${id(5)}';`, 'Calendar cancellation review required')
  denied(removal('remove', '0'.repeat(64)), 'Band removal changed')
  denied(removal('remove', inspected.fingerprint, [id(99)]), 'targets require review')
  denied(`SET ROLE authenticated; ${removal('inspect')}`, 'permission denied')
  denied(removal('inspect').replace(`'${id(2)}'`, `'${id(99)}'`), 'owner authorization')
  // The fixture's conflict series shares this enrollment too: all linked series
  // must be resolved, not just the calendar selected in the UI.
  sql(`UPDATE public.operational_calendar_series SET cancel_from='2026-12-09 17:00' WHERE enrollment_id='${id(8)}';`)
  // An unexpected failing delete must roll back the preceding enrollment update.
  sql(`CREATE FUNCTION public.reject_band_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic removal failure'; END $$;
    CREATE TRIGGER reject_band_delete BEFORE DELETE ON public.band_memberships FOR EACH ROW EXECUTE FUNCTION public.reject_band_delete();`)
  denied(removal('remove', inspected.fingerprint), 'synthetic removal failure')
  assert.equal(sql(`SELECT status FROM public.enrollments WHERE id='${id(8)}';`), 'active')
  sql('DROP TRIGGER reject_band_delete ON public.band_memberships;')
  const removalRaces = race(removal('remove', inspected.fingerprint))
  assert.equal(removalRaces.filter(r => r.ok).length, 1, 'One membership removal wins')
  assert.equal(sql(`SELECT status FROM public.enrollments WHERE id='${id(8)}';`), 'ended')
  assert.equal(sql('SELECT count(*) FROM public.band_memberships;'), '0')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_occurrences WHERE series_id='${id(10)}' AND wall_start>='2026-12-09 17:00' AND status='confirmed';`), '0')
  console.log('PASS: BandOS removal blocks unresolved calendars, rejects stale/foreign requests, rolls back partial failure and has one concurrent winner')
  // Final safety checkpoint is intentionally applied AFTER historical positive
  // correction regressions. With the complete migration set those same moves
  // must now fail closed until verified resource policy is implemented.
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260002_operational_calendar_settings_gate.sql'), 'utf8'))
  sql(`UPDATE public.enrollments SET status='active',custom_fields=custom_fields || '{"status":"active"}' WHERE id='${id(8)}';
    UPDATE public.operational_calendar_series SET cancel_from=NULL WHERE enrollment_id='${id(8)}';`)
  const gateRevision = Number(sql(`SELECT revision FROM public.operational_calendar_series WHERE id='${id(10)}';`))
  const scheduling = call(gateRevision, 'occurrence', occurrence())
  denied(scheduling, 'Saved school settings required')
  const savedSchool = { snapshot: { data: { students: [], accounts: [], lessons: [] } }, setup: { school: [{ id: 'school', values: { timezone: 'America/Los_Angeles' } }], teachers: [], locations: [] } }
  const saveSchool = state => sql(`INSERT INTO public.academy_workspaces(tenant_id,revision,state) VALUES('${id(1)}',1,${quote(JSON.stringify(state))}::jsonb)
    ON CONFLICT(tenant_id) DO UPDATE SET state=excluded.state,revision=academy_workspaces.revision+1;`)
  const noSettingsEnd = call(gateRevision, 'end_schedule', { cancel_from: '2026-12-09T17:00:00' })
  const noSettingsApproval = JSON.parse(sql(noSettingsEnd.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')))
  assert.equal(noSettingsApproval.school_settings.revision, null)
  saveSchool(savedSchool)
  denied(noSettingsEnd.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(noSettingsApproval.fingerprint)});`), 'Calendar preview changed')
  for (const setup of [{}, { school: {} }, { school: [] }, { school: [{ values: { timezone: 'UTC' } }] }, { school: [{ values: { timezone: 'America/New_York' } }] }]) {
    saveSchool({ ...savedSchool, setup }); denied(scheduling, 'timezone requires verification')
  }
  saveSchool({ ...savedSchool, snapshot: { data: { demoSchool: true } } })
  denied(scheduling, 'Saved school settings required')
  saveSchool(savedSchool)
  denied(scheduling, 'School resource verification required')
  denied(scheduling.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction('), 'School resource verification required')
  const forgedReady = structuredClone(savedSchool)
  forgedReady.setup.booking_ready = true
  forgedReady.setup.teachers = [{ id: id(4), values: { name: 'Synthetic teacher', identity_verified: true, availability: '[{"day":2,"from":360,"to":1320}]' } }]
  saveSchool(forgedReady); denied(scheduling, 'School resource verification required')
  const gateHead = sql(`SELECT id FROM public.operational_calendar_changes WHERE series_id='${id(10)}' ORDER BY after_revision DESC LIMIT 1;`)
  denied(call(gateRevision, 'reversal', { change_id: gateHead }), 'School resource verification required')
  denied(`SET ROLE service_role; ${scheduling.replace('public.correct_operational_calendar(', 'public.correct_operational_calendar_before_settings_gate(')}`, 'permission denied')
  // Cancellation previews bind revision AND settings content without exposing it.
  const settingsEnd = call(gateRevision, 'end_schedule', { cancel_from: '2026-12-09T17:00:00' })
  const settingsPreview = () => JSON.parse(sql(settingsEnd.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')))
  const approval = settingsPreview()
  assert.equal(typeof approval.school_settings.revision, 'number')
  assert.equal(approval.school_settings.settings_sha256.length, 64)
  assert.equal(JSON.stringify(approval).includes('booking_ready'), false)
  const applySettingsEnd = fingerprint => settingsEnd.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(fingerprint)});`)
  sql(`UPDATE public.academy_workspaces SET revision=revision+1 WHERE tenant_id='${id(1)}';`)
  denied(applySettingsEnd(approval.fingerprint), 'Calendar preview changed')
  const revisionApproval = settingsPreview()
  sql(`UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup,school,0,values,timezone}','"America/New_York"') WHERE tenant_id='${id(1)}';`)
  denied(applySettingsEnd(revisionApproval.fingerprint), 'Calendar preview changed')
  // Cancellation still works with missing configuration; rollback preserves the
  // checkpoint so the final assertions can inspect its original history.
  sql(`BEGIN; DELETE FROM public.academy_workspaces WHERE tenant_id='${id(1)}';
    ${call(gateRevision, 'occurrence', occurrence({ status: 'cancelled' }))} ROLLBACK;`)
  sql(applySettingsEnd(settingsPreview().fingerprint))
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260003_operational_onboarding_policy.sql'), 'utf8'))
  const liveSetup = {
    school: [{ id: 'school', values: { timezone: 'America/Los_Angeles', level1: 'Owner foundation', level4: 'Owner mastery', catalogueSettings: JSON.stringify({ version: 1, enabledLevels: ['level1', 'level4'], materials: [{ id: 'owner-book', name: 'Owner lesson book', cost: '12.50', fileName: 'lesson.pdf', fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }], discounts: [{ id: 'owner-discount', name: 'Sibling discount', amount: '12.5', unit: '%', match: 'all', conditions: [{ id: 'family', field: 'familyStudents', comparison: 'gte', value: '2' }] }], discountPolicy: { combination: 'combine', order: 'fixed-first' } }) } }],
    locations: [{ id: 'location', values: { name: 'School' }, rooms: [{ id: 'room', name: 'One', capacity: '6', serviceIds: ['lesson'], calendarLocation: 'School', calendarRoom: 'One' }] }],
    teachers: [{ id: id(4), values: { name: 'Native instructor', availability: JSON.stringify(Array.from({ length: 7 }, (_, day) => ({ day, from: 360, to: 1320 }))) } }],
    services: [{ id: 'lesson', values: { name: 'Lesson', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1","level4"]', planIds: '["owner-plan"]' }, curriculum: { level4: ['owner-book'] } }], plans: [{ id: 'owner-plan', values: { name: 'Owner plan' } }], policies: [],
    calendarPolicy: [{ id: 'policy', values: { policy: JSON.stringify({ version: 1, capacity_unit: 'everyone', commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-31', series: [{ series_id: id(10), service_id: 'lesson', required_people: 6 }], blocks: [] }) } }],
  }
  const onboarding = (action, revision = null, setup = null) => `SELECT public.operational_onboarding_gateway('${id(1)}','${id(2)}','supabase',${quote(action)},${revision === null ? 'NULL' : revision},${setup === null ? 'NULL' : quote(JSON.stringify(setup)) + '::jsonb'});`
  const schoolBefore = JSON.parse(sql(onboarding('read')))
  const saved = JSON.parse(sql(onboarding('save', schoolBefore.revision, liveSetup)))
  assert.equal(saved.revision, schoolBefore.revision + 1)
  assert.deepEqual(JSON.parse(sql(onboarding('read'))).setup, liveSetup)
  assert.equal(JSON.parse(sql(onboarding('save', schoolBefore.revision, liveSetup))).conflict, true)
  denied(`SET ROLE authenticated; ${onboarding('read')}`, 'permission denied')
  denied(onboarding('read').replace(`'${id(2)}','supabase'`, `'${id(3)}','supabase'`), 'School owner authorization required')
  denied(`SELECT public.save_academy_workspace('${id(1)}','${id(2)}',${saved.revision},jsonb_set((SELECT state FROM public.academy_workspaces WHERE tenant_id='${id(1)}'),'{setup,locations,0,rooms,0,capacity}','"99"'));`, 'Use owner scheduling onboarding')
  denied(`SET ROLE service_role; SELECT public.save_academy_workspace_before_operational_policy('${id(1)}','${id(2)}',0,'{}');`, 'permission denied')
  const spoofedRoom = structuredClone(liveSetup); spoofedRoom.locations[0].rooms[0].calendarRoom = 'Another room'
  denied(onboarding('save', saved.revision, spoofedRoom), 'Existing resource binding requires separate identity migration')
  const foreignTeacher = structuredClone(liveSetup); foreignTeacher.teachers[0].id = id(99)
  denied(onboarding('save', saved.revision, foreignTeacher), 'Choose an active native instructor identity')
  const lastChange = JSON.parse(sql(`SELECT row_to_json(c) FROM public.operational_calendar_changes c WHERE series_id='${id(10)}' ORDER BY after_revision DESC LIMIT 1;`))
  const restore = call(lastChange.after_revision, 'reversal', { change_id: lastChange.id })
  const restorePreview = restore.replace('public.correct_operational_calendar(', 'public.preview_operational_calendar_correction(')
  const baseline = image()
  const accepted = JSON.parse(sql(restorePreview))
  assert.ok(accepted.after.occurrences.some(o => o.status === 'confirmed'))
  assert.equal(image(), baseline, 'Capacity-6 restoration preview leaves schedule unchanged')
  function policyDenial(mutate, message) {
    const changed = structuredClone(liveSetup); mutate(changed)
    const revision = JSON.parse(sql(onboarding('read'))).revision
    sql(onboarding('save', revision, changed))
    denied(restorePreview, message)
    assert.equal(image(), baseline, 'Policy denial leaves calendar and audit unchanged')
    sql(onboarding('save', revision + 1, liveSetup))
  }
  policyDenial(s => { s.locations[0].rooms[0].capacity = '5' }, 'Room capacity exceeded')
  policyDenial(s => { s.locations[0].rooms[0].capacity = '' }, 'Exact room capacity required')
  policyDenial(s => { s.locations[0].rooms[0].serviceIds = [] }, 'Room does not support this service')
  policyDenial(s => { s.teachers[0].values.availability = '[]' }, 'Outside teacher availability')
  policyDenial(s => { s.teachers[0].values.availabilityOverrides = JSON.stringify([{ date: '2026-12-02', blocks: [] }]) }, 'Outside teacher availability')
  policyDenial(s => { s.teachers[0].values.availabilityWeeks = JSON.stringify([{ week: '2026-11-30', blocks: [] }]) }, 'Outside teacher availability')
  policyDenial(s => { s.teachers[0].values.timeOff = JSON.stringify([{ id: 'leave', start: '2026-12-01', end: '2026-12-31', allDay: true }]) }, 'Teacher time off')
  policyDenial(s => { s.teachers[0].values.timeOff = JSON.stringify([{ id: 'partial-leave', start: '2026-12-01', end: '2026-12-31', allDay: false, from: 360, to: 1320 }]) }, 'Teacher time off')
  policyDenial(s => { const p = JSON.parse(s.calendarPolicy[0].values.policy); p.commitments_reviewed_through = '2026-12-01'; s.calendarPolicy[0].values.policy = JSON.stringify(p) }, 'Existing commitments must be reviewed')
  policyDenial(s => { const p = JSON.parse(s.calendarPolicy[0].values.policy); p.blocks = [{ id: 'outside', start: '2026-12-01T00:00:00', end: '2027-01-01T00:00:00', room_id: 'room', location_id: 'location' }]; s.calendarPolicy[0].values.policy = JSON.stringify(p) }, 'External reservation conflict')
  const currentApproval = JSON.parse(sql(restorePreview))
  sql(onboarding('save', JSON.parse(sql(onboarding('read'))).revision, liveSetup))
  denied(restore.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(currentApproval.fingerprint)});`), 'Calendar preview changed')
  const finalApproval = JSON.parse(sql(restorePreview))
  sql(restore.replace('public.correct_operational_calendar(', 'public.apply_operational_calendar_correction(').replace(/\);$/, `,${quote(finalApproval.fingerprint)});`))
  assert.notEqual(image(), baseline, 'Reviewed policy allows actual restoration')
  console.log('PASS: live owner onboarding save/read, revision conflicts, capacity boundary, services, native availability, weekly/date exceptions, time off, external reservations, horizon review, stale policy approvals and actual restoration')
  console.log('PASS: prior checkpoint blocks unverified scheduling; additive live policy allows reviewed reservations, keeps cancellation available and invalidates approval on settings revision/content changes')
  sql(readFileSync(resolve(__dirname, '../../supabase/migrations/202611260004_operational_calendar_provisioning.sql'), 'utf8'))
  sql(`UPDATE public.academy_workspaces SET state=jsonb_set(state,'{snapshot,data,demoSchool}','false') WHERE tenant_id='${id(1)}';
    UPDATE public.people SET custom_fields=custom_fields || '{"external_id":"synthetic-staff"}' WHERE id='${id(4)}';
    INSERT INTO public.enrollments(id,tenant_id,student_id,status,custom_fields,service_type,instructor_person_id) VALUES('${id(80)}','${id(1)}','${id(6)}','active','{"status":"active","subscription_id":"provision-sub","source_client_id":"synthetic-client","source_staff_id":"synthetic-staff"}','private','${id(4)}');`)
  const proposal = () => ({ enrollment_id: id(80), series_id: id(81), settings_revision: JSON.parse(sql(onboarding('read'))).revision, reason: 'Owner reviewed existing subscription', starts_on: '2026-12-01', through_date: '2026-12-31', weekday: 2, lesson_time: '10:00:00', duration_minutes: 30, teacher_person_id: id(4), location_id: 'location', room_id: 'room', service_id: 'lesson', required_people: 2 })
  const provision = (action, p, fingerprint = null, actor = id(2)) => `SELECT public.operational_calendar_provision_gateway('${id(1)}','${actor}','supabase','${id(5)}',${quote(action)},${quote(JSON.stringify(p))}::jsonb,${fingerprint === null ? 'NULL' : quote(fingerprint)});`
  const provisioningState = () => sql(`SELECT jsonb_build_object('workspace',(SELECT row_to_json(w) FROM public.academy_workspaces w WHERE tenant_id='${id(1)}'),'series',(SELECT count(*) FROM public.operational_calendar_series),'occurrences',(SELECT count(*) FROM public.operational_calendar_occurrences),'receipts',(SELECT count(*) FROM public.operational_calendar_provisions),'enrollment',(SELECT row_to_json(e) FROM public.enrollments e WHERE id='${id(80)}'));`)
  const provisionDenied = (statement, message) => { const before = provisioningState(); assert.throws(() => sql(statement), e => String(e.stderr).includes(message), message); assert.equal(provisioningState(), before, 'Denied provisioning is fully atomic'); checks++ }
  const initialProvisionState = provisioningState(), p = proposal(), approvalProvision = JSON.parse(sql(provision('preview', p)))
  assert.equal(provisioningState(), initialProvisionState, 'Preview rolls back schedule, policy revision and receipt')
  assert.equal(approvalProvision.series.occurrences.length, 5); assert.equal(approvalProvision.fingerprint.length, 64)
  assert.equal(approvalProvision.series.occurrences[0].id, undefined)
  provisionDenied(provision('apply', p, '0'.repeat(64)), 'Provisioning preview changed')
  provisionDenied(provision('preview', { ...p, required_people: 7 }), 'Room capacity exceeded')
  provisionDenied(provision('preview', { ...p, service_id: 'unknown' }), 'Review native session')
  provisionDenied(provision('preview', { ...p, room_id: 'unknown' }), 'Room identity requires owner review')
  provisionDenied(provision('preview', { ...p, lesson_time: '03:00:00' }), 'Outside teacher availability')
  provisionDenied(provision('preview', { ...p, starts_on: '2026-11-01', through_date: '2026-11-01', weekday: 0, lesson_time: '01:30:00' }), 'Ambiguous or nonexistent calendar wall time')
  provisionDenied(provision('preview', { ...p, starts_on: '2026-03-08', through_date: '2026-03-08', weekday: 0, lesson_time: '02:30:00' }), 'Ambiguous or nonexistent calendar wall time')
  provisionDenied(provision('preview', { ...p, through_date: '2027-01-05' }), 'Existing commitments must be reviewed')
  const occupied = JSON.parse(sql(`SELECT json_build_object('weekday',extract(dow FROM wall_start)::int,'lesson_time',to_char(wall_start,'HH24:MI:SS')) FROM public.operational_calendar_occurrences WHERE tenant_id='${id(1)}' AND status='confirmed' ORDER BY wall_start LIMIT 1;`))
  provisionDenied(provision('preview', { ...p, ...occupied }), 'Calendar resource overlap')
  provisionDenied(provision('preview', { ...p, status: 'active' }), 'Invalid provisioning proposal')
  provisionDenied(provision('preview', p, null, id(99)), 'School owner authorization required')
  provisionDenied(`BEGIN; UPDATE public.enrollments SET custom_fields=custom_fields || '{"source_staff_id":"wrong"}' WHERE id='${id(80)}'; ${provision('preview', p)} ROLLBACK;`, 'Assigned instructor source ownership')
  provisionDenied(`BEGIN; UPDATE public.enrollments SET status='ended' WHERE id='${id(80)}'; ${provision('preview', p)} ROLLBACK;`, 'Active private enrollment')
  provisionDenied(`BEGIN; UPDATE public.enrollments SET service_type='band' WHERE id='${id(80)}'; ${provision('preview', p)} ROLLBACK;`, 'Active private enrollment')
  provisionDenied(`BEGIN; INSERT INTO public.people VALUES('${id(85)}','${id(1)}','{"external_id":"synthetic-client"}'); ${provision('preview', p)} ROLLBACK;`, 'Source ownership requires review')
  provisionDenied(`BEGIN; UPDATE public.enrollments SET custom_fields=custom_fields || '{"note":"changed after preview"}' WHERE id='${id(80)}'; ${provision('apply', p, approvalProvision.fingerprint)} ROLLBACK;`, 'Provisioning preview changed')
  provisionDenied(`BEGIN; UPDATE public.academy_workspaces SET revision=revision+1 WHERE tenant_id='${id(1)}'; ${provision('apply', p, approvalProvision.fingerprint)} ROLLBACK;`, 'Stale school settings revision')
  provisionDenied(`SET ROLE service_role; SELECT public.provision_operational_calendar('${id(1)}','${id(2)}','supabase','${id(5)}','{}');`, 'permission denied')
  provisionDenied(`SET ROLE authenticated; ${provision('preview', p)}`, 'permission denied')
  provisionDenied(`BEGIN; UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,timeOff}',to_jsonb('[{"start":"2026-12-01","end":"2026-12-31","allDay":true}]'::text)) WHERE tenant_id='${id(1)}'; ${provision('preview', p)} ROLLBACK;`, 'Teacher time off')
  sql(`CREATE FUNCTION public.reject_provision_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic provision receipt failure'; END $$;
    CREATE TRIGGER reject_provision_receipt BEFORE INSERT ON public.operational_calendar_provisions FOR EACH ROW EXECUTE FUNCTION public.reject_provision_receipt();`)
  provisionDenied(provision('preview', p), 'synthetic provision receipt failure')
  sql('DROP TRIGGER reject_provision_receipt ON public.operational_calendar_provisions;')
  assert.equal(JSON.parse(sql(provision('preview', { ...p, required_people: 6 }))).series.occurrences.length, 5, 'Exact capacity boundary accepted')
  const appliedProvision = JSON.parse(sql(provision('apply', p, approvalProvision.fingerprint)))
  assert.equal(appliedProvision.series.id, id(81)); assert.equal(appliedProvision.series.revision, 0)
  assert.equal(appliedProvision.settings_revision, p.settings_revision + 1)
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_provisions WHERE series_id='${id(81)}';`), '1')
  assert.equal(sql(`SELECT status || ':' || (custom_fields->>'subscription_id') FROM public.enrollments WHERE id='${id(80)}';`), 'active:provision-sub')
  provisionDenied(provision('apply', p, approvalProvision.fingerprint), 'Stale school settings revision')
  provisionDenied(provision('preview', proposal()), 'Schedule already provisioned')
  // Independent PostgreSQL clients contend for a second verified subscription.
  sql(`INSERT INTO public.enrollments(id,tenant_id,student_id,status,custom_fields,service_type,instructor_person_id) SELECT '${id(82)}',tenant_id,student_id,status,jsonb_set(custom_fields,'{subscription_id}','"provision-race"'),service_type,instructor_person_id FROM public.enrollments WHERE id='${id(80)}';`)
  const racingProvision = { ...proposal(), enrollment_id: id(82), series_id: id(83), lesson_time: '11:00:00' }
  const racingApproval = JSON.parse(sql(provision('preview', racingProvision)))
  const provisionRaces = race(provision('apply', racingProvision, racingApproval.fingerprint))
  assert.equal(provisionRaces.filter(r => r.ok).length, 1, 'One provisioning race winner')
  assert.equal(provisionRaces.filter(r => !r.ok).length, 1, 'Other provisioning attempt fails')
  assert.equal(sql(`SELECT count(*) FROM public.operational_calendar_provisions WHERE series_id='${id(83)}';`), '1')
  console.log('PASS: two-client provisioning race has exactly one schedule/policy/audit winner')
  console.log('PASS: existing private subscription provisioning preview rollback, atomic creation/policy/receipt, source ownership, capacity/service/availability/horizon/conflicts, stale identity/settings, replay and private grants')
  console.log(`PASS: ${checks} atomic denial cases; ${weeklyCases.length} weekly boundary preview/apply/reversal cases; scoped moves/cancellation, effective-date weekday changes, confirmed defaults, preserved exceptions/evidence, authorization, horizon, audit, stale guards, reversal and resource overlaps. No production access.`)
} finally { if (created) run(['rm', '--force', name]) }