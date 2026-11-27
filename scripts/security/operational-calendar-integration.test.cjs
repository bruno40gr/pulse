/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic integration contracts; no environment or network access. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, existsSync } = require('node:fs')
const { resolve } = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')
const read = file => readFileSync(resolve(__dirname, '../..', file), 'utf8')

test('operational navigation is exact opt-in and leaves released work areas intact', () => {
  const areasFor = env => {
    const h = createHarness()
    h.setScenario({ env })
    return h.load('lib/work-area-navigation.ts').workAreasForAccess({ roleKey: 'owner' })
  }
  const baseline = areasFor({})
  const enabled = areasFor({ NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR: 'true' })
  for (const value of [undefined, 'false', 'TRUE', '1']) {
    const areas = areasFor({ NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR: value })
    assert.equal(areas.flatMap(area => area.links).some(link => link.href === '/dashboard/calendar'), false)
  }
  assert.equal(enabled.flatMap(area => area.links).filter(link => link.href === '/dashboard/calendar').length, 1)
  const withoutCalendar = areas => JSON.parse(JSON.stringify(areas.map(area => ({ ...area,
    links: area.links.filter(link => link.href !== '/dashboard/calendar').map(link => link.href === '/dashboard/calendar/setup' ? { ...link, href: '/odeon-demo/school-setup' } : link),
  }))))
  assert.deepEqual(withoutCalendar(enabled), withoutCalendar(baseline))
  assert.equal(enabled.find(area => area.id === 'onboarding').links[0].href, '/dashboard/calendar/setup')
  assert.ok(enabled.find(area => area.id === 'operations').links.some(link => link.label === 'BandOS'))
})

test('calendar page remains operational-only with tenant-keyed loading and no historical fallback', () => {
  const source = read('app/dashboard/calendar/page.tsx')
  assert.match(source, /NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR !== 'true'/)
  assert.match(source, /if \(!tenantId\) return <LoadingSkeleton/)
  assert.match(source, /<OperationalCalendar key=\{tenantId\} tenantId=\{tenantId\}/)
  assert.doesNotMatch(source, /StudentCalendarLoader|studentCalendarEnabled|SourceStudentCalendar|AcademyCalendar/)
})

test('calendar integration reuses released drawer components and never revives the retired contact panel', () => {
  const source = read('components/calendar/OperationalCalendar.tsx')
  assert.match(source, /@\/components\/ui\/SlidePanel'/)
  assert.match(source, /@\/components\/ui\/SlidePanelHeader'/)
  assert.doesNotMatch(source, /ContactSlidePanel|LiveContactPanel|SchoolSetup|DemoWorkspace/)
  assert.equal(existsSync(resolve(__dirname, '../../components/contacts/ContactSlidePanel.tsx')), false)
})

test('the complete local migration set gates confirmed scheduling but preserves reviewed cancellation', () => {
  const source = read('supabase/migrations/202611260002_operational_calendar_settings_gate.sql')
  assert.match(source, /RENAME TO correct_operational_calendar_before_settings_gate/)
  assert.match(source, /p_scope='end_schedule' OR \(p_scope='occurrence' AND p_patch->>'status'='cancelled'\)/)
  assert.match(source, /School resource verification required before scheduling/)
  assert.match(source, /FROM PUBLIC,anon,authenticated,service_role/)
  assert.match(source, /LOCK TABLE public.academy_workspaces IN SHARE MODE/)
  const preview = read('supabase/migrations/202611240003_operational_calendar_preview.sql')
  assert.match(preview, /'school_settings', settings_identity/)
  assert.match(preview, /'revision', w.revision, 'settings_sha256'/)
  assert.doesNotMatch(source, /IF.*booking_ready.*THEN/)
})