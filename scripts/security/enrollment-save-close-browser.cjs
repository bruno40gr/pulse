/* eslint-disable @typescript-eslint/no-require-imports -- Isolated fictional browser regression. */
// Prerequisite: a dev server with NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT=true and no session middleware
// (the fixtures below answer every /api call). BASE_URL points at it.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = process.env.BASE_URL || 'http://127.0.0.1:3421'
assert.match(base, /^http:\/\/127\.0\.0\.1:/)
const id = 'aabbccdd-0000-4000-8000-123456789abc'
const person = { id, firstName: 'Sample', lastName: 'Person', email: 'sample@example.test', phone: '', activeTeacher: false }
const date = '2026-12-07'
const record = { id, step: 1, reviewedSteps: [0], started: true, updatedAt: new Date().toISOString(), draft: {
  contact: person, student: person, contactIsStudent: true, studentRelationships: {}, additionalStudents: [], manager: null,
  payer: 'student', payment: 'later', consent: { termsAccepted: false, serviceSms: false },
  lessons: [{ id: 'lesson-1', studentId: id, serviceId: 'piano', levelId: 'level', service: 'Private', instrument: 'Piano', duration: '30', teacher: 'Sample Teacher', time: '15:00', start: date, day: 'Monday', frequency: 'Monthly subscription' }],
} }
const school = { revision: 1, starts_on: date, through_date: date, timezone: 'America/Los_Angeles',
  levels: [{ id: 'level', name: 'Level 1' }], people: [person],
  services: [{ id: 'piano', values: { name: 'Piano', durations: '30', formats: '["private"]', levelIds: '["level"]' } }],
  teachers: [{ id, name: 'Sample Teacher', instruments: ['Piano'], values: { availability: '[{"from":360,"to":1320}]' } }],
  rooms: [{ location_id: 'loc', room_id: 'room', name: 'Room', capacity: 4, service_ids: ['piano'] }], occurrences: [], blocks: [] }

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      page.setDefaultTimeout(20000)
      let fail = true, writes = 0
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url())
        const json = (body, status = 200) => route.fulfill({ json: body, status })
        switch (url.pathname) {
          case '/api/academy/enrollment-drafts': return json({ drafts: [{ id, people: 'Sample Person', format: 'Private', service: 'Piano', nextStep: 'Lessons', progress: { steps: [], current: 1 }, complete: false }] })
          case '/api/academy/enrollments': {
            if (route.request().method() === 'POST') { const body = route.request().postDataJSON(); writes += 1; return fail ? json({ error: 'Fixture save failed' }, 500) : json({ revision: body.revision + 1 }) }
            if (url.searchParams.has('draft_id')) return json({ record, revision: 0 })
            if (url.searchParams.has('operation_id')) return json({ saved: false })
            return json(school)
          }
          case '/api/account/identity': return json({ firstName: 'Sample', fullName: 'Sample Person' })
          case '/api/academy/workspace': return json({ state: null, revision: 0 })
          case '/api/academy/operational-calendar': return json({ occurrences: [] })
          default: return json({})
        }
      })
      await page.goto(`${base}/dashboard/enrollment/${id}`, { timeout: 90000 })
      const nav = width > 900 ? page.locator('aside').first() : page.getByRole('button', { name: 'Open menu' })
      const save = page.getByRole('button', { name: 'Save and close' })
      await save.waitFor()
      assert.equal(await nav.count(), 0, 'the editor hides dashboard navigation')
      // Resuming a stored draft must not announce changes back to the gateway.
      await page.waitForTimeout(1600)
      assert.equal(writes, 0, 'opening a saved draft writes nothing')
      // A failed write stays on screen, returns the button to its label, and can be retried.
      await save.click()
      await page.getByText('The draft could not be saved. Please try again.').first().waitFor()
      await save.waitFor()
      assert.equal(writes, 1, 'one attempt, never a queue of them')
      fail = false
      await save.click()
      await page.getByRole('button', { name: 'Add booking' }).waitFor()
      await nav.waitFor()
      assert.equal(writes, 2, 'the successful save writes once and closes')
      // The editor re-announces every change; that echo must not keep writing after the close.
      await page.waitForTimeout(1400)
      assert.equal(writes, 2, 'no write repeats after the editor closes')
      assert.deepEqual(errors, [])
      console.log(width, { writes, closed: true })
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
