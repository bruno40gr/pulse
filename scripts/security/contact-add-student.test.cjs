/* eslint-disable @typescript-eslint/no-require-imports -- Offline contact UI and API regressions. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('family members exposes add student outside the contact editor without a dependent count', () => {
  const panel = source('components/contacts/LiveContactPanel.tsx')
  assert.match(panel, /title="Family members" actions=\{!simulated && showsAccount && capabilities\.edit && !addingStudent[\s\S]*?setAddingStudent\(true\)\}>Add student/)
  assert.doesNotMatch(panel, /label="Dependents"|title="Account holders"/)
  assert.match(panel, /showsAccount && capabilities\.edit && addingStudent && <LiveFamilyManagement[\s\S]*?addStudentOnly[\s\S]*?setAddingStudent\(false\); onFamilyChanged\?\.\(\)/)
  assert.match(source('components/contacts/LiveFamilyManagement.tsx'), /if \(addStudentOnly\) return dialog/)
})

test('family students use shared row names and removal menus, not section headings', () => {
  assert.match(source('components/contacts/LiveContactPanel.tsx'), /title=\{showsAccount \? <SectionTitle as="h2" variant="card"><ControlButton kind="name" style=\{\{ fontSize: 'inherit', fontWeight: 'inherit' \}\}/)
  const family = source('components/contacts/LiveFamilyManagement.tsx')
  assert.match(family, /<PersonName>\{row\.name\}<\/PersonName>/)
  assert.match(family, /<OverflowMenu label=\{`Actions for \$\{row\.name\}`\}/)
  assert.match(family, /'Remove from family group'/)
  assert.match(family, /'Remove account holder'/)
  // A dependent whose own primary account is this one needs reassignment, not unlinking.
  assert.match(family, /person\.account_id !== currentAccountId \? \{ remove:/)
})

test('family additions use the same modal frame as existing-band additions', () => {
  const live = source('components/contacts/LiveFamilyManagement.tsx')
  assert.match(live, /<Modal isOpen=\{!!task\} layout="fixed" size="lg"/)
  assert.match(live, /<ModalHeader title=\{title\}/)
  assert.match(live, /<ModalBody>/)
  assert.match(live, /<ModalFooter>/)
  assert.match(live, /onClick=\{\(\) => openTask\('student'\)\}>Add student/)
  assert.doesNotMatch(live, /family-inline-task/)
  assert.match(live, /<DenseSectionPanel title=\{personId[\s\S]*?\{familyTable\}[\s\S]*?<\/DenseSectionPanel>/)
  assert.doesNotMatch(live, /· Account contact/)
})

test('the family group is a table, and holders are never offered a dependent relationship', () => {
  const family = source('components/contacts/LiveFamilyManagement.tsx')
  assert.match(family, /<ResponsiveDataTable style=\{\{ border: 'none', borderRadius: 0 \}\}/)
  assert.deepEqual([...family.matchAll(/id: '(name|relationship|menu)'/g)].map(match => match[1]), ['name', 'relationship', 'menu'])
  // Only a dependent row owns the relationship control; a holder shows the term instead.
  assert.match(family, /row\.editable && row\.personId[\s\S]{0,120}<Select aria-label=\{`\$\{row\.name\} relationship`\}/)
  assert.match(family, /: <span style=\{\{ color: colors\.textSecondary \}\}>\{row\.relationship\}\s+\{row\.portal && <small/)
  assert.doesNotMatch(family, /ParentFamilyGroup|PreviewAccount|PreviewStudent|FamilyAction/)
  assert.match(family, /relationship: link\.is_primary \? 'Primary account holder' : 'Account holder'/)
  // One section header owns the additions; the prototype's second header and add action are gone.
  assert.doesNotMatch(family, /Add Dependent|Manage Family Group<\/Button>/)
  assert.match(family, /<DenseSectionPanel title=\{personId \? 'Manage Family Group' : 'Family members'\}/)
})

test('editing replaces the profile chrome with header-owned save and cancel', () => {
  const panel = source('components/contacts/LiveContactPanel.tsx')
  assert.match(panel, /closeOnBackdrop=\{!editing\} closeOnEscape=\{!editing\}/)
  assert.match(panel, /title=\{editing \? 'Edit Contact'/)
  assert.match(panel, /actions=\{editing \? /)
  assert.ok(panel.indexOf('!editing && <>') < panel.indexOf('<SlidePanelTabBar'))
  assert.ok(panel.indexOf('<SlidePanelTabBar') < panel.indexOf('<ProfileEntryActions><AccountProfileToolbar'))
  assert.match(panel, /<AccountEditorCanvas embedded formId=\{editorFormId\}/)
})

test('adding the first student uses the chosen account without an existing dependent', async () => {
  const h = createHarness()
  const accountId = '00000000-0000-0000-0000-000000000081'
  const membershipId = '00000000-0000-0000-0000-000000000082'
  h.setScenario({ actor: { personId: 'staff', displayName: 'Staff' }, fixtures: {
    people: [{ id: 'staff', tenant_id: HEAD }],
    tenant_memberships: [{ id: membershipId, tenant_id: HEAD, person_id: 'staff', role_id: 'role', legacy_access_enabled: true, status: 'unclaimed' }],
    roles: [{ id: 'role', tenant_id: HEAD, key: 'staff' }],
    permissions: [{ id: 'manage', key: 'contacts.manage' }],
    role_permissions: [{ role_id: 'role', permission_id: 'manage' }],
  }, rpcResults: { change_contact_family: { saved: true } } })
  const route = h.load('app/api/contacts/family/route.ts')
  const response = await route.POST(new Request(`http://localhost/api/contacts/family?tenant=${HEAD}`, {
    method: 'POST', body: JSON.stringify({ kind: 'child', accountId, operationId: accountId, relationship: 'Child', firstName: 'New', lastName: 'Student', email: '', phone: '', birthday: '' }),
  }))
  assert.equal(response.status, 200)
  const write = h.getWrites().find(row => row.table === 'change_contact_family')
  assert.equal(write.payload.p_tenant, HEAD)
  assert.equal(write.payload.p_change.account_id, accountId)
  assert.equal(write.payload.p_change.person_id, null)
  assert.equal(write.payload.p_change.fields.first_name, 'New')

// A primary holder can have portal actions, but cannot be promoted or removed.
test('making a holder primary is offered only on co-holder rows', () => {
  const family = source('components/contacts/LiveFamilyManagement.tsx')
  assert.match(family, /promote\?: \{ personId: string; name: string \}/)
  assert.match(family, /!link\.is_primary \? \{ promote: \{ personId: link\.person_id/)
  assert.match(family, /label: 'Make primary'/)
  assert.match(family, /kind: 'manager-primary'/)
  assert.match(family, /!link\.is_primary \? \{ promote:[^?]*remove: \{ kind: 'holder'[^?]*\} : \{\}\)/)
  assert.match(family, /render: row => \(row\.promote \|\| row\.remove \|\| row\.portal\?\.eligible \|\| row\.portal\?\.grant\)/)
  assert.match(family, /row\.portal\.grant \? 'Revoke portal access' : 'Approve portal access'/)
  assert.match(family, /portal: portalAccess\?\.find\(entry => entry\.holder === link\.person_id\)/)
  assert.match(family, /payload\.kind === 'manager-primary' \? 'Primary account holder changed\.'/)
})

test('promoting a holder moves their contact onto the account, refuses a minor, and never leaves the account without one', async () => {
  const sql = source('supabase/migrations/202612080900_primary_account_holder.sql')
  assert.match(sql, /create or replace function public\.set_primary_account_holder/)
  // The swap is one statement, so no moment exists with zero primaries.
  assert.match(sql, /update account_holders set is_primary = \(person_id = p_person\) where account_id = p_account/)
  assert.match(sql, /Only an adult can be an account holder/)
  assert.match(sql, /Not an account holder/)
  // Owner decision: the promoted holder's contact replaces the account's stored contact.
  assert.match(sql, /set phone = coalesce\(v_phone, phone\),\s*\n\s*email = coalesce\(v_email, email\)/)
  assert.match(sql, /grant execute on function public\.set_primary_account_holder\(uuid, uuid, uuid, uuid, uuid\) to service_role/)
})

test('the family route promotes through the guarded function and reports refusals plainly', async () => {
  const accountId = '00000000-0000-0000-0000-000000000081'
  const personId = '00000000-0000-0000-0000-000000000083'
  const operationId = '00000000-0000-0000-0000-000000000084'
  const scenario = () => ({
    actor: { personId: 'staff', displayName: 'Staff' }, fixtures: {
      people: [{ id: 'staff', tenant_id: HEAD }],
      tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'staff', role_id: 'role', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'role', tenant_id: HEAD, key: 'staff' }],
      permissions: [{ id: 'manage', key: 'contacts.manage' }],
      role_permissions: [{ role_id: 'role', permission_id: 'manage' }],
    },
  })
  const post = (body, harness) => harness.load('app/api/contacts/family/route.ts').POST(new Request(
    `http://localhost/api/contacts/family?tenant=${HEAD}`, { method: 'POST', body: JSON.stringify(body) }))

  const h = createHarness()
  h.setScenario({ ...scenario(), rpcResults: { set_primary_account_holder: { saved: true, personId, phoneCopied: true, emailCopied: false } } })
  const ok = await post({ kind: 'manager-primary', accountId, personId, operationId }, h)
  assert.equal(ok.status, 200)
  const call = h.getWrites().find(row => row.table === 'set_primary_account_holder')
  assert.equal(call.payload.p_account, accountId)
  assert.equal(call.payload.p_person, personId)
  assert.equal(call.payload.p_operation, operationId)

  const minor = createHarness()
  minor.setScenario({ ...scenario(), rpcErrors: { set_primary_account_holder: { message: 'Only an adult can be an account holder' } } })
  const refused = await post({ kind: 'manager-primary', accountId, personId, operationId }, minor)
  assert.equal(refused.status, 409)
  assert.match((await refused.json()).error, /Only an adult can be the primary account holder/)

  const notHolder = createHarness()
  notHolder.setScenario({ ...scenario(), rpcErrors: { set_primary_account_holder: { message: 'Not an account holder' } } })
  const wrongPerson = await post({ kind: 'manager-primary', accountId, personId, operationId }, notHolder)
  assert.equal(wrongPerson.status, 409)
  assert.match((await wrongPerson.json()).error, /not an account holder on this account/)

  const invalid = createHarness()
  invalid.setScenario(scenario())
  assert.equal((await post({ kind: 'manager-primary', accountId, personId: 'not-a-uuid', operationId }, invalid)).status, 400)

  const anonymous = createHarness()
  anonymous.setScenario({})
  assert.equal((await post({ kind: 'manager-primary', accountId, personId, operationId }, anonymous)).status, 401)
})

})