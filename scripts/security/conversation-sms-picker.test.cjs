/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic recipient identities only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { bandRecipientIds, eligibleSmsPickerSelection, smsPickerFamilyPhones, smsPickerFamilySelection, smsPickerGroups, smsPickerMatches } = createHarness().load('lib/conversation-sms-picker.ts')
const person = (id, name, phone, role, family = 'example') => ({ id, name, phone, email: '', student: '',
  smsPicker: { name, phone, isStudent: role === 'student', families: [{ id: family, role }] } })
const people = [person('co-holder', 'Riley Other', '', 'holder'), person('child', 'Casey Example', '', 'student'),
  person('primary', 'Morgan Example', '+12025550102', 'primary')]
test('a match on any member returns the whole family with the primary holder first', () => {
  const groups = smsPickerGroups(people)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].members.length, 3)
  for (const query of ['Morgan', 'OTHER', '  casey  ', 'Casey Example']) {
    assert.equal(groups.filter(group => group.members.some(person => smsPickerMatches(person, query))).length, 1)
  }
  assert.deepEqual(Array.from(groups[0].members, member => member.id), ['primary', 'co-holder', 'child'])
})
test('selection excludes missing and invalid numbers even when preselected or added in bulk', () => {
  const entries = [...people, person('invalid', 'Alex Example', 'unknown', 'student')]
  assert.deepEqual(Array.from(eligibleSmsPickerSelection(entries, ['child', 'co-holder', 'invalid', 'missing', 'primary', 'primary'])), ['primary'])
})
test('two families using the same number stay separate and keep distinct selection IDs', () => {
  const entries = [...people, person('other', 'Jamie Lee', '(202) 555-0102', 'primary', 'other')]
  assert.equal(smsPickerGroups(entries).length, 2)
  assert.deepEqual(Array.from(eligibleSmsPickerSelection(entries, ['primary', 'other'])), ['primary', 'other'])
})
test('a band resolves its members through stable person IDs and removes duplicates', () => {
  const contacts = [
    { ...people[0], id: 'person:student-a', profileId: 'student-a', smsContactId: 'student-a' },
    { ...people[1], id: 'person:student-b', profileId: 'student-b', smsContactId: 'student-b' },
    { ...people[2], id: 'person:student-c', profileId: 'student-c', smsContactId: 'student-c' },
  ]
  assert.deepEqual(Array.from(bandRecipientIds({ members: [
    { person_id: 'student-a' }, { person_id: 'student-a' }, { person_id: 'student-b' },
  ] }, contacts)), ['person:student-a', 'person:student-b'])
  assert.deepEqual(Array.from(bandRecipientIds({ members: [{ person_id: 'student-c' }] }, contacts)), ['person:student-c'])
  assert.deepEqual(Array.from(bandRecipientIds({ members: [{ person_id: 'not-in-directory' }] }, contacts)), [])
})
test('R1: selecting a family selects its holders, never its students', () => {
  const entries = [person('primary', 'Morgan Example', '+12025550102', 'primary'),
    person('co-holder', 'Riley Other', '+12025550188', 'holder'),
    person('child', 'Casey Example', '', 'student')]
  const groups = smsPickerGroups(entries)
  assert.deepEqual(Array.from(smsPickerFamilySelection(groups, entries, ['primary'])), ['primary', 'co-holder'])
  // A family without a co-holder produces exactly one destination.
  const single = entries.filter(entry => entry.id !== 'co-holder')
  assert.deepEqual(Array.from(smsPickerFamilySelection(smsPickerGroups(single), single, ['primary'])), ['primary'])
})

test('R2: the family row carries the household number, a member row only its own', () => {
  const entries = [person('primary', 'Morgan Example', '', 'primary'),
    person('co-holder', 'Riley Other', '+12025550188', 'holder'),
    person('child', 'Casey Example', '', 'student')]
  const phones = smsPickerFamilyPhones(smsPickerGroups(entries))
  assert.equal(phones.get('family:example'), '+12025550188')
  // The student owns no number, so they can never be selected as a destination.
  assert.deepEqual(Array.from(eligibleSmsPickerSelection(entries, ['child'])), [])
})
