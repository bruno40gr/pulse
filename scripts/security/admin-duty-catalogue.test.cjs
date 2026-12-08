/* eslint-disable @typescript-eslint/no-require-imports -- Offline onboarding and API regressions. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

const duty = (id, name, enabled = 'Yes') => ({ id, values: { name, enabled } })
// Route results cross a vm boundary, so compare plain JSON rather than prototypes.
const plain = value => JSON.parse(JSON.stringify(value))

test('school onboarding owns duty creation, in a component that lives in the main repo', () => {
  const setup = source('components/academy/content-studio-prototype/school-setup/SchoolSetup.tsx')
  // One view, reachable from the nav, titled, URL-restorable, and it replaces the other panes.
  assert.match(setup, /const hasAdministrativeTime = Boolean\(administrativeTime\)/)
  assert.match(setup, /onClick=\{\(\) => navigate\('administrative-time'\)\}/)
  assert.match(setup, /view === 'administrative-time' \? 'Administrative time'/)
  assert.match(setup, /view === 'administrative-time' && administrativeTime/)
  assert.match(setup, /\(hasAdministrativeTime && id === 'administrative-time'\)/)
  assert.match(setup, /view === 'email-templates' \|\| view === 'administrative-time' \? null/)
  // The onboarding screen consumes a product component; it never hosts the editor itself.
  const workspace = source('components/academy/odeon-demo/DemoWorkspace.tsx')
  assert.match(workspace, /import AdministrativeTimeSettings from '@\/components\/school-settings\/AdministrativeTimeSettings'/)
  assert.match(workspace, /administrativeTime=\{onboarding \? <AdministrativeTimeSettings tenantId=\{tenant \|\| getActiveTenantId\(\)\} \/> : undefined\}/)
})

test('the duty editor has no prototype dependency and keeps the approved behaviour', () => {
  const editor = source('components/school-settings/AdministrativeTimeSettings.tsx')
  assert.doesNotMatch(editor, /@\/beta-source/)
  for (const pattern of [
    /DenseSectionPanel title="Administrative time"/,
    /administrativeTimeDescription/,
    /Add duty/,
    /Save changes/,
    /Discard unsaved duty changes\?/,
    /Removing a duty stops new bookings for it\. Existing assignments keep their original duty\./,
    /administrativeDutiesError/,
  ]) assert.match(editor, pattern)
  // A rejected draft stays editable; any other failure requires a fresh read before retrying.
  assert.match(editor, /if \(response\.status !== 422 && response\.status !== 400\) setBlocked\(true\)/)
})

test('the staff profile selects from the catalogue and never edits it', () => {
  const profile = source('app/dashboard/staff/[personId]/StaffProfile.tsx')
  assert.match(profile, /const availableDuties = \(loaded\.setup\.adminResponsibilities \|\| \[\]\)/)
  assert.match(profile, /adminResponsibilityIds: JSON\.stringify\(dutyIds\)/)
  assert.match(profile, /No admin duties are set up yet\./)
  assert.doesNotMatch(profile, /saveAdministrativeDuties|Add duty/)
})

test('duties and the rest of onboarding write through one authorized workspace', () => {
  const route = source('app/api/staff/admin-duties/route.ts')
  const workspace = source('app/api/academy/workspace/route.ts')
  for (const file of [route, workspace]) {
    assert.match(file, /save_authorized_academy_workspace/)
    assert.match(file, /from\('academy_workspaces'\)/)
  }
  // Owner-only, cross-origin, JSON and revision guarantees survive the rollout flag's removal.
  assert.match(route, /roleKey !== 'owner'/)
  assert.match(route, /Cross-origin settings writes are not allowed/)
  assert.doesNotMatch(route, /ENABLE_OPERATIONAL_ADMIN_ASSIGNMENTS/)
  assert.match(route, /body\.revision !== result\.data\.revision/)
})

test('the catalogue saves, archives a removed duty and rejects a stale revision', async () => {
  const harness = () => {
    const h = createHarness()
    h.setScenario({
      actor: { personId: 'owner-person', displayName: 'Owner' },
      fixtures: {
        people: [{ id: 'owner-person', tenant_id: HEAD }],
        tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'owner-person', role_id: 'r', legacy_access_enabled: true, status: 'unclaimed' }],
        roles: [{ id: 'r', tenant_id: HEAD, key: 'owner' }],
        permissions: [], role_permissions: [],
        academy_workspaces: [{ tenant_id: HEAD, revision: 4, state: { setup: { adminResponsibilities: [duty('tune', 'Instrument tuning')] } } }],
      },
      rpcResults: { save_authorized_academy_workspace: { revision: 5 } },
    })
    return h
  }
  const url = `https://synthetic.invalid/api/staff/admin-duties?tenant=${HEAD}`
  const read = harness()
  const listing = await read.load('app/api/staff/admin-duties/route.ts').GET(new Request(url))
  assert.equal(listing.status, 200)
  const loaded = await listing.json()
  assert.equal(loaded.revision, 4)
  assert.deepEqual(plain(loaded.duties.map(row => row.values.name)), ['Instrument tuning'])

  const write = harness()
  const saved = await write.load('app/api/staff/admin-duties/route.ts').PUT(new Request(url, { method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ revision: 4, duties: [duty('tune', 'Instrument tuning'), duty('front-desk', 'Front desk')] }) }))
  assert.equal(saved.status, 200)
  const writeCall = write.getWrites().find(row => row.table === 'save_authorized_academy_workspace')
  assert.equal(writeCall.payload.p_revision, 4)
  assert.deepEqual(plain(writeCall.payload.p_state.setup.adminResponsibilities.map(row => row.values.name)), ['Instrument tuning', 'Front desk'])

  // Removing a duty archives it so existing assignments keep their label.
  const archive = harness()
  await archive.load('app/api/staff/admin-duties/route.ts').PUT(new Request(url, { method: 'PUT',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision: 4, duties: [] }) }))
  const archived = archive.getWrites().find(row => row.table === 'save_authorized_academy_workspace')
  assert.deepEqual(plain(archived.payload.p_state.setup.adminResponsibilities.map(row => [row.id, row.values.enabled])), [['tune', 'No']])

  const stale = harness()
  const conflict = await stale.load('app/api/staff/admin-duties/route.ts').PUT(new Request(url, { method: 'PUT',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision: 3, duties: [duty('tune', 'Instrument tuning')] }) }))
  assert.equal(conflict.status, 409)
  assert.equal(stale.getWrites().length, 0)

  const anonymous = createHarness()
  anonymous.setScenario({ actor: null, fixtures: {} })
  assert.equal((await anonymous.load('app/api/staff/admin-duties/route.ts').GET(new Request(url))).status, 401)
})
