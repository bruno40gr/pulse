/* eslint-disable @typescript-eslint/no-require-imports -- Service age contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { setupAreas, validateSetup } = h.load('lib/school-setup-content.ts')

const services = setupAreas.find(area => area.id === 'services')
const service = (values = {}) => ({
  name: 'Piano',
  durations: '30, 45, 60',
  formats: '["private"]',
  levelIds: '["level1"]',
  scheduling: '["Recurring appointments"]',
  ...values,
})

test('a service cannot be saved without both ages', () => {
  // The generic required-field check fires first, which is a better message than anything custom.
  assert.match(validateSetup(services, service()), /enter (minimum|maximum) age/i)
  assert.match(validateSetup(services, service({ minAge: '5' })), /enter maximum age/i)
  assert.match(validateSetup(services, service({ maxAge: '12' })), /enter minimum age/i)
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
