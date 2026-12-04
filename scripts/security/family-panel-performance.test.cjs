/* eslint-disable @typescript-eslint/no-require-imports -- Offline family panel regressions. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('a family member row carries the relationship that was actually saved', () => {
  const h = createHarness()
  const { familyMemberLinks } = h.load('lib/family-member-links.ts')
  const links = familyMemberLinks([
    { account_id: 'family', relationship: 'Sibling', is_primary: false, students: { person_id: 'mia' } },
    { account_id: 'shell', relationship: 'Child', is_primary: true, students: [{ person_id: 'mia' }] },
    { account_id: 'family', relationship: null, is_primary: null, students: { person_id: 'leo' } },
    // Rows that cannot name a person are skipped rather than guessed from a name.
    { account_id: 'family', relationship: 'Child', students: null },
    { relationship: 'Child', students: { person_id: 'mia' } },
  ])
  // Values cross a vm boundary, so compare the plain JSON shape.
  const plain = value => JSON.parse(JSON.stringify(value))
  assert.deepEqual(plain([...links.keys()]), ['mia', 'leo'])
  assert.deepEqual(plain(links.get('mia')), [
    { account_id: 'family', relationship: 'Sibling', is_primary: false },
    { account_id: 'shell', relationship: 'Child', is_primary: true },
  ])
  assert.deepEqual(plain(links.get('leo')), [{ account_id: 'family', relationship: null, is_primary: false }])
})

test('the family endpoint returns its own members with their saved relationships', () => {
  const route = source('app/api/contacts/family/route.ts')
  // One family's people, keyed off the family group, never the roster.
  assert.match(route, /\.in\('students\.account_id', \[\.\.\.group\]\)/)
  assert.match(route, /family_links: linksByPerson\.get\(String\(person\.id\)\) \|\| \[\]/)
  assert.match(route, /\.in\('account_id', \[\.\.\.group\]\)/)
  // A missing link table degrades to no relationship; it never hides the members.
  assert.match(route, /familyMemberLinks\(linkRows\.error \? \[\]/)
})

test('the family panel opens one family and never downloads the contact roster', () => {
  const panel = source('components/contacts/LiveFamilyManagement.tsx')
  assert.doesNotMatch(panel, /\/api\/contacts\?/)
  assert.doesNotMatch(panel, /ensurePeople|membersForAccount|peopleLoaded/)
  assert.match(panel, /!Array\.isArray\(directory\.members\)/)
  assert.doesNotMatch(panel, /@\/beta-source/)
})

test('a saved account holder joins the profile card from the save response', () => {
  const panel = source('components/contacts/LiveFamilyManagement.tsx')
  assert.match(panel, /const savedId = typeof result\?\.personId === 'string' \? result\.personId : ''/)
  assert.match(panel, /onMemberChange\?\.\(\{ id: savedId/)
  // The same response drops a removed holder instead of leaving the row behind.
  assert.match(panel, /'manager-unlink', 'unlink-child'\]\.includes\(kind\)/)
  assert.match(panel, /\}, !kind\.includes\('unlink'\)\)/)
  const profile = source('components/contacts/LiveContactPanel.tsx')
  assert.match(profile, /onMemberChange=\{applyMemberChange\}/)
  assert.match(profile, /present\s*\n?\s*\? \[\.\.\.current\.filter\(row => row\.id !== member\.id\), member\]/)
  // The card renders the saved row without asking the server for the family again.
  assert.match(profile, /savedFamilyMembers\.filter\(saved => !familyMembers\.some\(member => member\.person\?\.id === saved\.id\)\)/)
  assert.match(profile, /const familyRows = \[/)
})

test('the picker does not re-filter a list the server already matched', () => {
  const picker = source('components/contacts/ParticipantPicker.tsx')
  assert.match(picker, /const matches = serverSearch \? options : options\.filter/)
  assert.match(picker, /emptyContent=\{query\.trim\(\) \? 'No contacts match your search\.' : serverSearch \? 'Search for a contact\.'/)
})
