/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic, no network. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const source = file => readFileSync(resolve(__dirname, '../../', file), 'utf8')
const { createHarness } = require('./synthetic-harness.cjs')
const { CONTACT_TABLE_SCHEMA } = createHarness().load('lib/contact-table-preferences.ts')
const { normalizeTablePreferences } = createHarness().load('lib/table-preferences.ts')

test('contacts schema stores the sort it accepts', () => {
  assert.ok(CONTACT_TABLE_SCHEMA.sortKeys.includes('name'))
  const restored = normalizeTablePreferences({ columns: [...CONTACT_TABLE_SCHEMA.columnIds], density: 'compact', sort: { key: 'followUpNote', direction: 'desc' }, pageSize: 100 }, CONTACT_TABLE_SCHEMA)
  assert.deepEqual({ ...restored.sort }, { key: 'followUpNote', direction: 'desc' })
  assert.equal(restored.pageSize, 100)
  assert.equal(normalizeTablePreferences({ sort: { key: 'not-a-column', direction: 'desc' } }, CONTACT_TABLE_SCHEMA).sort.key, 'name')
})

test('every table with display controls writes its sort back to preferences', () => {
  const contacts = source('app/dashboard/contacts/page.tsx')
  assert.match(contacts, /onSortChange={nextSort => \{ setContactSort\(nextSort\); tablePreferences\.updatePreferences\(\{ \.\.\.tablePreferences\.preferences, sort: nextSort \}\) \}\}/)
  assert.match(contacts, /onPageSizeChange={size => \{[^}]*updatePreferences\(\{ \.\.\.tablePreferences\.preferences, pageSize: size \}\)/)
  const leads = source('components/leads/LeadsView.tsx')
  assert.match(leads, /updatePreferences\(\{ \.\.\.tablePreferences\.preferences, sort: nextSort \}\)/)
  assert.match(source('components/ui/TableDisplayControls.tsx'), /if \(!storageKey \|\| !changed\.current\) return/)
})

test('the notes hide-done view is remembered per account', () => {
  const notes = source('components/notes/DashboardNotes.tsx')
  assert.match(notes, /const saveView = \(patch: \{ showDone\?: boolean \}\) => \{/)
  assert.match(notes, /pulse_notes_view_v1:/)
  assert.match(notes, /if \(typeof parsed\?\.showDone === 'boolean'\) setShowDone\(parsed\.showDone\)/)
  assert.doesNotMatch(notes, /setFilter\(parsed\.filter\)/, 'Retired task filters must not be restored from old preferences')
  assert.match(notes, /setShowDone\(next\); saveView\(\{ showDone: next \}\)/)
})

test('contacts default to a larger page, and only a fresh choice overrides it', () => {
  const contacts = source('app/dashboard/contacts/page.tsx')
  assert.match(contacts, /preferences\.pageSize \|\| 100/)
  assert.equal(CONTACT_TABLE_SCHEMA.defaultPageSize, 100)
  // Nothing stored yet: the new default applies.
  assert.equal(normalizeTablePreferences(null, CONTACT_TABLE_SCHEMA).pageSize, 100)
  // A size saved before this change is the old default, so it yields once.
  assert.equal(normalizeTablePreferences({ pageSize: 50 }, CONTACT_TABLE_SCHEMA).pageSize, 100)
  // Once a size is chosen, it is recorded as a choice and survives reloads.
  const chosen = normalizeTablePreferences({ ...normalizeTablePreferences(null, CONTACT_TABLE_SCHEMA), pageSize: 50 }, CONTACT_TABLE_SCHEMA)
  assert.equal(chosen.pageSize, 50)
  assert.equal(normalizeTablePreferences(JSON.parse(JSON.stringify(chosen)), CONTACT_TABLE_SCHEMA).pageSize, 50)
  assert.equal(normalizeTablePreferences({ pageSize: 250 }, CONTACT_TABLE_SCHEMA).pageSize, 250)
  assert.equal(normalizeTablePreferences({ pageSize: 999 }, CONTACT_TABLE_SCHEMA).pageSize, 100)
})

test('other tables keep their own page size', () => {
  const { LEAD_TABLE_SCHEMA } = createHarness().load('lib/lead-table-preferences.ts')
  assert.equal(LEAD_TABLE_SCHEMA.defaultPageSize, 50)
  assert.equal(normalizeTablePreferences({ pageSize: 25 }, LEAD_TABLE_SCHEMA).pageSize, 25)
})
