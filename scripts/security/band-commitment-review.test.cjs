/* eslint-disable @typescript-eslint/no-require-imports -- Offline source-only fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { reviewBandCommitments } = createHarness().load('lib/band-commitment-review.ts')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const subHeader = 'Id,Client Id,Primary Staff Id,Primary Staff Name,Service Name,Plan Name,Status,Class,Location\n'
const sub = (service = 'Band (60 min)', ensemble = 'Fictional Ensemble', status = 'Active') => subHeader + `${id(1)},${id(2)},${id(3)},Fictional Teacher,${service},Monthly,${status},${ensemble},School\n`
const attendanceHeader = 'Id,Client Id,Service Name,Appt/Class Name,Start Date,Staff Name,Location,Room,Attendance\n'
const occurrence = (n, client = id(2), service = 'Band (60 min)', ensemble = 'Fictional Ensemble', teacher = 'Fictional Teacher', room = 'One') => `${id(n)},${client},${service},${ensemble},12/1/2026 5:00 PM,${teacher},School,${room},Attended\n`
test('joins by exact client and ensemble, preserves occurrence evidence and never approves recurrence', () => {
  const result = reviewBandCommitments(sub(), attendanceHeader + occurrence(4) + occurrence(4, id(9)) + occurrence(6, id(2), 'Piano') + occurrence(7, id(2), 'Band (60 min)', 'Other Ensemble'))
  assert.equal(result.subscriptions, 1)
  assert.equal(result.review[0].result, 'recorded_occurrences_found')
  assert.deepEqual(Array.from(result.review[0].occurrences, row => row.sourceOccurrenceId), [id(4)])
  assert.equal(result.review[0].recurringScheduleApproved, false)
})
test('tracks are Band lessons but cannot supply a missing ensemble', () => {
  for (const track of ['Guitar 101', 'Drums 101', 'Voice 101', 'Bass 101']) {
    assert.equal(reviewBandCommitments(sub(track), attendanceHeader + occurrence(4)).review[0].result, 'recorded_occurrences_found')
    assert.equal(reviewBandCommitments(sub(track, track), attendanceHeader + occurrence(4)).review[0].result, 'ensemble_not_recorded')
  }
})
test('pending is kept separate, ended is excluded, missing and conflicting evidence remain explicit', () => {
  assert.equal(reviewBandCommitments(sub(undefined, undefined, 'Pending'), attendanceHeader).review[0].status, 'pending')
  assert.equal(reviewBandCommitments(sub(), attendanceHeader).review[0].result, 'no_matching_attendance')
  assert.equal(reviewBandCommitments(sub(), attendanceHeader + occurrence(4, id(2), 'Band', 'Fictional Ensemble', 'Different Teacher')).review[0].result, 'assignment_requires_review')
  assert.equal(reviewBandCommitments(sub(), attendanceHeader + occurrence(4, id(2), 'Band', 'Fictional Ensemble', 'Fictional Teacher', '')).review[0].result, 'incomplete_occurrence_evidence')
  assert.equal(reviewBandCommitments(sub(undefined, undefined, 'Ended'), attendanceHeader).subscriptions, 0)
  assert.equal(reviewBandCommitments(sub('Rehearsal Space Rental'), attendanceHeader).subscriptions, 0)
})
test('malformed exports and duplicate occurrence identities fail closed', () => {
  assert.throws(() => reviewBandCommitments(sub(), 'Client Id\n'), /Attendance/)
  assert.throws(() => reviewBandCommitments(sub(), attendanceHeader + occurrence(4) + occurrence(4)), /identity/)
  assert.throws(() => reviewBandCommitments('Client Name\n', attendanceHeader), /Subscription/)
})
test('shared sessions count one class and preserve all observed participants and individual attendance', () => {
  const otherSub = sub().split('\n')[1].replace(id(1), id(8))
  const subscriptions = sub() + otherSub + '\n'
  const result = reviewBandCommitments(subscriptions, attendanceHeader + occurrence(4) + occurrence(4, id(9)).replace('Attended', 'No show'))
  assert.equal(result.review.length, 2, 'Distinct subscriptions for one client are not merged')
  assert.equal(result.sharedSessions.count, 1)
  const session = result.sharedSessions.sessions[0]
  assert.equal(session.observedStudents, 2, 'Do not count subscriptions as additional occupants')
  assert.equal(session.unlinkedObservedStudents, 1)
  assert.equal(session.linkedSubscriptionIds.length, 2)
  assert.deepEqual(Array.from(session.participants, row => row.attendance), ['Attended', 'No show'])
  assert.equal(session.capacityCertified, false)
  assert.equal(session.recurringScheduleApproved, false)
})
test('shared occurrence disagreement is explicit, never split or silently collapsed', () => {
  const result = reviewBandCommitments(sub(), attendanceHeader + occurrence(4) + occurrence(4, id(9), 'Band', 'Other Ensemble', 'Substitute', 'Two'))
  assert.equal(result.sharedSessions.count, 1)
  assert.equal(result.sharedSessions.conflictingSessions, 1)
  const session = result.sharedSessions.sessions[0]
  assert.equal(session.result, 'conflicting_session_evidence')
  assert.deepEqual(Array.from(session.conflictingFields), ['ensembles', 'teachers', 'rooms', 'durations'])
  assert.deepEqual(Array.from(session.rooms), ['One', 'Two'])
})
test('shared session missing assignment stays explicit and unmatched classes are not inferred', () => {
  const result = reviewBandCommitments(sub(), attendanceHeader + occurrence(4, id(2), 'Band', 'Fictional Ensemble', 'Fictional Teacher', '') + occurrence(5, id(9)))
  assert.equal(result.sharedSessions.count, 1)
  assert.equal(result.sharedSessions.sessions[0].result, 'incomplete_session_evidence')
  assert.deepEqual(Array.from(result.sharedSessions.sessions[0].missingFields), ['rooms', 'durations'])
  assert.equal(reviewBandCommitments(sub(), attendanceHeader).sharedSessions.count, 0)
})
test('dated intervals parse export clock explicitly and distinguish overlap from adjacency', () => {
  const result = reviewBandCommitments(sub(), attendanceHeader + occurrence(4) + occurrence(5).replace('5:00 PM', '5:30 PM') + occurrence(6).replace('5:00 PM', '6:30 PM'))
  assert.equal(result.datedIntervals.usable, 3)
  assert.equal(result.datedIntervals.overlaps.length, 1)
  assert.deepEqual(Array.from(result.datedIntervals.overlaps[0].resources), ['teacher_name', 'room', 'student_source_id'])
  const session = result.sharedSessions.sessions[0]
  assert.equal(session.wallStart, '2026-12-01T17:00:00')
  assert.equal(session.wallEnd, '2026-12-01T18:00:00')
  for (const [clock, expected] of [['12:00 AM', '00:00:00'], ['12:00 PM', '12:00:00']]) {
    assert.equal(reviewBandCommitments(sub(), attendanceHeader + occurrence(4).replace('5:00 PM', clock)).sharedSessions.sessions[0].wallStart, `2026-12-01T${expected}`)
  }
})
test('invalid or missing dated intervals cannot claim usable scheduling evidence', () => {
  for (const text of [occurrence(4).replace('12/1/2026', '2/30/2026'), occurrence(4).replace('5:00 PM', '13:00 PM'), occurrence(4).replace('Band (60 min)', 'Band'), occurrence(4).replace('5:00 PM', '11:30 PM')]) {
    const result = reviewBandCommitments(sub(), attendanceHeader + text)
    assert.equal(result.datedIntervals.usable, 0)
    assert.equal(result.datedIntervals.unresolved, 1)
    assert.equal(result.datedIntervals.overlaps.length, 0)
  }
})
test('distinct rooms at different locations do not collide without a shared teacher or student', () => {
  const subscriptions = sub() + sub().split('\n')[1].replace(id(1), id(8)).replace(id(2), id(9)) + '\n'
  const rows = occurrence(4) + occurrence(5, id(9), 'Band (60 min)', 'Fictional Ensemble', 'Other Teacher').replace(',School,', ',Other School,')
  assert.equal(reviewBandCommitments(subscriptions, attendanceHeader + rows).datedIntervals.overlaps.length, 0)
})