/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic TypeScript VM harness. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const crypto = require('node:crypto')
const root = path.resolve(__dirname, '../..')
function load(file) {
  const exports = {}
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const localRequire = id => id.startsWith('.') ? load(path.posix.join(path.posix.dirname(file), `${id}.ts`)) : {}
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, module: { exports }, require: localRequire, crypto: { randomUUID: () => crypto.randomUUID() } })
  return exports
}
const { createOpportunities } = load('beta-source/lib/academy-opportunities.ts')
const people = [{ id: 'sophie', name: 'Sophie Kim', email: 'sophie@example.invalid', family: 'Kim', roles: ['Student'], enrolled: true, customer: false }]
const create = (interest, extra = {}) => createOpportunities([], people, { personIds: ['sophie'], interest, category: 'Lesson requests', origin: 'staff_initiated', followUp: '', note: '', ...extra })

test('a camp opportunity stays a dated-event interest, even when its name mentions band', () => {
  const { inquiries } = create('Band Camp', { camp: true })
  assert.equal(inquiries.length, 1)
  assert.equal(inquiries[0].interest, 'Band Camp')
  assert.equal(inquiries[0].category, 'Lesson requests')
  assert.equal(inquiries[0].serviceType, undefined)
  assert.equal(inquiries[0].programId, undefined)
  assert.equal(inquiries[0].bandId, undefined)
})

test('band and ensemble interests still establish band intent', () => {
  for (const interest of ['Band', 'Junior Ensemble']) {
    const { inquiries } = create(interest)
    assert.equal(inquiries[0].serviceType, 'band', interest)
  }
})

test('the same camper keeps one open opportunity per camp', () => {
  const first = create('Christmas Carols Camp', { camp: true })
  const second = createOpportunities(first.inquiries, people, { personIds: ['sophie'], interest: 'Christmas Carols Camp', category: 'Lesson requests', origin: 'staff_initiated', camp: true, followUp: '', note: '' })
  assert.equal(second.created, 0)
  assert.equal(second.reused.length, 1)
  assert.equal(second.inquiries.length, 1)
})
