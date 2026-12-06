/* eslint-disable @typescript-eslint/no-require-imports -- Refusal wording contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { calendarRefusal } = h.load('lib/calendar-refusals.ts')

const alreadyExplained = [
  'Calendar resource overlap',
  'Stale calendar revision',
  'Calendar preview changed; review again',
  'Calendar owner authorization required',
  'Lesson not found or no longer movable',
]

// The 13 that used to collapse into "reload and check the lesson".
const setupBlocked = [
  'Room capacity exceeded (all occupants including staff)',
  'Outside teacher availability',
  'Teacher time off',
  'External reservation conflict',
  'Room does not support this service',
  'Exact room capacity required',
  'Room identity requires owner review',
  'Native teacher availability required',
  'Existing commitments must be reviewed through the booking horizon',
  'Session service and total occupants require owner review',
  'Saved school settings required before scheduling',
  'Saved school timezone requires verification',
  'School resource verification required before scheduling',
]

test('every known refusal becomes a plain sentence, never a database message', () => {
  for (const message of [...alreadyExplained, ...setupBlocked]) {
    const refusal = calendarRefusal(message)
    assert.ok(refusal, `no wording for: ${message}`)
    assert.ok(refusal.error.length > 20, `too terse to act on: ${message}`)
    assert.match(refusal.error, /\.$/, `should read as a sentence: ${message}`)
    assert.doesNotMatch(refusal.error, /p_[a-z]|tenant_id|SQL|42703|P0001|null/i, `leaks internals: ${message}`)
  }
})

test('the 13 setup refusals ask for a fix, not a retry', () => {
  for (const message of setupBlocked) {
    const refusal = calendarRefusal(message)
    assert.equal(refusal.configurationRequired, true, `should be marked configuration: ${message}`)
    assert.equal(refusal.status, 422, `should be 422: ${message}`)
  }
})

test('a blocked schedule still says cancellation works', () => {
  for (const message of setupBlocked.slice(-3)) {
    assert.match(calendarRefusal(message).error, /cancellation remains available/i)
  }
})

test('stale, permission and missing refusals keep their own status', () => {
  assert.equal(calendarRefusal('Stale calendar revision').status, 409)
  assert.equal(calendarRefusal('Calendar owner authorization required').status, 403)
  assert.equal(calendarRefusal('Lesson not found or no longer movable').status, 404)
})

test('an unknown message is not dressed up as an explanation', () => {
  assert.equal(calendarRefusal('some unexpected database error'), null)
  assert.equal(calendarRefusal(''), null)
})
