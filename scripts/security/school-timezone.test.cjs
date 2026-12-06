/* eslint-disable @typescript-eslint/no-require-imports -- Offline school settings contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

test('new schools explicitly choose a timezone without replacing Headliner saved settings', () => {
  const { setupAreas } = createHarness().load('beta-source/app/content-studio-prototype/school-setup/setup-content.ts')
  const school = setupAreas.find(area => area.id === 'school')
  assert.equal(school.defaults.timezone, '')
  assert.equal(school.records[0].values.timezone, 'America/Los_Angeles')
  assert.equal(school.fields.find(field => field.key === 'timezone').options, undefined)
})

test('school details accept named timezones outside the original three choices and reject invalid zones', () => {
  const { setupAreas, validateSetup } = createHarness().load('beta-source/app/content-studio-prototype/school-setup/setup-content.ts')
  const school = setupAreas.find(area => area.id === 'school')
  const values = { ...school.defaults, name: 'Synthetic school', email: 'school@example.invalid', phone: '2025550100' }
  for (const timezone of ['America/Los_Angeles', 'Australia/Sydney', 'Pacific/Auckland', 'Asia/Kolkata']) {
    assert.equal(validateSetup(school, { ...values, timezone }), null, timezone)
  }
  for (const timezone of ['', 'Invalid/Timezone', 'Los Angeles', '+10:00', 'EST']) {
    assert.match(validateSetup(school, { ...values, timezone }), /timezone/, timezone)
  }
})