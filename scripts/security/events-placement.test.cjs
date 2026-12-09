/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

test('event operations live in the main app; onboarding configures event types only', () => {
  assert.match(read('app/dashboard/events/page.tsx'), /ENABLE_OPERATIONAL_EVENTS/)
  assert.match(read('components/events/EventsWorkspace.tsx'), /OperationalEvents/)
  assert.match(read('lib/work-area-navigation.ts'), /href: '\/dashboard\/events', label: 'Events'/)
  assert.doesNotMatch(read('components/school-setup/SchoolOnboardingWorkspace.tsx'), /OperationalEvents|operationalEvents/)
  assert.doesNotMatch(read('components/academy/content-studio-prototype/school-setup/SchoolSetup.tsx'), /operationalEvents|hasOperationalEvents/)
  assert.match(read('components/academy/content-studio-prototype/school-setup/SchoolSetup.tsx'), /EventTypeEditor/)
})

test('Calendar reopens the saved event in main-app Events with instructor context', () => {
  const calendar = read('app/dashboard/calendar/SchoolWeekCalendar.tsx')
  assert.match(calendar, /router.push\(`\/dashboard\/events\?\$\{query\}`\)/)
  assert.match(calendar, /query.set\('event_id', id\)/)
  assert.match(calendar, /query.set\('instructor_id', instructor\)/)
  assert.doesNotMatch(calendar, /section: 'events'|router.push\(`\/school-setup/)
})