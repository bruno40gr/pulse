/* eslint-disable @typescript-eslint/no-require-imports -- Offline browser preservation contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

test('visual browser review projects saved choices without roster, contacts, teacher mappings or writes', () => {
  const { browserSchoolReview } = createHarness().load('lib/browser-school-review.ts')
  const setup = { school: [{ id: 'school', values: { name: 'Owner school', timezone: 'Australia/Sydney', level1: 'Owner foundation', email: 'private-contact' } }], services: [{ id: 's', values: { name: 'Owner piano', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1"]' }, curriculum: { level1: ['unrecovered-book'] } }], plans: [], teachers: [{ id: 'private-teacher' }] }
  const raw = JSON.stringify({ setup, snapshot: { people: ['private-person'] } })
  let reads = 0
  const review = browserSchoolReview({ getItem: key => { assert.equal(key, 'odeon:app-sample:v2'); reads++; return raw } })
  assert.equal(reads, 1)
  assert.equal(review.programs[0].name, 'Owner piano')
  assert.equal(review.programs[0].levels[0], 'Owner foundation')
  assert.equal(review.programs[0].materialReferences, 1)
  assert.equal(review.levels[0].enabled, null)
  assert.equal(review.materials, null)
  assert.equal(review.discounts, null)
  for (const secret of ['private-person', 'private-teacher', 'private-contact', 'unrecovered-book']) assert.equal(JSON.stringify(review).includes(secret), false)
  setup.services[0].values.formats = '{}'
  assert.throws(() => browserSchoolReview({ getItem: () => JSON.stringify({ setup }) }), /could not be read/)
})

test('missing, corrupt and inaccessible browser choices never become a fresh setup', () => {
  const { browserSchoolReview } = createHarness().load('lib/browser-school-review.ts')
  for (const raw of [null, '{', '{"setup":{}}', '{"setup":{"school":[null],"services":[],"plans":[]}}']) assert.throws(() => browserSchoolReview({ getItem: () => raw }))
  assert.throws(() => browserSchoolReview({ getItem: () => { throw new Error('Storage denied') } }), /Storage denied/)
})