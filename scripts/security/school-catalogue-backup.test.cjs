/* eslint-disable @typescript-eslint/no-require-imports -- Offline catalogue preservation and privacy contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
test('catalogue backup preserves academy lengths, formats, levels, curriculum and plans without roster data', () => {
  const { schoolCatalogueBackup } = createHarness().load('lib/school-catalogue-backup.ts')
  const setup = { school: [{ id: 'school', values: { name: 'Configured academy', timezone: 'Europe/London', email: 'private@example.test' } }], services: [{ id: 'piano', values: { name: 'Piano', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1","level2"]', planIds: '["monthly"]' }, curriculum: { level1: ['book'] } }], plans: [{ id: 'monthly', values: { name: 'Monthly' } }], teachers: [{ id: 'private-staff' }], people: [{ id: 'private-person' }], lessons: [{ id: 'private-lesson' }] }
  const backup = schoolCatalogueBackup(setup, { level1: 'Foundation', level2: 'Advanced' }, ['level1', 'level2'], [{ id: 'book', name: 'Saved book', cost: '15' }], '2026-11-27T00:00:00.000Z')
  assert.equal(backup.kind, 'school_catalogue_backup')
  assert.equal(backup.requires_owner_review, true)
  assert.equal(backup.services[0].values.durations, '30, 60')
  assert.equal(backup.services[0].values.formats, '["private","semi"]')
  assert.deepEqual(JSON.parse(JSON.stringify(backup.services)), setup.services)
  for (const privateValue of ['private-staff', 'private-person', 'private-lesson', 'private@example.test']) assert.equal(JSON.stringify(backup).includes(privateValue), false)
  setup.services[0].values.durations = '45'
  assert.equal(backup.services[0].values.durations, '30, 60', 'Backup is an immutable snapshot of the selected catalogue')
})