/* eslint-disable @typescript-eslint/no-require-imports -- Loopback-only browser fixture. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { createHarness, HEAD: tenant } = require('./synthetic-harness.cjs')
const base = new URL(process.env.EVENTS_REVIEW_URL || 'http://127.0.0.1:3279')
assert.equal(base.hostname, '127.0.0.1', 'Use an isolated local review host')

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      let saved = null, denied = false, releaseEvents, revision = 0
      const assigned = []
      const instructorId = '00000000-0000-0000-0000-000000000011'
      const instructors = [{ id: instructorId, name: 'Test Instructor' }, { id: '00000000-0000-0000-0000-000000000012', name: 'Second Instructor' }]
      const gate = new Promise(resolve => { releaseEvents = resolve })
      const students = ['Ada', 'Maya'].map((first_name, index) => ({ student_id: String(index + 1), first_name, last_name: 'Student' }))
      const roster = new Map()
      const harness = createHarness()
      const permissions = ['staff.read', 'staff.manage', 'scheduling.manage']
      const fixtures = {
        tenants: [{ id: tenant }],
        tenant_memberships: [{ id: 'member', tenant_id: tenant, person_id: 'person', auth_user_id: 'auth', role_id: 'role', status: 'active' }],
        roles: [{ id: 'role', tenant_id: tenant, key: 'admin' }],
        role_permissions: permissions.map(key => ({ role_id: 'role', permission_id: key })),
        permissions: permissions.map(key => ({ id: key, key })),
        academy_workspaces: [],
      }
      harness.setScenario({
        authUser: { id: 'auth' }, env: { ENABLE_OPERATIONAL_EVENTS: 'true' }, fixtures,
        // Workspace and Events handlers share the same synthetic tenant row.
        rpcResult({ name, payload }) {
          assert.equal(payload.p_tenant, tenant)
          if (name === 'save_authorized_academy_workspace') {
            const row = fixtures.academy_workspaces[0]
            if (payload.p_revision !== row.revision) return { data: { conflict: true }, error: null }
            row.state = structuredClone(payload.p_state)
            return { data: { revision: ++row.revision }, error: null }
          }
          if (name === 'list_operational_events') return { data: saved ? [saved] : [], error: null }
          assert.equal(name, 'write_operational_event')
          const proposal = payload.p_proposal
          assert.equal(proposal.event_type_id, 'workshop')
          assert.equal(proposal.event_type_name, 'School Workshop')
          assert.equal(proposal.room_id, 'studio')
          assert.equal(proposal.duration_minutes, 60)
          saved = { ...proposal, status: 'scheduled', minimum_staff: 2 }
          return { data: saved, error: null }
        },
      })
      const { createSchoolOnboardingWorkspace } = harness.load('lib/academy/academy-workspace-initialization.ts')
      const state = createSchoolOnboardingWorkspace()
      state.setup.eventTypes = [
        { id: 'workshop', values: { name: 'Workshop', description: 'A school workshop', enabled: 'No' } },
        { id: 'camp', values: { name: 'Camp', description: 'A school camp', enabled: 'No' } },
      ]
      state.setup.locations = [{ id: 'school', values: { name: 'School' }, rooms: [{ id: 'studio', name: 'Studio', capacity: '8', serviceIds: [] }] }]
      fixtures.academy_workspaces.push({ tenant_id: tenant, state, revision: 1 })
      const workspaceRoute = harness.load('app/api/academy/workspace/route.ts')
      const eventsRoute = harness.load('app/api/academy/events/route.ts')
      async function serve(route, handler) {
        const request = route.request()
        const response = await handler(new Request(request.url(), {
          method: request.method(), headers: request.headers(), body: request.postData() ?? undefined,
        }))
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
      }
      await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url())
        if (url.origin !== base.origin) return route.abort()
        if (url.pathname === '/api/academy/workspace') return serve(route, workspaceRoute[request.method()])
        if (!url.pathname.startsWith('/api/')) return route.continue()
        const json = (data, status = 200) => route.fulfill({ json: data, status })
        if (url.pathname === '/api/academy/operational-calendar') return json({ tenant, canManageEvents: true, occurrences: saved ? [{
          id: `event:${saved.id}:2027-01-02`, eventId: saved.id, kind: 'event', title: saved.name, program: saved.event_type_name, serviceType: 'Event',
          date: '2027-01-02', start: '10:00', end: '11:00', teacherId: assigned[0]?.id, teacherIds: assigned.map(person => person.id), teacherNames: assigned.map(person => person.name),
          teacherName: assigned.length < 2 ? `Staffing: ${assigned.length} of 2 assigned` : assigned.map(person => person.name).join(', '),
          status: 'Scheduled', studentIds: [], studentNames: [], room: 'Studio', roomId: 'studio',
        }] : [] })
        if (!url.pathname.startsWith('/api/academy/events')) return json({}, 404)
        assert.equal(url.searchParams.get('tenant'), tenant)
        if (url.pathname === '/api/academy/events') {
          if (request.method() === 'GET') await gate
          return serve(route, eventsRoute[request.method()])
        }
        assert.equal(url.searchParams.get('event_id'), saved?.id)
        if (url.pathname === '/api/academy/events/staffing') {
          if (request.method() === 'POST') {
            const body = request.postDataJSON()
            assert.equal(body.revision, revision++)
            if (body.action === 'remove') assigned.splice(assigned.findIndex(person => person.id === body.instructor_id), 1)
            else {
              assert.equal(body.action, 'assign')
              const person = instructors.find(person => person.id === body.instructor_id)
              assert.ok(person)
              assigned.push(person)
            }
          }
          return json({ event: saved, assigned, revision, instructors })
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

      const initialEvents = await eventsRoute.GET(new Request(`${base.origin}/api/academy/events?tenant=${tenant}`))
      assert.equal(initialEvents.status, 200)
      assert.deepEqual((await initialEvents.json()).event_types, [])
      await page.goto(`${base.origin}/school-setup?tenant=${tenant}&section=eventTypes`)
      await page.getByRole('button', { name: 'Edit Workshop', exact: true }).click()
      await page.getByLabel('Name', { exact: true }).fill('School Workshop')
      await page.getByRole('switch', { name: 'Available', exact: true }).check()
      assert.equal(await page.getByLabel('Minimum staff').count(), 0)
      await page.getByRole('switch', { name: 'Requires staff?', exact: true }).check()
      await page.getByLabel('Minimum staff').fill('2')
      await page.getByRole('switch', { name: 'Requires staff?', exact: true }).uncheck()
      assert.equal(await page.getByLabel('Minimum staff').count(), 0)
      await page.getByRole('switch', { name: 'Requires staff?', exact: true }).check()
      assert.equal(await page.getByLabel('Minimum staff').inputValue(), '2')
      assert.equal(await page.getByRole('combobox', { name: 'Available', exact: true }).count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      if (process.env.EVENTS_SCREENSHOTS) await page.screenshot({ path: `${process.env.EVENTS_SCREENSHOTS}/event-type-${width}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Save changes', exact: true }).click()
      await page.getByRole('button', { name: 'Edit School Workshop', exact: true }).waitFor()
      assert.deepEqual(fixtures.academy_workspaces[0].state.setup.eventTypes.map(({ id, values }) => [id, values.name, values.enabled]), [
        ['workshop', 'School Workshop', 'Yes'], ['camp', 'Camp', 'No'],
      ])
      await page.reload()
      await page.getByRole('button', { name: 'Edit School Workshop', exact: true }).click()
      assert.equal(await page.getByRole('switch', { name: 'Available', exact: true }).isChecked(), true)
      assert.equal(await page.getByLabel('Minimum staff').inputValue(), '2')
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      if (width === 390) await page.getByRole('button', { name: 'Open menu', exact: true }).click()
      await page.getByRole('button', { name: 'Events', exact: true }).click()
      await page.getByRole('status', { name: 'Loading events' }).waitFor()
      assert.equal(await page.getByText('No events yet').count(), 0)
      releaseEvents()
      await page.getByRole('button', { name: 'Create event', exact: true }).click()
      await page.getByText('School Workshop', { exact: true }).click()
      assert.equal(await page.getByText('Camp', { exact: true }).count(), 0)
      await page.getByLabel('Event name').fill('Winter Workshop')
      await page.getByLabel('Location', { exact: true }).selectOption('school')
      await page.getByLabel('Room', { exact: true }).selectOption('studio')
      await page.getByLabel('Start date').fill('2027-01-02')
      await page.getByLabel('Start time').fill('10:00')
      await page.getByLabel('End time').fill('11:00')
      await page.getByLabel('Capacity').fill('1')
      assert.equal(await page.getByLabel('Instructor', { exact: true }).inputValue(), 'To be assigned')
      await page.getByRole('button', { name: 'Save event', exact: true }).click()
      await page.getByRole('heading', { name: 'Winter Workshop' }).waitFor()
      await page.getByLabel('Staffing', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('Staffing', { exact: true }).inputValue(), '0 of 2 assigned')
      assert.equal(await page.getByLabel('Instructor', { exact: true }).inputValue(), '')
      await page.goto(`${base.origin}/dashboard/calendar`)
      await page.getByLabel('Calendar date').fill('2027-01-02')
      await page.getByRole('button', { name: /Winter Workshop, Staffing: 0 of 2 assigned/ }).click()
      await page.getByRole('button', { name: 'Booking actions' }).click()
      await page.getByText('Open event', { exact: true }).click()
      await page.getByLabel('Staffing', { exact: true }).waitFor()
      await page.getByLabel('Instructor', { exact: true }).selectOption(instructorId)
      await page.getByRole('button', { name: 'Save instructor' }).click()
      await page.getByRole('button', { name: 'Remove Test Instructor' }).waitFor()
      assert.equal(await page.getByLabel('Staffing', { exact: true }).inputValue(), '1 of 2 assigned')
      await page.getByLabel('Instructor', { exact: true }).selectOption(instructors[1].id)
      await page.getByRole('button', { name: 'Save instructor' }).click()
      await page.getByRole('button', { name: 'Remove Second Instructor' }).waitFor()
      assert.equal(await page.getByLabel('Staffing', { exact: true }).inputValue(), '2 of 2 assigned')
      if (process.env.EVENTS_SCREENSHOTS) await page.screenshot({ path: `${process.env.EVENTS_SCREENSHOTS}/staffing-${width}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Remove Second Instructor' }).click()
      await page.getByRole('button', { name: 'Remove Second Instructor' }).waitFor({ state: 'hidden' })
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
      await page.getByRole('button', { name: /Winter Workshop, Staffing: 1 of 2 assigned/ }).click()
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
      console.log(`PASS ${width}px: Onboarding save/reload, create from saved type, staff, Calendar, roster, waitlist and denied access`)
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })