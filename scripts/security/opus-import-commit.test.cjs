/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic commit fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const BATCH = 'b1111111-1111-4111-8111-111111111111'
const ROW = 'r1111111-1111-4111-8111-111111111111'
const STUDENT = 's1111111-1111-4111-8111-111111111111'
const ENROLLMENT = 'e1111111-1111-4111-8111-111111111111'
const CLIENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function attendanceRow(patch = {}) {
  return {
    id: ROW, action: 'update_attendance', status: 'pending', issues: [],
    target_person_id: 'p1111111-1111-4111-8111-111111111111', target_student_id: STUDENT, target_enrollment_id: ENROLLMENT,
    current_value: {
      attendance: [
        { session_date: '2026-12-01', status: 'attended', source_key: `attendance-a|${CLIENT}` },
        { session_date: '2026-11-24', status: 'attended', source_key: `attendance-b|${CLIENT}` },
      ],
      last_attended: '2026-12-01',
    },
    proposed_value: {
      attendance: [
        { session_date: '2026-12-01', status: 'no_show', source_key: `attendance-a|${CLIENT}` },
        { session_date: '2026-11-24', status: 'attended', source_key: `attendance-b|${CLIENT}` },
      ],
      last_attended: '2026-11-24',
    },
    source_values: {}, row_number: 2, source_key: `attendance-a|${CLIENT}`, source_client_id: CLIENT, source_subscription_id: null,
    ...patch,
  }
}

function setup({ row = attendanceRow(), rows = [row], actualAttendance, actualLastAttended = '2026-12-01', actualEnrollment, enrollmentUpdateError } = {}) {
  const h = createHarness()
  const updates = []
  const inserts = []
  const batch = { id: BATCH, status: 'awaiting_review', summary: { total: rows.length } }
  h.setScenario({
    fixtures: { opus_import_batches: [batch], opus_import_rows: rows },
    rpcResults: {
      cancel_stale_enrollment_calendar: {
        enrollment_id: ENROLLMENT, cancel_from: '2026-12-01T00:00:00', reason: 'test',
        series_count: 1, occurrences_cancelled: 2,
      },
    },
    queryResult: ({ table, operation, payload, filters }) => {
      if (table === 'opus_import_batches' && operation === 'select') return { data: batch, error: null }
      if (table === 'opus_import_batches' && operation === 'update') { updates.push({ table, operation, payload }); return { data: null, error: null } }
      if (table === 'opus_import_rows' && operation === 'select') {
        const range = filters.find(filter => filter[0] === 'range')
        const start = range?.[1] ?? 0
        const end = range?.[2] ?? rows.length - 1
        return { data: rows.slice(start, end + 1), error: null }
      }
      if (table === 'opus_import_rows' && operation === 'update') { updates.push({ table, operation, payload }); return { data: null, error: null } }
      if (table === 'enrollments' && operation === 'select') {
        if (row.action === 'create_subscription') return { data: null, error: null }
        return { data: actualEnrollment || { id: ENROLLMENT, student_id: STUDENT, status: 'active', custom_fields: { attendance: actualAttendance } }, error: null }
      }
      if (table === 'students' && operation === 'select') return { data: { id: STUDENT, last_attended: actualLastAttended }, error: null }
      if (table === 'enrollments' && operation === 'update') { updates.push({ table, operation, payload }); return { data: null, error: enrollmentUpdateError ? { message: enrollmentUpdateError } : null } }
      if (table === 'students' && operation === 'update') { updates.push({ table, operation, payload }); return { data: null, error: null } }
      if (table === 'enrollments' && operation === 'insert') { inserts.push({ table, payload }); return { data: null, error: null } }
      return null
    },
  })
  return { h, updates, inserts, commit: h.load('lib/opus-import/commit.ts').commitImportBatch }
}

const currentAttendance = [
  { session_date: '2026-12-01', status: 'attended', source_key: `attendance-a|${CLIENT}` },
  { session_date: '2026-11-24', status: 'attended', source_key: `attendance-b|${CLIENT}` },
]

test('commit rechecks the attendance target and returns a changed row to review', async () => {
  const { commit, updates } = setup({
    actualAttendance: [{ ...currentAttendance[0], status: 'no_show' }, currentAttendance[1]],
  })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  assert.equal(result.status, 'committed')
  const rowUpdate = updates.find(update => update.table === 'opus_import_rows' && update.operation === 'update')
  assert.equal(rowUpdate.payload.status, 'review')
  assert.equal(rowUpdate.payload.issues[0].code, 'target_changed')
  assert.equal(updates.some(update => update.table === 'enrollments' && update.operation === 'update'), false)
})

test('commit applies an unchanged attendance target and recomputes last_attended', async () => {
  const { commit, updates } = setup({ actualAttendance: currentAttendance })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  assert.equal(result.status, 'committed')
  const enrollmentUpdate = updates.find(update => update.table === 'enrollments' && update.operation === 'update')
  assert.equal(enrollmentUpdate.payload.custom_fields.attendance[0].status, 'no_show')
  const studentUpdate = updates.find(update => update.table === 'students' && update.operation === 'update')
  assert.equal(studentUpdate.payload.last_attended, '2026-11-24')
  const rowUpdate = updates.find(update => update.table === 'opus_import_rows' && update.operation === 'update')
  assert.equal(rowUpdate.payload.status, 'applied')
  assert.equal(updates.some(update => ['people', 'accounts', 'messages'].includes(update.table)), false)
})

test('commit pages through every staged row instead of stopping at the first 1,000', async () => {
  const rows = Array.from({ length: 1001 }, (_, index) => attendanceRow({
    id: `r${String(index).padStart(7, '0')}-1111-4111-8111-111111111111`,
    action: 'no_change',
    row_number: index + 2,
  }))
  const { commit } = setup({ row: rows[0], rows })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  assert.equal(result.status, 'committed')
  assert.equal(result.summary.skipped, 1001)
})

test('a new subscription creates the family hierarchy and a pending enrollment', async () => {
  const row = attendanceRow({
    action: 'create_subscription',
    status: 'pending',
    target_person_id: null,
    target_student_id: null,
    target_enrollment_id: null,
    source_subscription_id: 'sub-family',
    proposed_value: {
      status: 'pending',
      instrument: 'Tiny Keys',
      service_type: 'group',
      plan_name: 'Monthly - Tiny Keys Group Class',
      session_name: 'Tiny Keys - Level 1',
      custom_fields: { subscription_id: 'sub-family' },
      family: {
        account: { name: 'Alex Mainsah', email: 'alexmainsah@outlook.com' },
        holder: { first_name: 'Alex', last_name: 'Mainsah', email: 'alexmainsah@outlook.com' },
        student: { first_name: 'Sirvi', last_name: 'Mainsah', email: '', external_id: CLIENT, client_status: 'member' },
      },
    },
  })
  const { commit, h } = setup({ row })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: true })
  assert.equal(result.status, 'committed')
  const writes = h.getWrites()
  assert.equal(writes.some(write => write.table === 'accounts' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'people' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'students' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'student_accounts' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'enrollments' && write.operation === 'insert' && write.payload?.status === 'pending'), true)
  assert.equal(writes.some(write => ['messages', 'accounts'].includes(write.table) && write.operation === 'insert' && write.table === 'messages'), false)
})

test('a first one-off visit creates a contact hierarchy and an ended a-la-carte enrollment', async () => {
  const row = attendanceRow({
    action: 'create_subscription',
    status: 'pending',
    target_person_id: null,
    target_student_id: null,
    target_enrollment_id: null,
    source_subscription_id: null,
    current_value: null,
    proposed_value: {
      contact_kind: 'one_off',
      status: 'ended', instrument: 'Voice', service_type: 'private',
      plan_name: 'A la carte - 30 Min Voice', session_name: 'Voice - Level 1 (30 min)',
      last_attended: '2026-12-02',
      custom_fields: { attendance: [{ session_date: '2026-12-02', status: 'attended' }] },
      family: {
        account: { name: 'Sonia Hennessy (account)', email: 'starbill@gmail.com' },
        holder: { first_name: 'Sonia', last_name: 'Hennessy', email: 'starbill@gmail.com', phone: '+1 646 265 1710' },
        student: { first_name: 'Lucia', last_name: 'Hennessy', email: null, client_status: 'member' },
      },
    },
  })
  const { commit, h } = setup({ row })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: true })
  assert.equal(result.status, 'committed')
  const writes = h.getWrites()
  assert.equal(writes.some(write => write.table === 'people' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'students' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'student_accounts' && write.operation === 'insert'), true)
  assert.equal(writes.some(write => write.table === 'enrollments' && write.operation === 'insert' && write.payload?.status === 'ended'), true)
  assert.equal(writes.some(write => write.table === 'students' && write.operation === 'update' && write.payload?.last_attended === '2026-12-02'), true)
  assert.equal(writes.some(write => write.table === 'enrollments' && write.operation === 'insert' && write.payload?.custom_fields?.attendance?.[0]?.session_date === '2026-12-02'), true)
})

test('a new enrollment is not written without explicit approval', async () => {
  const row = attendanceRow({
    action: 'create_subscription', target_enrollment_id: null, current_value: null,
    proposed_value: { status: 'active', instrument: 'Guitar', service_type: 'private', plan_name: 'Guitar Monthly', session_name: 'Guitar - Level 1', custom_fields: { subscription_id: 'sub-1' } },
    source_subscription_id: 'sub-1',
  })
  const { commit, inserts, updates } = setup({ row })
  await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  assert.equal(inserts.length, 0)
  const rowUpdate = updates.find(update => update.table === 'opus_import_rows' && update.operation === 'update')
  assert.equal(rowUpdate.payload.status, 'review')
  assert.equal(rowUpdate.payload.issues.at(-1).code, 'new_enrollment_requires_approval')
})


function subscriptionRow(patch = {}) {
  const fields = { subscription_id: 'sub-1', source_status: 'active', source_client_id: CLIENT, ended_at: null, ended_reason: null }
  return attendanceRow({
    action: 'update_subscription',
    current_value: { status: 'active', ...fields },
    proposed_value: { status: 'ended', custom_fields_patch: { subscription_id: 'sub-1', source_status: 'ended', source_client_id: CLIENT }, ended_at: '2026-11-30', ended_reason: 'Completed' },
    source_subscription_id: 'sub-1',
    ...patch,
  })
}

test('commit applies a subscription status change and rechecks the same fields', async () => {
  const row = subscriptionRow()
  const actualEnrollment = { id: ENROLLMENT, student_id: STUDENT, status: 'active', custom_fields: { subscription_id: 'sub-1', source_status: 'active', source_client_id: CLIENT, ended_at: null, ended_reason: null } }
  const { commit, updates } = setup({ row, actualEnrollment })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  assert.equal(result.status, 'committed')
  const enrollmentUpdate = updates.find(update => update.table === 'enrollments' && update.operation === 'update')
  assert.equal(enrollmentUpdate.payload.status, 'ended')
  assert.equal(enrollmentUpdate.payload.custom_fields.ended_reason, 'Completed')
  const rowUpdate = updates.find(update => update.table === 'opus_import_rows' && update.operation === 'update')
  assert.equal(rowUpdate.payload.status, 'applied')
})

test('a calendar-blocked subscription ending stays in review instead of failing', async () => {
  const row = subscriptionRow()
  const actualEnrollment = { id: ENROLLMENT, student_id: STUDENT, status: 'active', custom_fields: { subscription_id: 'sub-1', source_status: 'active', source_client_id: CLIENT, ended_at: null, ended_reason: null } }
  const { commit, updates } = setup({ row, actualEnrollment, enrollmentUpdateError: 'Calendar cancellation review required before ending enrollment' })
  const result = await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  assert.equal(result.status, 'committed')
  assert.equal(result.summary.failed, 0)
  assert.equal(result.summary.review, 1)
  const rowUpdate = updates.find(update => update.table === 'opus_import_rows' && update.operation === 'update')
  assert.equal(rowUpdate.payload.status, 'review')
  assert.equal(rowUpdate.payload.issues.at(-1).code, 'calendar_cancellation_review_required')
})

test('commit returns a subscription to review if it changed after preview', async () => {
  const row = subscriptionRow()
  const actualEnrollment = { id: ENROLLMENT, student_id: STUDENT, status: 'active', custom_fields: { subscription_id: 'sub-1', source_status: 'ended', source_client_id: CLIENT, ended_at: '2026-11-30', ended_reason: 'Completed' } }
  const { commit, updates } = setup({ row, actualEnrollment })
  await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: false })
  const rowUpdate = updates.find(update => update.table === 'opus_import_rows' && update.operation === 'update')
  assert.equal(rowUpdate.payload.status, 'review')
  assert.equal(rowUpdate.payload.issues[0].code, 'target_changed')
})

test('explicit approval writes a new subscription enrollment only', async () => {
  const row = subscriptionRow({
    action: 'create_subscription', target_enrollment_id: null, current_value: null,
    proposed_value: { status: 'active', instrument: 'Guitar', service_type: 'private', plan_name: 'Guitar Monthly', session_name: 'Guitar - Level 1', custom_fields: { subscription_id: 'sub-new' } },
    source_subscription_id: 'sub-new',
  })
  const { commit, inserts } = setup({ row })
  await commit({ tenantId: 't1', batchId: BATCH, approveNewEnrollments: true })
  assert.equal(inserts.length, 1)
  assert.equal(inserts[0].table, 'enrollments')
  assert.equal(inserts[0].payload.student_id, STUDENT)
  assert.equal(inserts[0].payload.custom_fields.subscription_id, 'sub-new')
  assert.equal('lesson_day' in inserts[0].payload, false)
  assert.equal('instructor_person_id' in inserts[0].payload, false)
})

