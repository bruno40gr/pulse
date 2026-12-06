/* eslint-disable @typescript-eslint/no-require-imports -- Local transfer analysis; no hosted writes. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
function fixture() {
  const settings = { version: 1, enabledLevels: ['level1', 'level4'], materials: [{ id: 'book', name: 'Owner book', cost: '12.50', fileName: 'lesson.pdf', fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }], discounts: [], discountPolicy: { combination: 'combine', order: 'fixed-first' } }
  return { school: [{ id: 'school', values: { name: 'Owner school', timezone: 'Australia/Sydney', level1: 'Foundation', level4: 'Mastery', catalogueSettings: JSON.stringify(settings) } }], services: [{ id: 'piano', values: { name: 'Owner piano', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1","level4"]', planIds: '["monthly"]' }, curriculum: { level4: ['book'] } }], plans: [{ id: 'monthly', values: { name: 'Owner monthly', price: '50' } }], teachers: [{ id: 'do-not-map' }], locations: [{ id: 'do-not-bind' }], calendarPolicy: [{ id: 'do-not-copy' }] }
}
const context = { sourceConfirmed: true, accountRevision: 0, accountSetup: null }
test('reviewed complete catalogue produces an isolated exact local draft, not a save envelope', () => {
  const { schoolCatalogueTransferReview } = createHarness().load('lib/school-catalogue-transfer-review.ts')
  const setup = fixture(); let raw = JSON.stringify({ setup, snapshot: { people: ['private-roster'] } }), reads = 0
  const storage = { getItem: () => { reads++; return raw } }
  const result = schoolCatalogueTransferReview(storage, context)
  assert.equal(reads, 1)
  assert.equal(result.readyForDraft, true)
  assert.deepEqual(JSON.parse(JSON.stringify(result.catalogueDraft)), { school: setup.school, services: setup.services, plans: setup.plans })
  for (const value of ['do-not-map', 'do-not-bind', 'do-not-copy', 'private-roster']) assert.equal(JSON.stringify(result).includes(value), false)
  assert.equal(result.sourceUnchanged(storage), true)
  raw += ' '
  assert.equal(result.sourceUnchanged(storage), false)
  result.catalogueDraft.services[0].values.name = 'Changed draft'
  assert.equal(setup.services[0].values.name, 'Owner piano')
})
test('unknown legacy choices, missing references, identity collisions and existing accounts block drafts', () => {
  const { schoolCatalogueTransferReview } = createHarness().load('lib/school-catalogue-transfer-review.ts')
  for (const mutate of [
    setup => { delete setup.school[0].values.catalogueSettings },
    setup => { setup.services[0].curriculum.level4 = ['missing'] },
    setup => { setup.services[0].values.planIds = '["missing"]' },
    setup => { setup.services.push(setup.services[0]) },
    setup => { setup.school[0].values.timezone = '' },
    setup => { setup.services[0].values.formats = '["made-up"]' },
    setup => { setup.services[0].values.levelIds = '["level9"]' },
  ]) {
    const setup = fixture(); mutate(setup)
    const result = schoolCatalogueTransferReview({ getItem: () => JSON.stringify({ setup }) }, context)
    assert.equal(result.readyForDraft, false); assert.equal(result.catalogueDraft, null); assert.ok(result.blockers.length)
  }
  for (const changed of [{ sourceConfirmed: false }, { accountRevision: 1 }, { accountSetup: {} }, { accountSetup: undefined }]) {
    const result = schoolCatalogueTransferReview({ getItem: () => JSON.stringify({ setup: fixture() }) }, { ...context, ...changed })
    assert.equal(result.catalogueDraft, null)
  }
})
test('malformed references fail closed, and oversized exact choices are not silently truncated', () => {
  const { schoolCatalogueTransferReview } = createHarness().load('lib/school-catalogue-transfer-review.ts')
  const setup = fixture()
  setup.services[0].values.planIds = '{}'
  assert.throws(() => schoolCatalogueTransferReview({ getItem: () => JSON.stringify({ setup }) }, context), /references require review/)
  setup.services[0].values.planIds = '["monthly"]'
  setup.services[0].values.description = 'x'.repeat(1_900_000)
  const result = schoolCatalogueTransferReview({ getItem: () => JSON.stringify({ setup }) }, context)
  assert.equal(result.catalogueDraft, null)
  assert.ok(result.blockers.some(message => message.includes('size allowance')))
})
test('readable older choices open for repair without becoming a save-ready draft or receiving defaults', () => {
  const { schoolCatalogueTransferReview } = createHarness().load('lib/school-catalogue-transfer-review.ts')
  const setup = fixture()
  delete setup.school[0].values.catalogueSettings
  setup.school[0].values.timezone = ''
  setup.services[0].values.planIds = '["missing"]'
  const raw = JSON.stringify({ setup })
  const review = schoolCatalogueTransferReview({ getItem: () => raw }, context)
  assert.equal(review.readyForDraft, false)
  assert.equal(review.catalogueDraft, null)
  assert.deepEqual(JSON.parse(JSON.stringify(review.repairDraft)), { school: setup.school, services: setup.services, plans: setup.plans })
  assert.equal(review.repairDraft.school[0].values.catalogueSettings, undefined)
  assert.deepEqual(Array.from(review.repairDraft.services[0].curriculum.level4), ['book'])
  assert.equal(review.sourceUnchanged({ getItem: () => raw }), true)
  for (const changed of [{ sourceConfirmed: false }, { accountRevision: 1 }, { accountSetup: {} }]) {
    assert.equal(schoolCatalogueTransferReview({ getItem: () => raw }, { ...context, ...changed }).repairDraft, null)
  }
  setup.services.push(setup.services[0])
  assert.equal(schoolCatalogueTransferReview({ getItem: () => JSON.stringify({ setup }) }, context).repairDraft, null)
})