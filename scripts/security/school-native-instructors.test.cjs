/* eslint-disable @typescript-eslint/no-require-imports -- Offline native identity contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const a = '10000000-0000-0000-0000-000000000001', b = '10000000-0000-0000-0000-000000000002'

test('native instructor selection uses unique gateway person IDs even when display names match', () => {
  const { readNativeInstructors, nativeInstructorError } = createHarness().load('lib/school-native-instructors.ts')
  const instructors = readNativeInstructors([{ id: a, name: ' Same name ' }, { id: b, name: 'Same name' }])
  assert.equal(instructors[0].name, instructors[1].name)
  assert.equal(nativeInstructorError(b, instructors, [{ id: a }]), null)
  assert.match(nativeInstructorError(a, instructors, [{ id: a }]), /already has/)
  assert.equal(nativeInstructorError(a, instructors, [{ id: a }], a), null)
  assert.match(nativeInstructorError(b, instructors, [{ id: a }], a), /cannot be reassigned/)
  for (const id of ['', 'Same name', 'random-generated-id']) assert.match(nativeInstructorError(id, instructors, []), /Choose an available/)
  assert.match(nativeInstructorError(a, [], [{ id: a }], a), /Choose an available/)
})

test('missing, duplicate and malformed instructor lists fail closed without generating fallback people', () => {
  const { readNativeInstructors } = createHarness().load('lib/school-native-instructors.ts')
  assert.deepEqual(JSON.parse(JSON.stringify(readNativeInstructors([]))), [])
  for (const value of [undefined, null, {}, [{ id: a, name: 'Teacher' }, { id: a, name: 'Other name' }], [{ id: 'not-native', name: 'Teacher' }], [{ id: a, name: '' }]]) assert.throws(() => readNativeInstructors(value))
})