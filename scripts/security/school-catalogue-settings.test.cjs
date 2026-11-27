/* eslint-disable @typescript-eslint/no-require-imports -- Offline persistence contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

test('catalogue settings survive serialization without overwriting school identity, services or curriculum', () => {
  const harness = createHarness()
  const { readCatalogueSettings, withCatalogueSettings } = harness.load('lib/school-catalogue-settings.ts')
  const { createDiscounts } = harness.load('beta-source/app/content-studio-prototype/school-setup/setup-content.ts')
  const setup = { school: [{ id: 'native-school', values: { name: 'Owner academy', timezone: 'Europe/London', email: 'owner@example.test' } }], services: [{ id: 's', values: { durations: '30, 60', formats: '["private","semi"]' }, curriculum: { level4: ['book'] } }] }
  const settings = { version: 1, enabledLevels: ['level1', 'level4'], materials: [{ id: 'book', name: 'Owner book', cost: '12.50', fileName: 'lesson.pdf', fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }], discounts: [], discountPolicy: { combination: 'combine', order: 'fixed-first' } }
  assert.equal(readCatalogueSettings(setup), null)
  const next = withCatalogueSettings(setup, settings, { level1: 'Foundation', level4: 'Mastery' })
  assert.deepEqual(JSON.parse(JSON.stringify(readCatalogueSettings(JSON.parse(JSON.stringify(next))))), settings)
  assert.equal(next.school[0].id, 'native-school')
  assert.equal(next.school[0].values.timezone, 'Europe/London')
  assert.equal(next.school[0].values.level4, 'Mastery')
  assert.deepEqual(next.services, setup.services)
  assert.equal(setup.school[0].values.catalogueSettings, undefined)
  const discounted = withCatalogueSettings(next, { ...settings, discounts: createDiscounts('configured') }, {})
  assert.deepEqual(JSON.parse(JSON.stringify(readCatalogueSettings(discounted).discounts)), JSON.parse(JSON.stringify(createDiscounts('configured'))))
  for (const invalid of [{ ...settings, enabledLevels: [] }, { ...settings, enabledLevels: ['made-up'] }, { ...settings, materials: [{ id: 'bad', name: '', cost: '-1' }] }, { ...settings, discountPolicy: { combination: 'invented' } }]) assert.throws(() => withCatalogueSettings(setup, invalid, {}))
  assert.throws(() => readCatalogueSettings({ school: [{ values: { catalogueSettings: '{' } }] }))
})

test('material attachments reject unsafe links, non-PDF payloads and account-envelope oversize', () => {
  const { materialAttachmentError, cataloguePdfLimit } = createHarness().load('lib/school-catalogue-settings.ts')
  const material = { id: 'book', name: 'Book', cost: '1.00' }
  assert.equal(materialAttachmentError(material), null)
  assert.equal(materialAttachmentError({ ...material, fileName: 'lesson.pdf', fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }), null)
  for (const extra of [
    { fileName: 'lesson.pdf', fileUrl: 'javascript:alert(1)' },
    { fileName: 'lesson.pdf', fileUrl: 'data:text/html;base64,JVBERi0xLjQK' },
    { fileName: 'lesson.pdf', fileUrl: 'data:application/pdf;base64,QQ==' },
    { fileName: 'lesson.html', fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK' },
    { fileName: 'missing.pdf' },
    { fileName: 'large.pdf', fileUrl: 'data:application/pdf;base64,JVBERi0x' + 'A'.repeat(cataloguePdfLimit * 2) },
    { sourceUrl: 'javascript:alert(1)' }, { sourceUrl: 'https://user:secret@example.test/book' }, { publisher: {} },
  ]) assert.ok(materialAttachmentError({ ...material, ...extra }))
  assert.equal(materialAttachmentError({ ...material, sourceUrl: 'https://example.test/book' }), null)
})