/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic import fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')

const harness = createHarness()
const attendance = harness.load('lib/opus-import/attendance.ts')
const subscriptions = harness.load('lib/opus-import/subscriptions.ts')
const attendanceCsv = fs.readFileSync(path.join(__dirname, 'fixtures/opus1-attendance.csv'), 'utf8')
const subscriptionCsv = fs.readFileSync(path.join(__dirname, 'fixtures/opus1-subscriptions.csv'), 'utf8')

const CLIENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CLIENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const CLIENT_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ENROLLMENT_A = 'e1111111-1111-4111-8111-111111111111'
const ENROLLMENT_B = 'e2222222-2222-4222-8222-222222222222'
const SUB_ACTIVE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
const SUB_ENDED = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'
const SUB_PENDING = 'cccccccc-3333-4333-8333-cccccccccccc'
const ATTENDANCE_A = '11111111-1111-4111-8111-111111111111'
const ATTENDANCE_A_PREVIOUS = '22222222-2222-4222-8222-222222222222'

function enrollment(id, patch = {}) {
  return {
    id, status: 'active', instrument: 'Guitar', service_type: 'private', plan_name: 'Guitar Monthly',
    session_name: 'Guitar - Level 1', instructor_person_id: null, custom_fields: {}, ...patch,
  }
}

function person(id, externalId, enrollments) {
  return {
    id, first_name: id, last_name: 'Student', external_id: externalId,
    students: [{ id: `student-${id}`, client_status: 'active', last_attended: null, enrollments }],
  }
}

function directory(people, calendarEnrollmentIds = new Set(), calendarEnrollmentSlots = new Map()) {
  const peopleByExternalId = new Map()
  const enrollmentBySubscriptionId = new Map()
  for (const entry of people) {
    peopleByExternalId.set(entry.external_id, [entry])
    for (const student of entry.students) {
      for (const item of student.enrollments) {
        const id = item.custom_fields?.subscription_id
        if (!id) continue
        enrollmentBySubscriptionId.set(id, [{ person: entry, student, enrollment: item }])
      }
    }
  }
  return { peopleByExternalId, enrollmentBySubscriptionId, calendarEnrollmentIds, calendarEnrollmentSlots }
}

function attendanceDirectory(entriesA, entriesB = []) {
  const a = person('person-a', CLIENT_A, [enrollment(ENROLLMENT_A, { custom_fields: { attendance: entriesA } })])
  const b = person('person-b', CLIENT_B, [enrollment(ENROLLMENT_B, { custom_fields: { attendance: entriesB } })])
  a.students[0].last_attended = attendance.recomputeLastAttended(entriesA)
  b.students[0].last_attended = attendance.recomputeLastAttended(entriesB)
  return directory([a, b])
}

test('attendance correction recomputes last_attended from the remaining attended history', () => {
  const existing = [
    { session_date: '2026-12-01', status: 'attended', source_key: `${ATTENDANCE_A}|${CLIENT_A}` },
    { session_date: '2026-11-24', status: 'attended', source_key: `${ATTENDANCE_A_PREVIOUS}|${CLIENT_A}` },
  ]
  const csv = attendanceCsv.replace('"12/01/2026 4:00:00 PM",Attended', '"12/01/2026 4:00:00 PM",No show')
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(csv), attendanceDirectory(existing))
  const corrected = rows.find(row => row.sourceKey.startsWith(ATTENDANCE_A))
  assert.equal(corrected.action, 'update_attendance')
  assert.equal(corrected.proposedValue.last_attended, '2026-11-24')
  assert.equal(corrected.currentValue.last_attended, '2026-12-01')
})

test('a repeated file is all no-change and absent rows are never deletions', () => {
  const existing = [
    { session_date: '2026-12-01', status: 'attended', source_key: `${ATTENDANCE_A}|${CLIENT_A}` },
    { session_date: '2026-11-24', status: 'attended', source_key: `${ATTENDANCE_A_PREVIOUS}|${CLIENT_A}` },
  ]
  const first = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), attendanceDirectory(existing))
  const a = first.filter(row => row.sourceClientId === CLIENT_A)
  assert.equal(a.every(row => row.action === 'no_change'), true)
  assert.equal(first.some(row => row.action === 'review'), false)
  assert.equal(first.length, 3)
})

test('an attendance correction updates the enrollment that owns the source key', () => {
  const key = `${ATTENDANCE_A}|${CLIENT_A}`
  const a = person('person-a', CLIENT_A, [
    enrollment(ENROLLMENT_A, { service_type: 'private', custom_fields: {} }),
    enrollment(ENROLLMENT_B, { service_type: 'group', custom_fields: { attendance: [{ session_date: '2026-12-01', status: 'attended', source_key: key }] } }),
  ])
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), directory([a]))
  const corrected = rows.find(row => row.sourceKey === key)
  assert.equal(corrected.targetEnrollmentId, ENROLLMENT_B)
})

test('attendance ambiguity is review-only', () => {
  const a = person('person-a', CLIENT_A, [
    enrollment(ENROLLMENT_A, { service_type: 'private' }),
    enrollment(ENROLLMENT_B, { service_type: 'group' }),
  ])
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), directory([a]))
  const row = rows.find(item => item.sourceClientId === CLIENT_A)
  assert.equal(row.action, 'review')
  assert.equal(row.issues[0].code, 'enrollment_ambiguous')
})

test('subscription status changes update the matching enrollment', () => {
  const a = person('person-a', CLIENT_A, [enrollment(ENROLLMENT_A, { custom_fields: { subscription_id: SUB_ACTIVE, source_status: 'active' } })])
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(subscriptionCsv), directory([a]))
  const active = rows.find(row => row.sourceSubscriptionId === SUB_ACTIVE)
  assert.equal(active.action, 'update_subscription')
  assert.equal(active.proposedValue.status, 'active')
  assert.equal(active.proposedValue.custom_fields_patch.source_status, 'active')
})


test('a repeated import after applying the proposal is all no-change', () => {
  const previous = [{ session_date: '2026-11-24', status: 'attended', source_key: `${ATTENDANCE_A_PREVIOUS}|${CLIENT_A}` }]
  const first = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), attendanceDirectory(previous))
  const applied = first.find(row => row.sourceKey.startsWith(ATTENDANCE_A))?.proposedValue?.attendance
  assert.ok(Array.isArray(applied))
  const second = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), attendanceDirectory(applied))
  assert.equal(second.filter(row => row.sourceClientId === CLIENT_A).every(row => row.action === 'no_change'), true)
})

test('an ended subscription changes its matching enrollment to ended', () => {
  const b = person('person-b', CLIENT_B, [enrollment(ENROLLMENT_B, { custom_fields: { subscription_id: SUB_ENDED, source_status: 'active' } })])
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(subscriptionCsv), directory([b]))
  const ended = rows.find(row => row.sourceSubscriptionId === SUB_ENDED)
  assert.equal(ended.action, 'update_subscription')
  assert.equal(ended.proposedValue.status, 'ended')
  assert.equal(ended.proposedValue.ended_reason, 'Completed')
})

test('an active subscription with No end is open-ended, not an invalid date', () => {
  const csv = subscriptionCsv.replace('12/31/2026,', 'No end,')
  const parsed = subscriptions.parseSubscriptionCsv(csv)
  const active = parsed.find(row => row.subscriptionId === SUB_ACTIVE)
  assert.equal(active.endDate, null)
  const a = person('person-a', CLIENT_A, [enrollment(ENROLLMENT_A, { custom_fields: { subscription_id: SUB_ACTIVE, source_status: 'active' } })])
  const rows = subscriptions.planSubscriptions(parsed, directory([a]))
  const planned = rows.find(row => row.sourceSubscriptionId === SUB_ACTIVE)
  assert.equal(planned.action, 'update_subscription')
  assert.equal(planned.proposedValue.status, 'active')
  assert.equal(planned.proposedValue.ended_at, null)
  assert.equal(planned.issues.length, 0)
})

test('an ended subscription with No end still needs review', () => {
  const csv = subscriptionCsv.replace('11/30/2026,Completed', 'No end,Completed')
  const b = person('person-b', CLIENT_B, [enrollment(ENROLLMENT_B, { custom_fields: { subscription_id: SUB_ENDED, source_status: 'active' } })])
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(csv), directory([b]))
  const ended = rows.find(row => row.sourceSubscriptionId === SUB_ENDED)
  assert.equal(ended.action, 'review')
  assert.equal(ended.issues[0].code, 'invalid_subscription_date')
})

test('Opus client cancellation labels normalize to canceled attendance', () => {
  const { normalizeAttendanceStatus } = harness.load('lib/csv-parser.ts')
  assert.equal(normalizeAttendanceStatus('Client canceled'), 'cancelled')
  assert.equal(normalizeAttendanceStatus('Client late canceled'), 'cancelled')
  assert.equal(normalizeAttendanceStatus('Staff canceled'), 'cancelled')
  assert.equal(normalizeAttendanceStatus('Staff late canceled'), 'cancelled')
})

test('a missing active subscription stages a family create instead of a dead-end review', () => {
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(subscriptionCsv), directory([]))
  const created = rows.find(row => row.sourceSubscriptionId === SUB_ACTIVE)
  assert.equal(created.action, 'create_subscription')
  assert.equal(created.targetPersonId, null)
  assert.equal(created.proposedValue.status, 'active')
  assert.equal(created.proposedValue.family.account.email, 'payer-1111-4111-8111-111111111111@example.invalid')
})

test('a missing subscription without payer email stays in review', () => {
  const csv = subscriptionCsv.replace('payer-1111-4111-8111-111111111111@example.invalid', '')
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(csv), directory([]))
  const created = rows.find(row => row.sourceSubscriptionId === SUB_ACTIVE)
  assert.equal(created.action, 'review')
  assert.equal(created.issues[0].code, 'account_holder_email_required')
})

test('an exact calendar date and time breaks a tie between duplicate active enrollments', () => {
  const a = person('person-a', CLIENT_A, [
    enrollment(ENROLLMENT_A, { custom_fields: { source_start_date: '2026-05-29' } }),
    enrollment(ENROLLMENT_B, { custom_fields: { source_start_date: '2026-09-01' } }),
  ])
  const slots = new Map([
    [ENROLLMENT_A, [{ date: '2026-12-01', wallStart: '2026-12-01T16:00:00' }]],
    [ENROLLMENT_B, [{ date: '2026-12-08', wallStart: '2026-12-08T16:00:00' }]],
  ])
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), directory([a], new Set([ENROLLMENT_A, ENROLLMENT_B]), slots))
  const current = rows.find(row => row.sourceKey.startsWith(ATTENDANCE_A))
  assert.equal(current.action, 'update_attendance')
  assert.equal(current.targetEnrollmentId, ENROLLMENT_A)
})

test('a recurring weekday and time breaks a tie when the session date is in the past', () => {
  const a = person('person-a', CLIENT_A, [
    enrollment(ENROLLMENT_A, { custom_fields: { source_start_date: '2026-10-01' } }),
    enrollment(ENROLLMENT_B, { custom_fields: { source_start_date: '2026-10-01' } }),
  ])
  const csv = attendanceCsv.replace('"12/01/2026 4:00:00 PM",Attended', '"11/30/2026 4:30:00 PM",Attended')
  const slots = new Map([
    [ENROLLMENT_A, [{ date: '2026-12-07', wallStart: '2026-12-07T16:30:00' }]],
    [ENROLLMENT_B, [{ date: '2026-12-03', wallStart: '2026-12-03T14:30:00' }]],
  ])
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(csv), directory([a], new Set([ENROLLMENT_A, ENROLLMENT_B]), slots))
  const current = rows.find(row => row.sourceKey.startsWith(ATTENDANCE_A))
  assert.equal(current.action, 'update_attendance')
  assert.equal(current.targetEnrollmentId, ENROLLMENT_A)
})

test('calendar cleanup starts the day after the subscription end date', () => {
  const { calendarCancelFrom } = harness.load('lib/opus-import/calendar-cleanup.ts')
  assert.equal(calendarCancelFrom('2026-11-30'), '2026-12-01T00:00:00')
  assert.equal(calendarCancelFrom('2026-02-28'), '2026-03-01T00:00:00')
  assert.equal(calendarCancelFrom('not-a-date'), null)
})

test('a missing one-off client becomes a contact create, not a review', () => {
  const csv = [
    'Id,Client Id,Start Date,Attendance,Service Name,Appt/Class Name,Plan,Staff Name,Client Name,Client Email,AccountManager 1 name,AccountManager 1 email,AccountManager 1 phone 1,Client Tags 1',
    `99999999-9999-4999-8999-999999999999,${CLIENT_C},"12/02/2026 8:00:00 PM",Attended,Voice - Level 1 (30 min),Voice - Level 1 (30 min),À la carte - 30 Min Voice,Mae Strider,Lucia Hennessy,-,Sonia Hennessy,starbill@gmail.com,+1 646 265 1710,single_visit`,
  ].join('\n')
  const [row] = attendance.planAttendance(attendance.parseAttendanceCsv(csv), directory([]))
  assert.equal(row.action, 'create_subscription')
  assert.equal(row.proposedValue.contact_kind, 'one_off')
  assert.equal(row.proposedValue.family.student.first_name, 'Lucia')
  assert.equal(row.proposedValue.family.student.last_name, 'Hennessy')
  assert.equal(row.proposedValue.family.holder.first_name, 'Sonia')
  assert.equal(row.proposedValue.plan_name, 'À la carte - 30 Min Voice')
  assert.deepEqual(JSON.parse(JSON.stringify(row.proposedValue.attendance)), [{
    session_date: '2026-12-02', status: 'attended',
    source_key: `99999999-9999-4999-8999-999999999999|${CLIENT_C}`,
    source_id: '99999999-9999-4999-8999-999999999999', source_client_id: CLIENT_C,
  }])
})

test('a missing non-one-off client stays in review', () => {
  const csv = [
    'Id,Client Id,Start Date,Attendance,Service Name,Appt/Class Name,Plan,Staff Name,Client Name,AccountManager 1 email',
    `99999999-9999-4999-8999-999999999998,${CLIENT_C},"12/02/2026 8:00:00 PM",Attended,Voice - Level 1 (30 min),Voice - Level 1 (30 min),Monthly - 30 Min Private Voice,Mae Strider,Lucia Hennessy,s@example.com`,
  ].join('\n')
  const [row] = attendance.planAttendance(attendance.parseAttendanceCsv(csv), directory([]))
  assert.equal(row.action, 'review')
  assert.equal(row.issues[0].code, 'subscription_not_found')
})

test('a new active subscription reuses the matching active enrollment instead of duplicating it', () => {
  const current = enrollment(ENROLLMENT_A, { instructor_person_id: 'staff-1', custom_fields: { subscription_id: 'old-sub' } })
  const csv = [
    'Id,Client Id,Primary Staff Id,Service Name,Plan Name,Status,Start Date,End Date,Client Name,Payer Name,Payer Email',
    `new-sub,${CLIENT_A},staff-1,Guitar - Level 1 (30 min),Guitar Monthly,Active,"12/1/2026 12:00:00 AM",No end,Student A,Payer A,a@example.com`,
  ].join('\n')
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(csv), directory([person('person-a', CLIENT_A, [current])]))
  assert.equal(rows[0].action, 'update_subscription')
  assert.equal(rows[0].targetEnrollmentId, ENROLLMENT_A)
  assert.equal(rows[0].proposedValue.custom_fields_patch.subscription_id, 'new-sub')
  assert.equal(rows[0].proposedValue.custom_fields_patch.superseded_subscription_ids.includes('old-sub'), true)
})

test('a subscription retired into another enrollment is no-change, even if still active in the export', () => {
  const csv = [
    'Id,Client Id,Primary Staff Id,Service Name,Plan Name,Status,Start Date,End Date,Client Name,Payer Name,Payer Email',
    `retired-sub,${CLIENT_A},,Drums - Level 1 (30 min),Monthly - 30 Min Private Drums,Active,"8/8/2026 9:30:00 AM",No end,Student A,Payer A,a@example.com`,
  ].join('\n')
  const current = enrollment(ENROLLMENT_A, { custom_fields: { subscription_id: 'current-sub', superseded_subscription_ids: ['retired-sub'] } })
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(csv), directory([person('person-a', CLIENT_A, [current])]))
  assert.equal(rows[0].action, 'no_change')
  assert.equal(rows[0].issues[0].code, 'retired_subscription')
})

test('an ended subscription is superseded by a later active subscription for the same service', () => {
  const csv = [
    'Id,Client Id,Primary Staff Id,Service Name,Plan Name,Status,Start Date,End Date,Client Name,Payer Name,Payer Email',
    `old-sub,${CLIENT_A},,Drums - Level 2 (30 min),Monthly - 30 Min Private Drums,Ended,"5/1/2026 12:00:00 AM","11/30/2026 11:59:59 PM",Student A,Payer A,a@example.com`,
    `new-sub,${CLIENT_A},,Drums - Level 1 (30 min),Monthly - 30 Min Private Drums,Active,"8/8/2026 9:30:00 AM",No end,Student A,Payer A,a@example.com`,
  ].join('\n')
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(csv), directory([person('person-a', CLIENT_A, [])]))
  const ended = rows.find(row => row.sourceSubscriptionId === 'old-sub')
  const active = rows.find(row => row.sourceSubscriptionId === 'new-sub')
  assert.equal(ended.action, 'no_change')
  assert.equal(ended.issues[0].code, 'superseded_by_active_subscription')
  assert.equal(active.action, 'create_subscription')
})

test('when two active enrollments tie, the one with a live calendar wins', () => {
  const a = person('person-a', CLIENT_A, [
    enrollment(ENROLLMENT_A, { status: 'active', custom_fields: { source_start_date: '2026-05-29' } }),
    enrollment(ENROLLMENT_B, { status: 'active', custom_fields: { source_start_date: '2026-09-01' } }),
  ])
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), directory([a], new Set([ENROLLMENT_A])))
  const current = rows.find(row => row.sourceKey.startsWith(ATTENDANCE_A))
  assert.equal(current.action, 'update_attendance')
  assert.equal(current.targetEnrollmentId, ENROLLMENT_A)
})

test('pending subscriptions become pending creates while on-hold stays review-only', () => {
  const c = person('person-c', CLIENT_C, [])
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(subscriptionCsv), directory([c]))
  const pending = rows.find(row => row.sourceSubscriptionId === SUB_PENDING)
  assert.equal(pending.action, 'create_subscription')
  assert.equal(pending.proposedValue.status, 'pending')

  const holdCsv = subscriptionCsv.replace('Voice Monthly,Pending', 'Voice Monthly,On hold')
  const holdRows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(holdCsv), directory([c]))
  const hold = holdRows.find(row => row.sourceSubscriptionId === SUB_PENDING)
  assert.equal(hold.action, 'review')
  assert.equal(hold.issues[0].code, 'status_requires_policy')
})

test('a current attendance row prefers the active enrollment over an ended legacy match', () => {
  const a = person('person-a', CLIENT_A, [
    enrollment(ENROLLMENT_A, { status: 'active', custom_fields: { source_start_date: '2026-09-01' } }),
    enrollment(ENROLLMENT_B, { status: 'ended', custom_fields: {} }),
  ])
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), directory([a]))
  const current = rows.find(row => row.sourceKey.startsWith(ATTENDANCE_A))
  assert.equal(current.action, 'update_attendance')
  assert.equal(current.targetEnrollmentId, ENROLLMENT_A)
})

test('a new active subscription is staged as an explicit create', () => {
  const a = person('person-a', CLIENT_A, [])
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(subscriptionCsv), directory([a]))
  const created = rows.find(row => row.sourceSubscriptionId === SUB_ACTIVE)
  assert.equal(created.action, 'create_subscription')
  assert.equal(created.targetStudentId, 'student-person-a')
  assert.equal(created.proposedValue.status, 'active')
})

test('a subscription already owned by another student is review-only', () => {
  const a = person('person-a', CLIENT_A, [])
  const b = person('person-b', CLIENT_B, [enrollment(ENROLLMENT_B, { custom_fields: { subscription_id: SUB_ACTIVE } })])
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(subscriptionCsv), directory([a, b]))
  const row = rows.find(item => item.sourceSubscriptionId === SUB_ACTIVE)
  assert.equal(row.action, 'review')
  assert.equal(row.issues[0].code, 'subscription_owned_by_other_student')
})

test('multiple attendance rows for one student are planned cumulatively', () => {
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(attendanceCsv), attendanceDirectory([]))
  const a = rows.filter(row => row.sourceClientId === CLIENT_A)
  assert.equal(a.length, 2)
  assert.equal(a.every(row => row.action === 'update_attendance'), true)
  assert.equal(a[1].currentValue.attendance.length, 1)
  assert.equal(a[1].currentValue.attendance[0].source_key.startsWith(ATTENDANCE_A), true)
})

test('a missing subscription row never cancels an existing subscription', () => {
  const b = person('person-b', CLIENT_B, [enrollment(ENROLLMENT_B, { custom_fields: { subscription_id: SUB_ENDED, source_status: 'active' } })])
  const activeOnly = subscriptionCsv.split('\n').filter((line, index) => index === 0 || line.startsWith(SUB_ACTIVE)).join('\n')
  const rows = subscriptions.planSubscriptions(subscriptions.parseSubscriptionCsv(activeOnly), directory([b]))
  assert.equal(rows.length, 1)
  assert.equal(rows.some(row => row.sourceSubscriptionId === SUB_ENDED), false)
})

test('an unknown attendance status is review-only', () => {
  const csv = attendanceCsv.replace('No show,Drums', 'Mystery value,Drums')
  const rows = attendance.planAttendance(attendance.parseAttendanceCsv(csv), attendanceDirectory([]))
  const row = rows.find(item => item.sourceClientId === CLIENT_B)
  assert.equal(row.action, 'review')
  assert.equal(row.issues[0].code, 'unknown_attendance_status')
})

