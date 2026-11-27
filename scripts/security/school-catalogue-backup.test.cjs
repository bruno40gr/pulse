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

test('saved browser source is read without migration or writes and remains distinct from generated page state', () => {
  const { readBrowserCatalogueSource, schoolCatalogueBackup } = createHarness().load('lib/school-catalogue-backup.ts')
  const setup = { school: [{ id: 'school', values: { name: 'Saved school', level1: 'Custom foundation', timezone: 'America/Los_Angeles', email: 'exclude@example.test' } }], services: [{ id: 's', values: { durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1","level4"]', planIds: '["p"]' }, curriculum: { level4: ['saved-reference'] } }], plans: [{ id: 'p', values: { name: 'Saved plan' } }], teachers: [{ id: 'exclude-staff' }] }
  const raw = JSON.stringify({ setup, snapshot: { people: ['exclude-person'] } })
  const local = { getItem: () => raw }, session = { getItem: () => { throw new Error('must prefer durable source') } }
  const source = readBrowserCatalogueSource(local, session)
  const backup = schoolCatalogueBackup({ services: [] }, { level1: 'Generated label' }, ['level1'], [{ id: 'seed', name: 'Generated sample book', cost: '0' }], '2026-11-27T00:00:00Z', source)
  assert.equal(backup.version, 2)
  assert.equal(backup.provenance.saved_source, 'browser-local')
  assert.equal(backup.saved_catalogue.level_names.level1, 'Custom foundation')
  assert.deepEqual(JSON.parse(JSON.stringify(backup.saved_catalogue.services)), setup.services)
  assert.equal(backup.saved_catalogue.plans[0].id, 'p')
  assert.equal(backup.saved_catalogue.materials, undefined)
  assert.match(backup.provenance.material_library, /sample-defaults/)
  for (const privateValue of ['exclude-person', 'exclude-staff', 'exclude@example.test']) assert.equal(JSON.stringify(backup).includes(privateValue), false)
  source.setup.services[0].values.durations = '45'
  assert.equal(backup.saved_catalogue.services[0].values.durations, '30, 60')
  assert.equal(readBrowserCatalogueSource({ getItem: () => null }, { getItem: () => raw }).kind, 'browser-session')
  assert.throws(() => readBrowserCatalogueSource({ getItem: () => null }, { getItem: () => null }), /No saved browser catalogue/)
  assert.throws(() => readBrowserCatalogueSource({ getItem: () => '{' }, session))
  assert.throws(() => readBrowserCatalogueSource({ getItem: () => '{"setup":{}}' }, session), /requires review/)
})