/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { setupAreas, visibleFields, validateSetup, eventStaffMinimum } = createHarness().load('lib/school-setup-content.ts')
const area = setupAreas.find(item => item.id === 'eventTypes')
assert.ok(area)
const values = { name: 'Camp', description: 'Winter camp', enabled: 'Yes', requiresStaff: 'Yes', minimumStaff: '1' }

test('event types show the minimum only when staff are required', () => {
  assert.equal(visibleFields(area, values).some(field => field.key === 'minimumStaff'), true)
  assert.equal(visibleFields(area, { ...values, requiresStaff: 'No' }).some(field => field.key === 'minimumStaff'), false)
  assert.equal(eventStaffMinimum({ ...values, requiresStaff: 'No' }), 0)
  assert.equal(eventStaffMinimum({ name: 'Legacy event' }), 0)
})

test('event staffing targets accept positive whole numbers without changing bookings', () => {
  for (const count of ['1', '2', '4', '999']) {
    assert.equal(validateSetup(area, { ...values, minimumStaff: count }), null)
    assert.equal(eventStaffMinimum({ ...values, minimumStaff: count }), Number(count))
  }
  for (const count of ['', '0', '-1', '1.5', '1000', 'NaN', '1e2', '01']) {
    assert.match(validateSetup(area, { ...values, minimumStaff: count }), /minimum of 1 to 999 staff/)
    assert.equal(eventStaffMinimum({ ...values, minimumStaff: count }), 0)
  }
})