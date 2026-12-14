/* eslint-disable @typescript-eslint/no-require-imports -- Existing synthetic test harness. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')
const load = () => createHarness().load('lib/work-area-navigation.ts')

test('Operations groups both real calendars under Calendar and activates the menu from either route', () => {
  const { workAreasForAccess, activeNavigationGroup } = load()
  const operations = workAreasForAccess({ roleKey: 'owner' }).find(area => area.id === 'operations')
  const calendar = operations.links.find(link => link.label === 'Calendar')
  assert.equal(calendar.href, '/dashboard/calendar')
  assert.deepEqual(Array.from(calendar.children, child => [child.label, child.href]), [
    ['Academy Calendar', '/dashboard/calendar'],
    ['Administrative Calendar', '/dashboard/admin-duties'],
  ])
  for (const child of calendar.children) assert.equal(activeNavigationGroup(calendar, child.href), true)
  assert.equal(operations.links.some(link => link.href === '/dashboard/admin-duties'), false)
})

test('live sidebar removes Jump to search and its shortcut without removing area navigation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../components/layout/WorkAreaNavigation.tsx'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../../components/layout/WorkAreaNavigation.module.css'), 'utf8')
  assert.doesNotMatch(source, /Jump to|searchOpen|setSearchOpen|searchResults|Search all work areas|event\.key\.toLowerCase\(\) === 'k'|<Modal/)
  assert.doesNotMatch(source, /styles\.label|>Work area</)
  assert.doesNotMatch(css, /\.label\s*\{/)
  assert.match(source, /aria-expanded=\{open\} aria-controls="work-area-options"/)
  assert.match(source, /aria-label="Choose a work area"/)
  assert.match(source, /event\.key === 'Escape'/)
  assert.match(source, /rememberedAreaHref/)
})

test('Beta access covers the signed-in staff team but not unassigned roles', () => {
  const { canAccessBeta } = load()
  for (const roleKey of ['owner', 'admin', 'staff']) assert.equal(canAccessBeta({ roleKey }), true)
  for (const roleKey of [undefined, '', 'assistant', 'tester']) assert.equal(canAccessBeta({ roleKey, canAccessDesignSystem: true }), false)
})

test('area routing separates website, staff, funding, settings and operations', () => {
  const { workAreaForPath } = load()
  for (const [path, expected] of [['/dashboard', 'operations'], ['/dashboard/leads/123', 'operations'], ['/dashboard/website-content/articles', 'website'], ['/dashboard/community', 'website'], ['/dashboard/staff', 'operations'], ['/dashboard/funding/programs/123', 'funding'], ['/dashboard/settings/brand', 'settings']]) assert.equal(workAreaForPath(path), expected)
})
test('the yellow BETA button is always reachable and the sidebar never assumes an area', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../components/layout/WorkAreaNavigation.tsx'), 'utf8')
  // A Beta path for a viewer without the Beta area used to throw on `area!.links` and blank the page.
  assert.doesNotMatch(source, /area!\.links/, 'Navigation must not assume the current area is authorized')
  assert.match(source, /area\?\.links \?\? \[\]/)
  assert.match(source, /icons\[areaId as keyof typeof icons\] \?\? icons\.operations/)
  assert.match(source, /aria-label="BETA academy preview"/, 'The yellow preview button stays in the sidebar footer')
  assert.doesNotMatch(source, /canAccessBeta\(access\) && <Link href="\/odeon-demo/, 'The preview button is not hidden from staff accounts')
})



test('Beta screens live in their own area and never in Operations', () => {
  const { workAreasForAccess, workAreaForPath } = load()
  const areas = workAreasForAccess({ roleKey: 'owner' })
  assert.equal(areas.some(area => area.id === 'school' || area.label === 'School Setup'), false)
  const operations = areas.find(area => area.id === 'operations')
  assert.equal(operations.links.some(link => link.href.startsWith('/odeon-demo')), false, 'Operations means the real school and real data')
  assert.ok(operations.links.some(link => link.href === '/dashboard/staff'))
  const beta = areas.find(area => area.id === 'beta')
  assert.equal(beta.label, 'Beta')
  assert.equal(beta.links.map(link => link.label).join(' > '), 'Teacher day preview > Calendar')
  assert.ok(operations.links.some(link => link.href === '/dashboard/teacher'), 'The real teacher day is an Operations destination')
  assert.equal(workAreaForPath('/odeon-demo'), 'beta')
  assert.equal(workAreaForPath('/beta'), 'beta')
  assert.equal(workAreasForAccess({ roleKey: 'staff' }).some(area => area.id === 'beta'), true, 'The staff team can preview beta')
  assert.equal(workAreasForAccess({ roleKey: 'assistant' }).some(area => area.id === 'beta'), false)
})

test('enrolment sits in Operations for every signed-in role', () => {
  const { workAreasForAccess } = load()
  for (const roleKey of ['owner', 'admin', 'staff', 'assistant', 'family']) {
    const operations = workAreasForAccess({ roleKey }).find(area => area.id === 'operations')
    const labels = operations.links.map(link => link.label)
    const enrolment = operations.links.findIndex(link => link.href === '/dashboard/enrollment')
    assert.ok(enrolment > -1, `${roleKey} reaches enrolments from the sidebar`)
    assert.equal(operations.links[enrolment].label, 'Enrolments & bookings')
    assert.equal(operations.links[enrolment].group, 'School operations')
    assert.ok(enrolment > labels.indexOf('Contacts'), 'Enrolment follows the people it enrols')
    assert.ok(enrolment < labels.indexOf('Teachers & staff'), 'and stays out of the management group')
    // One order for every role: daily work, school operations, management.
    assert.deepEqual([...new Set(operations.links.map(link => link.group))], ['Daily work', 'School operations', 'Management'])
  }
})

test('contacts is the section, with members and prospects under it', () => {
  const { workAreasForAccess } = load()
  const operations = workAreasForAccess({ roleKey: 'owner' }).find(area => area.id === 'operations')
  const contacts = operations.links.find(link => link.label === 'Contacts')
  // The sidebar names the area of work, not one of the two lists inside it.
  assert.ok(contacts, 'the section is Contacts')
  assert.equal(contacts.href, '/dashboard/contacts')
  assert.equal(contacts.children.map(child => child.label).join(' > '), 'Members > Prospects')
  assert.equal(contacts.children.map(child => child.href).join(' '), '/dashboard/contacts /dashboard/leads')
})

test('school onboarding is a parallel workspace with a standalone destination', () => {
  const { workAreaForPath, workAreasForAccess, rememberedAreaHref } = load()
  assert.equal(workAreaForPath('/odeon-demo/school-setup'), 'onboarding')
  assert.equal(workAreaForPath('/school-setup'), 'onboarding')
  const onboarding = workAreasForAccess({}).find(area => area.id === 'onboarding')
  assert.equal(onboarding.label, 'School onboarding')
  assert.equal(rememberedAreaHref(onboarding, null), '/school-setup')
})

test('website and settings links retain existing access gates', () => {
  const { workAreasForAccess, settingsLinks } = load()
  const staff = workAreasForAccess({}).find(area => area.id === 'website')
  assert.equal(staff.label, 'Content & Creative')
  assert.equal(staff.links[0].href, '/dashboard/website-content')
  assert.ok(!staff.links.some(link => link.label === 'Studio'), 'Studio needs the design-system gate')
  assert.ok(!staff.links.some(link => link.label === 'Brand'), 'Brand needs the brand gate')
  const admin = workAreasForAccess({ canAccessDesignSystem: true }).find(area => area.id === 'website')
  assert.equal(admin.links[0].href, '/dashboard/website-content/studio')
  assert.equal(admin.links[0].label, 'Studio')
  assert.equal(admin.links[0].group, 'Creation')
  const brand = workAreasForAccess({ canAccessDesignSystem: true, canManageBrand: true }).find(area => area.id === 'website')
  const creative = brand.links.filter(link => link.group === 'Creative resources')
  assert.equal(creative.map(link => link.label).join('|'), 'Brand|Asset library')
  assert.equal(creative.map(link => link.href).join('|'), '/dashboard/content/brand|/dashboard/content/assets')
  assert.equal(settingsLinks({}).length, 1)
  assert.equal(settingsLinks({ canManageRoles: true }).length, 3)
  assert.equal(settingsLinks({ canManageRoles: true, canManageIntegrations: true, canManageBrand: true }).length, 4)
  assert.equal(settingsLinks({ canManageRoles: true }).find(link => link.label === 'Roles & permissions').href, '/dashboard/settings/roles')
  assert.ok(!settingsLinks({ canManageBrand: true }).some(link => link.label === 'Brand'), 'Brand left the settings utility')
})

test('remembered links never point to another area, a foreign URL, or a forbidden page', () => {
  const { rememberedAreaHref, workAreasForAccess } = load()
  const website = workAreasForAccess({}).find(area => area.id === 'website')
  for (const saved of [null, 'https://evil.example', '/dashboard/leads']) assert.equal(rememberedAreaHref(website, saved), website.links[0].href)
  assert.equal(rememberedAreaHref(website, '/dashboard/website-content/articles'), '/dashboard/website-content/articles')
})

test('overview roots do not highlight alongside their filtered child views', () => {
  const { activeNavigationLink } = load()
  assert.equal(activeNavigationLink('/dashboard', '/dashboard/notes'), false)
  assert.equal(activeNavigationLink('/dashboard/settings', '/dashboard/settings/brand'), false)
  assert.equal(activeNavigationLink('/dashboard/website-content', '/dashboard/website-content/articles'), false)
  assert.equal(activeNavigationLink('/dashboard/website-content/articles', '/dashboard/website-content/articles'), true)
})
test('brand has left settings for its own destination', () => {
  const route = fs.readFileSync(path.join(__dirname, '../../app/dashboard/settings/[section]/page.tsx'), 'utf8')
  assert.match(route, /redirect\('\/dashboard\/content\/brand'\)/)
  const page = fs.readFileSync(path.join(__dirname, '../../app/dashboard/content/brand/page.tsx'), 'utf8')
  assert.match(page, /BrandTab/)
  assert.match(page, /canManageBrand/)
  const client = fs.readFileSync(path.join(__dirname, '../../app/dashboard/settings/SettingsClient.tsx'), 'utf8')
  assert.doesNotMatch(client, /key: 'brand'/)
})
