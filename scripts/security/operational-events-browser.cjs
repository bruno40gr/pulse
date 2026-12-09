/* eslint-disable @typescript-eslint/no-require-imports -- Loopback-only browser fixture. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.EVENTS_REVIEW_URL || 'http://127.0.0.1:3279')
assert.equal(base.hostname, '127.0.0.1', 'Use an isolated local review host')
const tenant = '00000000-0000-0000-0000-000000000001'

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      let saved = null, denied = false, releaseEvents, assigned = null
      const instructorId = '00000000-0000-0000-0000-000000000011'
      const gate = new Promise(resolve => { releaseEvents = resolve })
      const students = ['Ada', 'Maya'].map((first_name, index) => ({ student_id: String(index + 1), first_name, last_name: 'Student' }))
      const roster = new Map()
      await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url())
        if (url.origin !== base.origin) return route.abort()
        if (url.pathname === '/api/academy/workspace' && request.method() === 'GET') return route.fulfill({ json: { state: null, revision: 0 } })
        if (!url.pathname.startsWith('/api/')) return route.continue()
        const json = (data, status = 200) => route.fulfill({ json: data, status })
        if (url.pathname === '/api/academy/operational-calendar') return json({ tenant, canManageEvents: true, occurrences: assigned ? [{
          id: `event:${saved.id}:2027-01-02`, eventId: saved.id, kind: 'event', title: saved.name, program: 'Workshop', serviceType: 'Event',
          date: '2027-01-02', start: '10:00', end: '11:00', teacherId: instructorId, teacherIds: [instructorId], teacherName: 'Test Instructor',
          status: 'Scheduled', studentIds: [], studentNames: [], room: 'Studio', roomId: 'studio',
        }] : [] })
        if (!url.pathname.startsWith('/api/academy/events')) return json({}, 404)
        assert.equal(url.searchParams.get('tenant'), tenant)
        if (url.pathname === '/api/academy/events') {
          if (request.method() === 'POST') {
            const body = request.postDataJSON()
            assert.equal(body.room_id, 'studio')
            assert.equal(body.duration_minutes, 60)
            saved = { ...body, event_type_name: 'Workshop', status: 'scheduled' }
            return json({ event: saved }, 201)
          }
          await gate
          return json({ events: saved ? [saved] : [], next_offset: null, event_types: [{ id: 'workshop', name: 'Workshop', description: '' }], locations: [{ id: 'school', name: 'School', rooms: [{ id: 'studio', name: 'Studio' }] }] })
        }
        assert.equal(url.searchParams.get('event_id'), saved?.id)
        if (url.pathname === '/api/academy/events/staffing') {
          if (request.method() === 'POST') {
            assert.deepEqual(request.postDataJSON(), { instructor_id: instructorId, revision: -1 })
            assigned = instructorId
          }
          return json({ event: saved, instructor_id: assigned, revision: assigned ? 0 : -1, instructors: [{ id: instructorId, name: 'Test Instructor' }] })
        }
        if (denied) return json({ error: 'Student access is required.' }, 403)
        const entries = () => [...roster.values()].sort((a, b) => Number(b.status === 'waitlisted') - Number(a.status === 'waitlisted'))
        if (request.method() === 'POST') {
          const { student_id, status } = request.postDataJSON()
          const student = students.find(item => item.student_id === student_id)
          assert.ok(student)
          if (status === 'confirmed' && entries().some(item => item.status === 'confirmed' && item.student_id !== student_id)) return json({ error: 'This event is full', code: 'event_full' }, 409)
          roster.set(student_id, { ...student, status, waitlisted_at: null })
        }
        const q = url.searchParams.get('q')?.toLowerCase()
        return q ? json({ students: students.filter(student => student.first_name.toLowerCase().includes(q)).map(student => ({ ...student, status: roster.get(student.student_id)?.status ?? null })) }) : json({ event: saved, students: entries() })
      })

      await page.goto(`${base.origin}/school-setup?tenant=${tenant}&section=events`)
      await page.getByRole('status', { name: 'Loading events' }).waitFor()
      assert.equal(await page.getByText('No events yet').count(), 0)
      releaseEvents()
      await page.getByRole('button', { name: 'Create event', exact: true }).click()
      await page.getByText('Workshop', { exact: true }).click()
      await page.getByLabel('Event name').fill('Winter Workshop')
      await page.getByLabel('Location', { exact: true }).selectOption('school')
      await page.getByLabel('Room', { exact: true }).selectOption('studio')
      await page.getByLabel('Start date').fill('2027-01-02')
      await page.getByLabel('Start time').fill('10:00')
      await page.getByLabel('End time').fill('11:00')
      await page.getByLabel('Capacity').fill('1')
      await page.getByRole('button', { name: 'Save event', exact: true }).click()
      await page.getByRole('heading', { name: 'Winter Workshop' }).waitFor()
      await page.getByLabel('Instructor', { exact: true }).selectOption(instructorId)
      await page.getByRole('button', { name: 'Save instructor' }).click()
      await page.getByRole('button', { name: 'Save instructor' }).waitFor()
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      const add = async name => {
        await page.getByRole('button', { name: 'Add student' }).click()
        await page.getByRole('searchbox', { name: 'Search students' }).fill(name)
        await page.getByRole('radio', { name: `${name} Student` }).check()
      }
      await add('Ada')
      await page.getByRole('button', { name: 'Enroll student' }).click()
      await page.getByLabel('Registration status for Ada Student').waitFor()
      await add('Maya')
      await page.getByRole('button', { name: 'Add to waitlist' }).click()
      await page.getByLabel('Registration status for Maya Student').waitFor()
      await page.goto(`${base.origin}/dashboard/calendar`)
      await page.getByLabel('Calendar date').fill('2027-01-02')
      await page.getByRole('button', { name: /Winter Workshop, Test Instructor/ }).click()
      await page.getByRole('button', { name: 'Booking actions' }).click()
      await page.getByText('Open event', { exact: true }).click()
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      assert.equal(await page.getByLabel('Registration status for Ada Student').inputValue(), 'confirmed')
      assert.equal(await page.getByLabel('Registration status for Maya Student').inputValue(), 'waitlisted')
      await page.getByLabel('Registration status for Ada Student').selectOption('interested')
      await page.getByText('0 of 1 confirmed · 1 waitlisted').waitFor()
      await page.getByLabel('Registration status for Maya Student').selectOption('confirmed')
      await page.getByText('1 of 1 confirmed · 0 waitlisted').waitFor()
      assert.equal(await page.getByText('Check-in', { exact: true }).count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      const statusBounds = await page.getByLabel('Registration status for Maya Student').boundingBox()
      assert.ok(statusBounds && statusBounds.x + statusBounds.width <= width, 'The registration control is visible without horizontal scrolling')
      if (process.env.EVENTS_SCREENSHOTS) await page.screenshot({ path: `${process.env.EVENTS_SCREENSHOTS}/participants-${width}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Details', exact: true }).click()
      denied = true
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      await page.getByText('Student access is required.').waitFor()
      assert.equal(await page.getByText('No participants yet.').count(), 0)
      assert.deepEqual(errors, [])
      console.log(`PASS ${width}px: create, enroll, waitlist, reopen, manual promotion, denied access and no horizontal page overflow`)
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })