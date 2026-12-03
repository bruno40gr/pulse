/* eslint-disable @typescript-eslint/no-require-imports -- Isolated presentation tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const kind = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../lib/contact-kind.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: kind, exports: kind.exports })
const mod = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../lib/contact-relationship.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: mod, exports: mod.exports, require: id => {
  if (id === './contact-kind') return kind.exports
  throw new Error(`Unexpected import: ${id}`)
} })
const badges = input => Array.from(mod.exports.contactRelationshipBadges(input))
const merge = input => Array.from(mod.exports.mergeRelationshipBadges(input))

test('enrollment relationships drive the badges, not imported lead statuses', () => {
  assert.deepEqual(badges({ enrollments: [{ status: 'active', plan_name: 'Monthly - Piano' }] }), ['Enrolled'])
  assert.deepEqual(badges({ enrollments: [{ status: 'ended', plan_name: 'Monthly - Piano' }] }), ['Disenrolled'])
  assert.deepEqual(badges({ enrollments: [{ status: 'ended', plan_name: 'À la carte - 30 Min Voice' }] }), ['À la carte'])
  assert.deepEqual(badges({ enrollments: [] }), [])
  assert.deepEqual(badges({ client_status: 'active' }), [])
  assert.deepEqual(badges({ client_status: 'prospect (follow up)' }), [])
})
test('an active subscription wins over older ended and one-off enrollments', () => {
  assert.deepEqual(badges({ enrollments: [
    { status: 'ended', plan_name: 'Monthly - Piano' },
    { status: 'ended', plan_name: 'A la carte - 30 Min Voice' },
    { status: 'active', plan_name: 'Monthly - Voice' },
  ] }), ['Enrolled'])
})
test('a la carte differs from service-only clients and can coexist with a service', () => {
  assert.deepEqual(badges({ enrollments: [{ status: 'ended', plan_name: 'A La Carte - Tiny Keys Group' }] }), ['À la carte'])
  assert.deepEqual(badges({ enrollments: [{ status: 'ended', service_type: 'studio booking' }] }), ['Service client'])
  assert.deepEqual(badges({ enrollments: [
    { status: 'ended', plan_name: 'A la carte - 30 Min Voice' },
    { status: 'ended', service_type: 'studio booking' },
  ] }), ['À la carte', 'Service client'])
})
test('Andrew-style Admin Staff band records are service relationships, not enrollments', () => {
  assert.deepEqual(badges({ enrollments: [{
    status: 'ended', service_type: 'band', instrument: 'Band', session_name: 'The Deeper Cuts',
    custom_fields: { instructor: 'Admin Staff', service_type: 'private' },
  }] }), ['Service client'])
})
test('combined records produce at most one lesson badge plus a service badge', () => {
  assert.deepEqual(merge([['Disenrolled'], ['Enrolled', 'Service client'], ['À la carte']]), ['Enrolled', 'Service client'])
  assert.deepEqual(merge([['Disenrolled'], ['À la carte'], ['Service client']]), ['À la carte', 'Service client'])
  assert.deepEqual(badges({ relationship_badges: [], enrollments: [{ status: 'active', plan_name: 'Monthly' }] }), [])
})