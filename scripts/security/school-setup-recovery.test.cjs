/* eslint-disable @typescript-eslint/no-require-imports -- Offline school-settings recovery contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

test('recovery copy keeps account-setting changes separate from confirmed saves and unrelated records', () => {
  const { schoolSetupRecovery } = createHarness().load('lib/school-setup-recovery.ts')
  const setup = {
    school: [{ id: 'school', values: { name: 'Changed school', catalogueSettings: '{saved draft settings}' } }],
    services: [{ id: 'piano', values: { name: 'Changed program' }, curriculum: { level1: ['book'] } }],
    teachers: [{ id: 'teacher', values: { email: 'teacher@example.test' } }],
    calendarPolicy: [{ id: 'policy', values: { policy: '{reviewed calendar choices}' } }],
    people: [{ id: 'private-family' }], lessons: [{ id: 'private-lesson' }], unknown: [{ id: 'unrelated' }],
  }
  const copy = schoolSetupRecovery('school-account', 8, setup, '2026-11-27T00:00:00Z')
  assert.equal(copy.kind, 'school_setup_recovery')
  assert.equal(copy.save_status, 'unconfirmed')
  assert.equal(copy.last_known_saved_revision, 8)
  assert.equal(copy.school_account, 'school-account')
  assert.equal(copy.requires_owner_review, true)
  for (const key of ['school', 'services', 'teachers', 'calendarPolicy']) assert.deepEqual(JSON.parse(JSON.stringify(copy.setup[key])), setup[key])
  for (const key of ['people', 'lessons', 'unknown']) assert.equal(copy.setup[key], undefined)
  setup.services[0].values.name = 'Later change'
  assert.equal(copy.setup.services[0].values.name, 'Changed program')
})