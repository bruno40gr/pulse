/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic family regressions. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const family = () => {
  const holders = [
    { person_id: 'primary', name: 'Primary Example', is_primary: true, phone: '2025550100' },
    { person_id: 'second', name: 'Second Example', is_primary: false, phone: '2025550101' },
  ]
  const person = (id, phone, student) => ({ id, tenant_id: HEAD, first_name: id, last_name: 'Example', phone,
    is_student: student, account_id: student ? 'family' : null, account_holder_person_id: null,
    account_holders: student ? holders : [], account_holder_name: student ? 'Primary Example' : null,
    account_holder_phone: student ? holders[0].phone : null, message_routing: student ? 'account_holder' : null })
  return { holders, people: [person('learner', '2025550102', true), person('sibling', null, true),
    person('primary', '2025550100', false), person('second', '2025550101', false)] }
}

test('multiple holders use the explicit primary as header exactly once, including search and reversed holder order', () => {
  for (const reverse of [false, true]) {
    const { people, holders } = family()
    if (reverse) holders.reverse()
    const before = JSON.stringify(people)
    const { contactViewGroups } = createHarness().load('lib/contact-list-views.ts')
    for (const matches of [people, [people[0]], [people[3]]]) {
      const groups = contactViewGroups(matches, people, 'family')
      assert.equal(groups.length, 1)
      const group = groups[0]
      assert.equal(group.parent.id, 'primary')
      const visible = [group.parent, ...group.members.filter(member => member.id !== group.parent.id)]
      assert.equal(visible.filter(member => member.id === 'primary').length, 1)
      assert.equal(visible.filter(member => member.id === 'second').length, 1)
    }
    assert.equal(JSON.stringify(people), before)
  }
})

test('family panels retain each saved personal phone, including holder-routed learners, and never borrow a household phone', () => {
  const { people, holders } = family()
  const h = createHarness()
  const before = JSON.stringify(people)
  const rows = h.load('lib/profile-family-members.ts').profileFamilyMembers(
    [...people, { ...people[0], id: 'foreign', tenant_id: DEMO }], holders, HEAD, 'primary')
  assert.equal(rows.find(row => row.person?.id === 'learner').phone, '2025550102')
  assert.equal(rows.find(row => row.person?.id === 'sibling').phone, null)
  assert.equal(rows.find(row => row.person?.id === 'second').phone, '2025550101')
  assert.equal(rows.some(row => row.person?.id === 'foreign'), false)
  assert.equal(h.load('lib/contact-presentation.ts').contactDestination(people[0]).phone, '2025550100')
  assert.equal(JSON.stringify(people), before)
})

test('personal member phone comes from the person even when a holder summary disagrees', () => {
  const { people, holders } = family()
  holders[1].phone = holders[0].phone
  holders[1].email = 'wrong@example.invalid'
  people[3].email = 'second@example.invalid'
  const rows = createHarness().load('lib/profile-family-members.ts').profileFamilyMembers(people, holders, HEAD, 'primary')
  assert.equal(rows.find(row => row.person?.id === 'second').phone, '2025550101')
  assert.equal(rows.find(row => row.person?.id === 'second').email, 'second@example.invalid')
  assert.equal(rows.find(row => row.person?.id === 'sibling').email, null)
})

test('table and panel render saved personal phones without using delivery routing as visibility', () => {
  const source = file => readFileSync(resolve(__dirname, '../..', file), 'utf8')
  const phoneColumn = source('app/dashboard/contacts/page.tsx').split("id: 'phone'")[1].split("id: 'email'")[0]
  assert.match(phoneColumn, /const phone = contact\.phone/)
  assert.doesNotMatch(phoneColumn, /contactDestination|usesAccountHolder|holder \?/)
  const panel = source('components/contacts/LiveContactPanel.tsx')
  assert.match(panel, /<ResponsiveDataTable rows=\{familyRows\}/)
  for (const header of ['Name', 'Role', 'Phone', 'Email']) assert.ok(panel.includes(`header: '${header}'`))
  assert.match(panel, /formatPhoneNumber\(member.phone\)/)
  assert.match(panel, /render: member => member.email/)
})