/* eslint-disable @typescript-eslint/no-require-imports -- Local synthetic fixtures only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
function load(file, dependencies = {}) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new vm.Script(code).runInNewContext({ module: loaded, exports: loaded.exports, require(id) {
    if (!(id in dependencies)) throw new Error(`Unexpected dependency ${id}`)
    return dependencies[id]
  } })
  return loaded.exports
}
const { groupContactFamilies, inquiryStudents } = load('lib/family-list.ts')
const plain = value => JSON.parse(JSON.stringify(value))
const reviewContacts = require('./fixtures/contact-list-review.cjs')
const { contactViewGroups, mapContactViewSelection, contactViewSelectionCount } = load('lib/contact-list-views.ts', { './family-list': { groupContactFamilies } })
test('family groups preserve ascending and descending contact sort instead of fixture order', () => {
  const ascending = [...reviewContacts].sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name))
  for (const matches of [ascending, [...ascending].reverse()]) {
    const ranks = new Map(matches.map((contact, index) => [contact.id, index]))
    const groups = contactViewGroups(matches, reviewContacts, 'family')
    const positions = groups.map(group => Math.min(...group.selectionRows.map(contact => ranks.get(contact.id))))
    assert.deepEqual(plain(positions), [...positions].sort((a, b) => a - b))
    assert.equal(groups[0].selectionRows.some(contact => contact.id === matches[0].id), true)
  }
  assert.equal(contactViewGroups(ascending, reviewContacts, 'family')[0].parent.id, 'mock-jules')
})
test('grouping preserves all roles and solo contacts with each family head shown once', () => {
  const flat = contactViewGroups(reviewContacts, reviewContacts, 'none')
  assert.equal(flat.length, reviewContacts.length)
  assert.deepEqual(plain(flat.map(group => group.parent.id)), reviewContacts.map(contact => contact.id))
  const families = contactViewGroups(reviewContacts, reviewContacts, 'family')
  const shown = families.flatMap(group => [group.parent, ...group.members.filter(member => member.id !== group.parent?.id)].filter(Boolean))
  assert.equal(shown.length, reviewContacts.length)
  assert.equal(new Set(shown.map(contact => contact.id)).size, reviewContacts.length)
  for (const id of ['mock-avery', 'mock-morgan', 'mock-robin', 'mock-drew']) assert.ok(families.some(group => group.parent?.id === id))
  const ethan = reviewContacts.find(contact => contact.id === 'mock-ethan')
  const result = contactViewGroups([ethan], reviewContacts, 'family')
  assert.equal(result.length, 1)
  assert.equal(result[0].parent.id, 'mock-sam')
  // A matched minor cannot receive, so the Kim account holders carry the selection.
  assert.deepEqual(plain(result[0].selectionRows.map(contact => contact.id)), ['mock-sam', 'mock-jamie'])
  assert.deepEqual(plain(contactViewGroups([ethan], reviewContacts, 'none')[0].selectionRows.map(row => row.id)), ['mock-ethan'])
  assert.ok(result[0].members.some(contact => contact.id === 'mock-sophie'))
  assert.deepEqual(plain(contactViewGroups([ethan], reviewContacts, 'none')[0].members.map(contact => contact.id)), ['mock-ethan'])
})
test('Contacts groups only explicit account IDs, retaining every real selectable contact', () => {
  const rows = [
    { id: 'emma', account_id: 'family', account_holder_name: 'Jane' },
    { id: 'noah', account_id: 'family', account_holder_name: 'Jane' },
    { id: 'other', account_id: 'another', account_holder_name: 'Jane' },
    { id: 'unlinked', account_holder_name: 'Jane' },
    { id: 'staff', account_id: 'family', account_holder_name: 'Jane', staff_id: 'staff' },
    { id: 'booking', account_id: 'family', account_holder_name: 'Jane', custom_fields: { contact_kind: 'booking' } },
  ]
  const groups = groupContactFamilies(rows)
  assert.equal(groups.length, 5)
  assert.deepEqual(plain(groups[0].members.map(row => row.id)), ['emma', 'noah'])
  assert.equal(groups[0].holder, 'Jane')
  assert.equal(groups[2].holder, null)
  assert.equal(groups.flatMap(group => group.members).length, rows.length)
  assert.deepEqual(plain(groupContactFamilies([rows[1]])[0].members), [rows[1]], 'Filtered-out siblings are not silently selected')
})
test('explicit accounts group even when a holder name is missing; pagination never splits siblings', () => {
  const rows = [{ id: 'one', account_id: 'a' }, { id: 'solo' }, { id: 'two', account_id: 'a' }]
  const groups = groupContactFamilies(rows)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].holder, 'Account holder')
  assert.deepEqual(plain(groups.slice(0, 1).flatMap(group => group.members.map(row => row.id))), ['one', 'two'])
})
test('Contacts uses atomic filtered-family selection, keeping drawers and transport unchanged', () => {
  const page = fs.readFileSync(path.join(root, 'app/dashboard/contacts/page.tsx'), 'utf8')
  assert.match(page, /contactViewGroups\(sortedDisplayed, contacts, contactView\)/)
  assert.match(page, /viewGroups\.slice\(\(currentPage - 1\) \* pageSize, currentPage \* pageSize\)/)
  assert.doesNotMatch(page, /isMessageTarget/)
  // The family row toggles its recipients when no single holder row exists.
  assert.match(page, /onToggleMembers=\{\(members, checked\) =>/)
  assert.match(page, /matchesContactFilters\(contact, appliedFilters\)/)
  assert.match(page, /<LiveContactPanel/)
  assert.match(page, /sortedDisplayed\.findIndex\(row => row.id === contact.id\)/)
})
test('Leads uses canonical student requests, not duplicate legacy projections', () => {
  const students = inquiryStudents({ student_requests: [
    { name: 'Emma', program: 'Piano' }, { name: 'Noah', program: 'Drums' },
  ], student_name: 'Emma', siblings: [{ name: 'Noah' }] }, 'Jane')
  assert.deepEqual(plain(students.map(student => student.name)), ['Emma', 'Noah'])
  assert.equal(students[1].program, 'Drums')
  assert.deepEqual(plain(inquiryStudents({ student_requests: [], student_name: 'Old' }, 'Jane')), [])
})
test('self inquiries use contact identity; legacy siblings are displayed once', () => {
  assert.equal(inquiryStudents({ student_requests: [{ classes_for_myself: true, name: 'Old' }] }, 'Jane')[0].name, 'Jane')
  assert.equal(inquiryStudents({ student_requests: [{ classes_for_myself: true }] }, 'Jane')[0].self, true)
  assert.deepEqual(plain(inquiryStudents({ student_name: 'Emma', family_members: [{ name: 'Noah' }], siblings: [{ name: 'Noah' }] }, 'Jane').map(student => student.name)), ['Emma', 'Noah'])
  assert.deepEqual(plain(inquiryStudents({ student_requests: [null, {}, { name: '   ' }] }, 'Jane')), [])
})
test('SMS siblings with differently formatted manager phone receive one destination', () => {
  const { resolveCommunicationRecipients } = load('lib/communication-recipients.ts')
  const children = ['emma', 'noah'].map((id, index) => ({ id, first_name: id, phone: '+12025550999', students: [{ is_minor: true, accounts: { name: 'Jane', phone: index ? '+1 202 555 0101' : '(202) 555-0101' } }] }))
  const result = resolveCommunicationRecipients(children, 'sms')
  assert.equal(result.recipients.length, 1)
  assert.equal(result.recipients[0].destination, '+12025550101')
  assert.deepEqual(plain(result.recipients[0].contactIds), ['emma', 'noah'])
})
test('a family whose account-holder row is unresolvable stays selectable', () => {
  // Real payloads can omit the holder person (account_holders carries no person_id
  // and account_holder_person_id is null for 0 or 2+ holders). Losing every checkbox
  // in the family is worse than falling back to the matched rows.
  const rows = [
    { id: 'kid-a', tenant_id: 't', account_id: 'acct', account_holder_name: 'Jane Smith', is_student: true, is_minor: true },
    { id: 'kid-b', tenant_id: 't', account_id: 'acct', account_holder_name: 'Jane Smith', is_student: true, is_minor: true },
  ]
  const groups = contactViewGroups(rows, rows, 'family')
  assert.equal(groups.length, 1)
  assert.equal(groups[0].parent, undefined)
  assert.deepEqual(plain(groups[0].selectionRows.map(contact => contact.id)), ['kid-a', 'kid-b'])
})

test('a payer whose own row routes to the account is still the family selection', () => {
  // Imported payer rows often carry message_routing 'account_holder' because that is
  // what they are. Routing it to the account resolves to themselves, so the holder
  // must stay selectable and the child must not.
  const rows = [
    { id: 'parent', tenant_id: 't', account_id: 'acct', account_holder_person_id: 'parent', message_routing: 'account_holder', is_student: true },
    { id: 'child', tenant_id: 't', account_id: 'acct', account_holder_person_id: 'parent', account_holder_name: 'Jane Smith', is_student: true, is_minor: true },
  ]
  const groups = contactViewGroups(rows, rows, 'family')
  assert.equal(groups.length, 1)
  assert.equal(groups[0].parent.id, 'parent')
  assert.deepEqual(plain(groups[0].selectionRows.map(contact => contact.id)), ['parent'])
})

// Presentation roles must not depend on delivery configuration.
test('family selection is unchanged by minor/routing flags, including adult non-holder students', () => {
  const rows = reviewContacts.map(row => ({ ...row, is_minor: true, message_routing: 'account_holder' }))
  const family = contactViewGroups(rows.filter(row => row.id === 'mock-ethan'), rows, 'family')[0]
  assert.deepEqual(plain(family.selectionRows.map(row => row.id)), ['mock-sam', 'mock-jamie'])
  const table = fs.readFileSync(path.join(root, 'components/contacts/FamilyListTable.tsx'), 'utf8')
  // One selector per family. A holder row inside the family is not its own selection.
  assert.doesNotMatch(table, /selection: source && member\.row/)
  assert.match(table, /showCheckbox: group => realRows\(group\)\.length > 0/)
  assert.doesNotMatch(table, /isMessageTarget|routesToAccountHolder/)
})

test('three selected families map to six students and back, scoped by account and tenant', () => {
  const rows = Array.from({ length: 3 }, (_, i) => [
    { id: `holder-${i}`, tenant_id: 't', account_id: `a-${i}`, account_holder_name: `Holder ${i}`, account_holder_person_id: `holder-${i}`, is_student: false },
    ...[0, 1].map(j => ({ id: `kid-${i}-${j}`, tenant_id: 't', account_id: `a-${i}`, account_holder_name: `Holder ${i}`, account_holder_person_id: `holder-${i}`, is_student: true })),
  ]).flat()
  rows.push({ id: 'foreign', tenant_id: 'other', account_id: 'a-0', account_holder_name: 'Other', is_student: true })
  const selected = new Set(['holder-0', 'holder-1', 'holder-2'])
  const students = mapContactViewSelection(rows, selected, 'family', 'none')
  assert.equal(students.size, 6)
  assert.equal(students.has('foreign'), false)
  assert.equal(contactViewSelectionCount(rows, students, 'none'), 6)
  const families = mapContactViewSelection(rows, students, 'none', 'family')
  assert.deepEqual([...families].sort(), [...selected].sort())
  assert.equal(contactViewSelectionCount(rows, families, 'family'), 3)
  assert.equal(contactViewSelectionCount(rows, mapContactViewSelection(rows, new Set(['kid-0-0']), 'none', 'family'), 'family'), 1)
})
test('account-summary selection counts once and maps to every student, not just a search match', () => {
  const rows = [0, 1].map(i => ({ id: `kid-${i}`, tenant_id: 't', account_id: 'a', account_holder_name: 'Holder', is_student: true }))
  const selected = new Set(['kid-0'])
  assert.equal(contactViewSelectionCount(rows, selected, 'family'), 1)
  assert.deepEqual([...mapContactViewSelection(rows, selected, 'family', 'none')].sort(), ['kid-0', 'kid-1'])
  assert.equal(contactViewSelectionCount(rows, mapContactViewSelection(rows, new Set(rows.map(row => row.id)), 'none', 'family'), 'family'), 1)
})

test('standalone contacts and accounts without recorded students retain visible record selections', () => {
  const rows = [
    { id: 'standalone', tenant_id: 't', is_student: false },
    { id: 'adult', tenant_id: 't', account_id: 'adult-account', account_holder_name: 'Adult', is_student: false },
  ]
  const selected = new Set(rows.map(row => row.id))
  const students = mapContactViewSelection(rows, selected, 'family', 'none')
  assert.deepEqual([...students].sort(), [...selected].sort())
  assert.deepEqual([...mapContactViewSelection(rows, students, 'none', 'family')].sort(), [...selected].sort())
  assert.equal(contactViewSelectionCount(rows, selected, 'family'), 2)
  assert.equal(mapContactViewSelection(rows, new Set(), 'none', 'family').size, 0)
})

test('a person who holds two accounts is listed once, inside the family with dependents', () => {
  const contacts = [
    { id: 'collin', tenant_id: 't', first_name: 'Collin', last_name: 'Franks', staff_id: 'staff-1', student_id: 'student-collin', is_student: true,
      account_id: 'shell', family_account_id: 'shell', account_holder_name: 'Collin Franks',
      account_holders: [{ person_id: 'collin', account_id: 'shell', name: 'Collin Franks' }] },
    { id: 'aiden', tenant_id: 't', first_name: 'Aiden', last_name: 'Franks', student_id: 'student-aiden', is_student: true,
      account_id: 'franks', family_account_id: 'franks', account_holder_person_id: 'collin', account_holder_name: 'Collin Franks',
      account_holders: [{ person_id: 'collin', account_id: 'franks', name: 'Collin Franks' }] },
  ]
  const groups = contactViewGroups(contacts, contacts, 'family')
  const withCollin = groups.filter(group => group.parent?.id === 'collin' || group.members.some(member => member.id === 'collin'))
  assert.equal(withCollin.length, 1)
  assert.deepEqual(plain(withCollin[0].members.map(member => member.id)).sort(), ['aiden', 'collin'])
  assert.equal(withCollin[0].parent.id, 'collin')
  // A solo family with no dependents elsewhere is still shown.
  const solo = [{ id: 'solo', tenant_id: 't', first_name: 'Solo', last_name: 'Person', student_id: 'student-solo', is_student: true, account_id: 'solo', family_account_id: 'solo', account_holder_name: 'Solo Person', account_holders: [{ person_id: 'solo', account_id: 'solo', name: 'Solo Person' }] }]
  assert.equal(contactViewGroups(solo, solo, 'family').length, 1)
})

test('a holder who also holds a shell account is listed once even when the shell lists them as holder', () => {
  const shellHolder = { person_id: 'collin', account_id: 'shell', name: 'Collin Franks' }
  const contacts = [
    { id: 'collin', tenant_id: 't', first_name: 'Collin', last_name: 'Franks', staff_id: 'staff-1', student_id: 'student-collin', is_student: true,
      account_id: 'shell', family_account_id: 'shell', account_holder_name: 'Collin Franks', account_holders: [shellHolder] },
    { id: 'aiden', tenant_id: 't', first_name: 'Aiden', last_name: 'Franks', student_id: 'student-aiden', is_student: true,
      account_id: 'franks', family_account_id: 'franks', account_holder_person_id: 'collin', account_holder_name: 'Collin Franks',
      account_holders: [{ person_id: 'collin', account_id: 'franks', name: 'Collin Franks' }] },
  ]
  const groups = contactViewGroups(contacts, contacts, 'family')
  const where = groups.filter(group => group.parent?.id === 'collin' || group.members.some(member => member.id === 'collin'))
  assert.equal(where.length, 1)
  assert.deepEqual(plain(where[0].members.map(member => member.id)).sort(), ['aiden', 'collin'])
})

test('an adult learner who is their own account holder keeps one row in that family', () => {
  const contacts = [
    { id: 'adult', tenant_id: 't', first_name: 'Adult', last_name: 'Learner', student_id: 'student-adult', is_student: true,
      account_id: 'adult', family_account_id: 'adult', account_holder_name: 'Adult Learner', account_holders: [{ person_id: 'adult', account_id: 'adult', name: 'Adult Learner' }] },
    { id: 'child', tenant_id: 't', first_name: 'Child', last_name: 'Learner', student_id: 'student-child', is_student: true,
      account_id: 'adult', family_account_id: 'adult', account_holder_person_id: 'adult', account_holder_name: 'Adult Learner' },
  ]
  const groups = contactViewGroups(contacts, contacts, 'family')
  assert.equal(groups.length, 1)
  assert.deepEqual(plain(groups[0].members.map(member => member.id)).sort(), ['adult', 'child'])
})
