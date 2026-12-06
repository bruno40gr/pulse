/* eslint-disable @typescript-eslint/no-require-imports -- Service age contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { setupAreas, validateSetup, serviceAgeLabel } = h.load('lib/school-setup-content.ts')

const services = setupAreas.find(area => area.id === 'services')
const service = (values = {}) => ({
  name: 'Piano',
  durations: '30, 45, 60',
  formats: '["private"]',
  levelIds: '["level1"]',
  scheduling: '["Recurring appointments"]',
  ...values,
})

test('no ages means all ages', () => {
  // Owner decision, 6 December: a class open to everyone carries no numbers at all.
  assert.equal(validateSetup(services, service()), null)
  assert.equal(validateSetup(services, service({ minAge: '', maxAge: '' })), null)
  // Half a range is a mistake, not an open class.
  assert.match(validateSetup(services, service({ minAge: '5' })), /blank for all ages/i)
  assert.match(validateSetup(services, service({ maxAge: '12' })), /blank for all ages/i)
})

test('the range reads on a screen the way a school says it', () => {
  assert.equal(serviceAgeLabel(service()), 'All ages')
  assert.equal(serviceAgeLabel(service({ minAge: '4', maxAge: '7' })), '4–7')
})

test('the range has to make sense', () => {
  assert.match(validateSetup(services, service({ minAge: '12', maxAge: '12' })), /lower than the maximum/i)
  assert.match(validateSetup(services, service({ minAge: '12', maxAge: '5' })), /lower than the maximum/i)
  assert.match(validateSetup(services, service({ minAge: '0', maxAge: '12' })), /between 1 and 120/i)
  assert.match(validateSetup(services, service({ minAge: '5', maxAge: '121' })), /between 1 and 120/i)
})

test('a valid range is accepted', () => {
  assert.equal(validateSetup(services, service({ minAge: '5', maxAge: '12' })), null)
  assert.equal(validateSetup(services, service({ minAge: '1', maxAge: '120' })), null)
})

test('the fields the owner fills are on the service itself', () => {
  const keys = services.fields.map(field => field.key)
  assert.ok(keys.includes('minAge'), 'minimum age field missing')
  assert.ok(keys.includes('maxAge'), 'maximum age field missing')
})
