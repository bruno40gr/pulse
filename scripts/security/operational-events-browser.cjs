/* eslint-disable @typescript-eslint/no-require-imports -- Loopback-only browser fixture. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { createHarness, HEAD: tenant } = require('./synthetic-harness.cjs')
const fs = require('node:fs')
const description = 'Make music, meet new friends and discover something new at our Winter Workshop. Explore rhythm, melody and creative play through hands-on activities led by our instructors. Everyone will have time to try new instruments and share what they have learned.'
const base = new URL(process.env.EVENTS_REVIEW_URL || 'http://127.0.0.1:3279')
assert.equal(base.hostname, '127.0.0.1', 'Use an isolated local review host')

;(async () => {
  const interactive = process.env.EVENTS_INTERACTIVE === 'true'
  const browser = await chromium.launch({ channel: 'chrome', headless: !interactive })
  try {
    for (const width of interactive ? [1440] : [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.setDefaultTimeout(30000)
      const errors = []
      async function capture(name) {
        if (!process.env.EVENTS_SCREENSHOTS) return
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: `${process.env.EVENTS_SCREENSHOTS}/${name}-${width}.png`, fullPage: true })
      }
      page.on('pageerror', error => errors.push(error.message))
      let createFailure = false, failRoster = false, personCreates = 0, contactCreates = 0
      let savedMessage = '', messageRevision = 0
      let saved = null, denied = false, releaseEvents, releaseDrafts, revision = 0, failSave = false, conflictSave = false
      const drafts = new Map()
      const draftGate = new Promise(resolve => { releaseDrafts = resolve })
      const assigned = []
      const instructorId = '00000000-0000-0000-0000-000000000011'
      const instructors = [{ id: instructorId, name: 'Test Instructor' }, { id: '00000000-0000-0000-0000-000000000012', name: 'Second Instructor' }]
      const gate = new Promise(resolve => { releaseEvents = resolve })
      const students = ['Ada', 'Maya', 'Leo', 'Nora'].map((first_name, index) => ({ student_id: String(index + 1), person_id: `person-${index + 1}`, first_name, last_name: 'Student' }))
      let roster = new Map()
      const attendance = new Map()
      let reviewEvents = []
      const reviewRosters = new Map()
      const reviewSessions = new Map()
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
          if (name === 'list_operational_events') return { data: reviewEvents.length ? reviewEvents : saved ? [saved] : [], error: null }
          if (name === 'check_operational_event_configuration') return { data: { available: true }, error: null }
          if (name === 'manage_operational_event_draft' || name === 'book_operational_event_draft' || name === 'update_operational_event_configuration') {
            const previous = drafts.get(payload.p_id)
            if (payload.p_state) {
              if (failSave) return { data: null, error: { code: 'XX000' } }
              if (conflictSave) return { data: null, error: { code: 'P0003' } }
              if (payload.p_revision !== (previous?.revision ?? 0)) return { data: null, error: { code: 'P0003' } }
              const next = { id: payload.p_id, revision: payload.p_revision + 1, state: structuredClone(payload.p_state) }
              drafts.set(next.id, next)
               if (name === 'book_operational_event_draft' || name === 'update_operational_event_configuration') {
                 const state = next.state
                 saved = { id: next.id, name: state.name, event_type_id: state.typeId, event_type_name: 'School Workshop', location_id: 'school', room_id: 'studio',
                   starts_on: state.start, through_date: state.end, starts_at: state.dailySchedule.from, duration_minutes: 60,
                   capacity: Math.min(...state.activities.map(activity => activity.capacity)), notes: state.description, status: 'scheduled', minimum_staff: 2 }
                 next.booked_event_id = next.id
                 return { data: { event: saved, revision: next.revision }, error: null }
               }
              return { data: next, error: null }
            }
            return { data: payload.p_id ? previous : { drafts: [...drafts.values()].filter(row => !row.booked_event_id).map(row => ({ id: row.id, name: row.state.name, revision: row.revision, workflow: row.state.workflow })) }, error: null }
          }
          if (name === 'operational_onboarding_gateway') return { data: { instructors: [] }, error: null }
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
      state.setup.teachers = [{ id: instructorId, values: { name: 'Test Instructor', location: 'school', availability: JSON.stringify(Array.from({ length: 7 }, (_, day) => ({ day, from: 480, to: 1020 }))) } }]
      fixtures.academy_workspaces.push({ tenant_id: tenant, state, revision: 1 })
      const workspaceRoute = harness.load('app/api/academy/workspace/route.ts')
      const eventsRoute = harness.load('app/api/academy/events/route.ts')
      const draftsRoute = harness.load('app/api/academy/events/drafts/route.ts')
      async function serve(route, handler) {
        const request = route.request()
        const response = await handler(new Request(request.url(), {
          method: request.method(), headers: request.headers(), body: request.postData() ?? undefined,
        }))
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
      }
      await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url())
        if (url.hostname === 'res.cloudinary.com' && process.env.EVENTS_LOGO_FIXTURE) return route.fulfill({ contentType: 'image/png', body: fs.readFileSync(process.env.EVENTS_LOGO_FIXTURE) })
        if (url.origin !== base.origin) return route.abort()
        if (url.pathname === '/api/academy/workspace') return serve(route, workspaceRoute[request.method()])
        if (!url.pathname.startsWith('/api/')) return route.continue()
        const json = (data, status = 200) => route.fulfill({ json: data, status })
        if (url.pathname === '/api/account/identity') return json({ fullName: 'School Owner', firstName: 'School', avatarUrl: null, isDemo: false })
        if (url.pathname === '/api/account/me') return json({ tenantId: tenant, membershipId: 'member', isOwner: true, canManageEvents: true })
        if (url.pathname === '/api/leads' || url.pathname === '/api/inbox') return json({ count: 0 })
        if (url.pathname.startsWith('/api/notifications')) return json({ notifications: [], unreadCount: 0 })
        if (url.pathname === '/api/inbox/reconcile') return json({})
        if (url.pathname === '/api/communications/recipients') {
          const body = request.postDataJSON()
          return json({ selectedCount: body.contactIds.length, version: 'review-audience', excluded: [],
            recipients: body.contactIds.map(id => ({ destination: body.channel === 'email' ? 'parent@example.test' : '+15555550123',
              name: 'Review Parent', contactIds: [id] })) })
        }
        if (url.pathname === '/api/brand-settings') return json({ company_name: 'School' })
        if (url.pathname === '/api/communications/senders') return json({ senders: [{ email: 'school@example.test', name: 'School', mine: true }] })
        if (url.pathname === '/api/conversations/signature') return json({ name: 'School', title: '', personal: false })
        if (url.pathname === '/api/conversations/templates') return json({ templates: [] })
        if (url.pathname === '/api/contacts/check-sensitive') return json({ sensitive: false })
        if (url.pathname === '/api/contacts' || url.pathname === '/api/staff') return json([])
        if (url.pathname.startsWith('/api/campaigns')) throw new Error('Browser review must never create or send a campaign')
        if (url.pathname === '/api/contacts/search') {
          assert.equal(url.searchParams.get('tenant'), tenant)
          return json({ contacts: [{ id: 'existing-guardian', first_name: 'Existing', last_name: 'Guardian' }], truncated: false })
        }
        if (url.pathname === '/api/academy/operational-calendar') return json({ tenant, canManageEvents: true, occurrences: saved ? [{
          id: `event:${saved.id}:2027-01-02`, eventId: saved.id, kind: 'event', title: saved.name, program: saved.event_type_name, serviceType: 'Event',
          date: '2027-01-02', start: '10:00', end: '11:00', teacherId: assigned[0]?.id, teacherIds: assigned.map(person => person.id), teacherNames: assigned.map(person => person.name),
          teacherName: assigned.length < 2 ? `Staffing: ${assigned.length} of 2 assigned` : assigned.map(person => person.name).join(', '),
          status: 'Scheduled', studentIds: [], studentNames: [], room: 'Studio', roomId: 'studio',
        }] : [] })
        if (url.pathname === '/api/contacts/person') {
          if (createFailure) return json({ error: 'Could not add that student.' }, 503)
          const body = request.postDataJSON()
          assert.equal(body.tenant_id, tenant)
          if (body.as_student === false) {
            contactCreates++
            return json({ person: { id: 'guardian-person', name: `${body.first_name} ${body.last_name}` } }, 201)
          }
          assert.equal(body.phone, '5551234567')
          assert.equal(body.date_of_birth, '2012-03-04')
          personCreates++
          const student = { student_id: 'external-student', first_name: body.first_name, last_name: body.last_name }
          students.push(student)
          return json({ person: { id: 'external-person', name: `${body.first_name} ${body.last_name}` }, student: { id: student.student_id } }, 201)
        }
        if (!url.pathname.startsWith('/api/academy/events')) return json({}, 404)
        if (url.searchParams.get('tenant') !== tenant) return json({ error: 'Choose the review school.' }, 400)
        if (url.pathname === '/api/academy/events') {
          if (request.method() === 'GET') await gate
          return serve(route, eventsRoute[request.method()])
        }
        if (url.pathname === '/api/academy/events/drafts') {
          if (request.method() === 'GET' && !url.searchParams.has('draft_id')) await draftGate
          return serve(route, draftsRoute[request.method()])
        }
        const reviewing = reviewEvents.find(event => event.id === url.searchParams.get('event_id'))
        if (reviewing) { saved = reviewing; roster = reviewRosters.get(reviewing.id) }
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
        const entries = () => [...roster.values()].sort((a, b) => Number(a.status === 'waitlisted') - Number(b.status === 'waitlisted'))
        const sessions = () => (reviewSessions.get(saved.id) ?? [{ id: 'morning', name: 'Morning music', capacity: 1 }, { id: 'afternoon', name: 'Afternoon music', capacity: 12 }]).map(session => ({ ...session, confirmed: entries().filter(item => item.status === 'confirmed' && (!item.session_id || item.session_id === session.id)).length }))
        if (request.method() === 'POST') {
          if (failRoster) return json({ error: 'The participant could not be saved. Please try again.' }, 503)
          const body = request.postDataJSON()
          if (body.action === 'attendance') {
            attendance.set(`${body.student_id}:${body.session_id}:${body.date}`, body)
            return json({ event: saved, students: entries(), sessions: sessions(), dates: ['2027-01-02', '2027-01-04'], timezone: 'America/Los_Angeles', attendance: [...attendance.values()] })
          }
          if (body.action === 'message') { savedMessage = body.message; messageRevision++; return json({ event: saved, students: entries(), message: savedMessage, message_revision: messageRevision, sessions: [] }) }
          const { student_id } = body
          const previous = roster.get(student_id)
          let status = body.status ?? previous?.status ?? 'confirmed'
          const sessionId = body.session_id === undefined ? previous?.session_id ?? null : body.session_id
          if (['confirmed', 'waitlisted'].includes(status)) status = sessions().some(session => (!sessionId || session.id === sessionId) && entries().filter(item => item.student_id !== student_id && item.status === 'confirmed' && (!item.session_id || item.session_id === session.id)).length >= session.capacity) ? 'waitlisted' : 'confirmed'
          const student = students.find(item => item.student_id === student_id)
          assert.ok(student)
          if (status === 'removed') roster.delete(student_id)
          else roster.set(student_id, { ...student, ...previous, status, session_id: body.session_id === undefined ? previous?.session_id ?? null : body.session_id, attended: status === 'confirmed' ? body.attended ?? previous?.attended ?? false : false, waitlisted_at: status === 'waitlisted' ? previous?.waitlisted_at ?? new Date().toISOString() : null })
        }
        if (request.method() === 'POST' && !entries().some(item => item.status === 'confirmed' && (!item.session_id || item.session_id === 'morning'))) {
          const first = entries().filter(item => item.status === 'waitlisted').sort((a, b) => a.waitlisted_at.localeCompare(b.waitlisted_at))[0]
          if (first) roster.set(first.student_id, { ...first, status: 'confirmed', waitlisted_at: null })
        }
        const q = url.searchParams.get('q')?.toLowerCase()
        return q ? json({ students: students.filter(student => student.first_name.toLowerCase().includes(q)).map(student => ({ ...student, status: roster.get(student.student_id)?.status ?? null })) }) : json({ event: saved, students: entries(), message: savedMessage, message_revision: messageRevision, sessions: sessions(), dates: ['2027-01-02', '2027-01-04'], timezone: 'America/Los_Angeles', attendance: [...attendance.values()] })
      })

      const initialEvents = await eventsRoute.GET(new Request(`${base.origin}/api/academy/events?tenant=${tenant}`))
      assert.equal(initialEvents.status, 200)
      assert.deepEqual((await initialEvents.json()).event_types, [])
      await page.goto(`${base.origin}/school-setup?tenant=${tenant}&section=eventTypes`)
      await page.getByRole('button', { name: 'Edit Workshop', exact: true }).click()
      await page.getByLabel('Name', { exact: true }).fill('School Workshop')
      await page.getByRole('switch', { name: 'Available', exact: true }).check()
      await page.getByRole('switch', { name: 'Automatically fill open seats from the waitlist', exact: true }).check()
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
      assert.equal(await page.getByRole('button', { name: 'Events', exact: true }).count(), 0)
      await page.goto(`${base.origin}/dashboard/events?tenant=${tenant}`)
      await page.getByRole('status', { name: 'Loading events' }).waitFor()
      assert.equal(await page.getByText('No events yet').count(), 0)
      releaseEvents()
      await page.waitForTimeout(150)
      assert.equal(await page.getByRole('button', { name: 'Create event', exact: true }).count(), 0, 'Wait for drafts as well as bookings')
      releaseDrafts()
      await page.getByRole('button', { name: 'Create event', exact: true }).click()
      await page.getByText('School Workshop', { exact: true }).click()
      assert.equal(await page.getByText('Camp', { exact: true }).count(), 0)
      await page.getByLabel('Event name').fill('Winter Workshop')
      assert.equal(await page.locator('aside').count(), 0, 'Create event hides dashboard navigation')
      assert.equal(await page.getByRole('button', { name: 'Open menu', exact: true }).count(), 0)
      assert.equal(await page.getByLabel('Location', { exact: true }).inputValue(), 'School')
      await page.getByLabel('Event date', { exact: true }).fill('2027-01-02')
      await page.getByLabel('Start time').fill('10:00')
      await page.getByLabel('End time').fill('11:00')
      await page.getByLabel('Description', { exact: true }).fill(description)
      await page.getByRole('switch', { name: 'Runs over multiple days', exact: true }).check()
      await page.getByLabel('End date', { exact: true }).fill('2027-01-04')
      const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')
      await page.locator('input[type="file"]').setInputFiles({ name: 'workshop.png', mimeType: 'image/png', buffer: image })
      await page.getByRole('status').filter({ hasText: 'Uploaded: workshop.png' }).waitFor()
      await page.getByRole('button', { name: 'Replace image', exact: true }).waitFor()
      const overviewGap = await page.getByLabel('Location', { exact: true }).evaluate(element => getComputedStyle(element.parentElement.parentElement).rowGap)
      assert.equal(overviewGap, '28px', 'Overview fields retain spacing outside the prototype shell')
      await capture('event-overview')
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByLabel('Room', { exact: true }).selectOption('Studio')
      await page.getByRole('button', { name: 'Increase minimum age for session 1', exact: true }).click()
      assert.equal(await page.getByLabel('Minimum age', { exact: true }).inputValue(), '3')
      await page.getByRole('button', { name: 'Increase maximum age for session 1', exact: true }).click()
      assert.equal(await page.getByLabel('Maximum age', { exact: true }).inputValue(), '10')
      await page.getByLabel('Capacity', { exact: true }).fill('1')
      await page.getByRole('button', { name: 'Increase capacity for session 1', exact: true }).click()
      assert.equal(await page.getByLabel('Capacity', { exact: true }).inputValue(), '2')
      await page.getByRole('button', { name: 'Decrease capacity for session 1', exact: true }).click()
      assert.equal(await page.getByLabel('Capacity', { exact: true }).inputValue(), '1')
      assert.equal(await page.getByLabel('Capacity', { exact: true }).evaluate(element => element.type), 'text')
      assert.equal(await page.getByLabel('Minimum age', { exact: true }).evaluate(element => element.type), 'text')
      assert.equal(await page.getByLabel('Maximum age', { exact: true }).evaluate(element => element.type), 'text')
      await page.getByRole('switch', { name: 'This event has multiple sessions', exact: true }).check()
      await page.getByText('Separate activities at the same time, for example, beginner music and advanced music.', { exact: true }).waitFor()
      await page.getByLabel('Session name').fill('Morning music')
      await page.getByRole('button', { name: 'Add session', exact: true }).click()
      await page.getByLabel('Session name').nth(1).fill('Afternoon music')
      await page.getByLabel('Room', { exact: true }).nth(1).selectOption('Studio')
      await page.getByRole('switch', { name: 'Use multiple rooms', exact: true }).nth(0).check()
      await capture('event-details')
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByRole('table', { name: 'Events', exact: true }).waitFor()
      assert.equal(saved, null, 'Saving a draft does not book a room')
      await page.getByRole('cell', { name: 'Draft', exact: true }).waitFor()
      await page.reload()
      await page.getByRole('table', { name: 'Events', exact: true }).getByRole('button', { name: 'Continue', exact: true }).click()
      assert.equal(await page.getByLabel('Session name').nth(1).inputValue(), 'Afternoon music')
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByLabel('Price (USD)').fill('125')
      await page.getByRole('switch', { name: 'This event is free', exact: true }).check()
      assert.equal(await page.getByLabel('Price (USD)').inputValue(), '0')
      assert.equal(await page.getByLabel('Price (USD)').isDisabled(), true)
      await page.getByRole('switch', { name: 'This event is free', exact: true }).uncheck()
      assert.equal(await page.getByLabel('Price (USD)').inputValue(), '125')
      await page.getByRole('heading', { name: 'Payment options', exact: true, level: 2 }).waitFor()
      await page.getByRole('radio', { name: 'Require a deposit', exact: true }).check()
      await page.getByLabel('Deposit (USD)').fill('25')
      assert.equal(await page.getByRole('switch', { name: /Require staff approval/ }).count(), 0)
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByLabel('Participation agreement', { exact: true }).fill('School workshop participation agreement.')
      await page.getByRole('switch', { name: 'Emergency contact', exact: true }).uncheck()
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByRole('article', { name: 'Event preview' }).waitFor()
      const previewSettings = page.getByRole('region', { name: 'Event settings', exact: true })
      await previewSettings.getByText('$25.00', { exact: true }).waitFor()
      await previewSettings.getByRole('button', { name: 'Read participation agreement', exact: true }).click()
      await page.getByRole('dialog', { name: 'Participation agreement', exact: true }).getByText('School workshop participation agreement.', { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      assert.equal(await previewSettings.locator('input, select, textarea').count(), 0)
      assert.equal(await previewSettings.getByRole('button').count(), 1)
      assert.equal(await page.getByRole('switch', { name: 'Enable public listing' }).count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await capture('event-review')
      failSave = true
      await page.getByRole('button', { name: 'Save event', exact: true }).click()
      await page.getByText('Event drafts could not be reached. Please try again.', { exact: true }).waitFor()
      assert.equal(await page.getByRole('article', { name: 'Event preview' }).count(), 1)
      failSave = false
      conflictSave = true
      await page.getByRole('button', { name: 'Save event', exact: true }).click()
      await page.getByText('This draft has changed. Reopen it before saving.', { exact: true }).waitFor()
      assert.equal(await page.getByRole('article', { name: 'Event preview' }).count(), 1)
      conflictSave = false
      await page.getByRole('button', { name: 'Save event', exact: true }).click()
      await page.getByRole('table', { name: 'Events', exact: true }).getByRole('button', { name: 'Winter Workshop', exact: true }).waitFor()
      assert.equal(await page.getByRole('table', { name: 'Event drafts', exact: true }).count(), 0)
      const draft = [...drafts.values()][0]
      assert.equal(draft.state.activities.length, 2)
      assert.equal(draft.state.price, '125')
      assert.equal(draft.state.deposit, '25')
      assert.equal(draft.state.approval, false)
      assert.equal(draft.state.published, false)
      assert.ok(draft.state.image.startsWith('data:image/png;base64,'))
      assert.equal(draft.state.waiver, 'School workshop participation agreement.')
      assert.ok(!draft.state.questionChoices.includes('Emergency contact'))
      assert.deepEqual(draft.state.dailySchedule.days, ['Saturday'])
      assert.equal(draft.state.end, '2027-01-04')
      assert.equal(saved.id, draft.id)
      assert.equal(saved.capacity, 1)
      await page.goto(`${base.origin}/dashboard/events?tenant=${tenant}&event_id=${saved.id}`)
      await page.getByRole('heading', { name: 'Winter Workshop', level: 1 }).waitFor()
      await page.getByRole('button', { name: 'Edit event', exact: true }).click()
      await page.getByRole('heading', { name: 'Edit event', exact: true }).waitFor()
      assert.equal(await page.locator('aside').count(), 0, 'Edit event hides dashboard navigation')
      assert.equal(await page.getByLabel('Event name').inputValue(), 'Winter Workshop')
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByLabel('Room', { exact: true }).selectOption('')
      await capture('edit-event-unassigned')
      failSave = true
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByText('Event drafts could not be reached. Please try again.', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('Room', { exact: true }).inputValue(), '')
      failSave = false
      await page.getByLabel('Room', { exact: true }).selectOption('Studio')
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByRole('heading', { name: 'Winter Workshop', exact: true, level: 1 }).waitFor()
      await page.getByRole('button', { name: 'Details', exact: true }).click()
      await page.getByRole('article', { name: 'Event details', exact: true }).waitFor()
      await page.getByRole('img', { name: 'Winter Workshop', exact: true }).waitFor()
      const imageBox = await page.getByRole('img', { name: 'Winter Workshop', exact: true }).boundingBox()
      const descriptionBox = await page.getByText(description, { exact: true }).boundingBox()
      assert.ok(imageBox && descriptionBox && descriptionBox.y >= imageBox.y + imageBox.height, 'Description follows the event image')
      assert.equal(await page.getByLabel('Event name', { exact: true }).count(), 0)
      assert.equal(await page.getByLabel('Staffing', { exact: true }).count(), 0)
      assert.equal(await page.getByRole('article', { name: 'Event details', exact: true }).locator('input,select,button').count(), 0)
      await page.goto(`${base.origin}/dashboard/calendar`)
      await page.getByLabel('Calendar date').fill('2027-01-02')
      await page.getByRole('group', { name: 'View by', exact: true }).getByRole('button', { name: 'Teacher', exact: true }).click()
      await page.getByRole('group', { name: 'Calendar range', exact: true }).getByRole('button', { name: 'Day', exact: true }).click()
      const teacherSlot = page.locator(`[data-resource-column="${instructorId}"] button[aria-label^="Book "]`).first()
      await teacherSlot.focus()
      await page.keyboard.press('Enter')
      await page.getByRole('dialog').getByRole('button', { name: 'Choose Event', exact: true }).click()
      await page.waitForURL(url => url.pathname === '/dashboard/events' && url.searchParams.get('instructor_id') === instructorId)
      assert.equal(new URL(page.url()).searchParams.get('tenant'), tenant)
      await page.getByRole('table', { name: 'Events', exact: true }).getByRole('button', { name: 'Winter Workshop', exact: true }).click()
      await page.getByRole('button', { name: 'Details', exact: true }).click()
      await page.getByRole('button', { name: 'Edit event', exact: true }).click()
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      assert.equal(await page.getByRole('button', { name: 'Instructor', exact: true }).innerText(), 'Test Instructor')
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByRole('article', { name: 'Event details', exact: true }).waitFor()
      await page.goto(`${base.origin}/dashboard/calendar`)
      await page.getByLabel('Calendar date').fill('2027-01-02')
      await page.getByRole('button', { name: /Winter Workshop, Staffing: 0 of 2 assigned/ }).click()
      await page.getByRole('button', { name: 'Booking actions' }).click()
      await page.getByText('Open event', { exact: true }).click()
      await page.getByRole('button', { name: 'Details', exact: true }).click()
      await page.getByRole('article', { name: 'Event details', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Edit event', exact: true }).click()
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByText('0 of 2 assigned', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Instructor', exact: true }).click()
      const labelGap = await page.getByRole('button', { name: 'Instructor', exact: true }).evaluate(button => {
        const label = button.previousElementSibling
        return label ? button.getBoundingClientRect().top - label.getBoundingClientRect().bottom : -1
      })
      assert.ok(labelGap >= 0 && labelGap <= 8, `Instructor label stays beside its control (${labelGap}px)`)
      await page.getByRole('option', { name: 'Test Instructor', exact: true }).click()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Save instructor' }).click()
      await page.getByRole('button', { name: 'Remove Test Instructor' }).waitFor()
      await page.getByText('1 of 2 assigned', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Instructor', exact: true }).click()
      await page.getByRole('option', { name: 'Second Instructor', exact: true }).click()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Save instructor' }).click()
      await page.getByRole('button', { name: 'Remove Second Instructor' }).waitFor()
      await page.getByText('2 of 2 assigned', { exact: true }).waitFor()
      if (process.env.EVENTS_SCREENSHOTS) await page.screenshot({ path: `${process.env.EVENTS_SCREENSHOTS}/staffing-${width}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Remove Second Instructor' }).click()
      await page.getByRole('button', { name: 'Remove Second Instructor' }).waitFor({ state: 'hidden' })
      for (let step = 1; step < 4; step++) await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByRole('article', { name: 'Event preview' }).waitFor()
      assert.equal(await page.getByRole('button', { name: 'Continue', exact: true }).count(), 0)
      await page.getByRole('button', { name: 'Save & close', exact: true }).last().click()
      await page.getByRole('article', { name: 'Event preview' }).waitFor({ state: 'hidden' })
      await page.getByRole('article', { name: 'Event details', exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: 'Remove Test Instructor' }).count(), 0)
      await page.getByText('Test Instructor', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      await page.getByRole('heading', { name: 'Morning music', exact: true }).waitFor()
      const add = async name => {
        const section = page.getByRole('heading', { name: 'Morning music', exact: true }).locator('..').locator('..').locator('..')
        await section.getByRole('button', { name: /^(Add participant|Add to waitlist)$/ }).first().click()
        await page.getByRole('searchbox', { name: 'Search students' }).fill(name)
        await page.getByRole('radio', { name: `${name} Student` }).check()
      }
      assert.equal(await page.getByLabel('Fill seat 1 in Morning music').count(), 1)
      await add('Ada')
      await page.getByRole('button', { name: 'Enroll', exact: true }).click()
      await page.getByRole('table', { name: 'Morning music seats' }).getByText('Ada Student', { exact: true }).waitFor()
      await add('Maya')
      await page.getByRole('dialog').getByRole('button', { name: 'Add to waitlist', exact: true }).click()
      await page.getByRole('table', { name: 'Morning music waitlist' }).getByText('Maya Student', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('Registration status', { exact: true }).count(), 0)
      assert.equal(await page.getByLabel('Attended: Ada Student').count(), 0)
      await page.getByRole('button', { name: 'Prospects', exact: true }).click()
      await page.getByRole('button', { name: 'Add prospect', exact: true }).click()
      await page.getByRole('searchbox', { name: 'Search students' }).fill('Leo')
      await page.getByRole('radio', { name: 'Leo Student' }).check()
      await page.getByLabel('Session', { exact: true }).selectOption('morning')
      await page.getByRole('dialog').getByRole('button', { name: 'Add prospect', exact: true }).click()
      await page.getByRole('table', { name: 'Prospects', exact: true }).getByText('Leo Student', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Join waitlist', exact: true }).click()
      await page.getByRole('table', { name: 'Prospects', exact: true }).getByText('Leo Student', { exact: true }).waitFor({ state: 'hidden' })
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      await page.getByRole('table', { name: 'Morning music waitlist' }).getByText('Leo Student', { exact: true }).waitFor()
      await capture('participants')
      await page.getByRole('button', { name: 'Actions for Ada Student', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Remove', exact: true }).click()
      await page.getByRole('table', { name: 'Morning music seats' }).getByText('Maya Student', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Attendance', exact: true }).click()
      assert.equal(await page.getByRole('heading', { name: 'Attendance', exact: true }).count(), 0)
      assert.equal(await page.getByText('Attendance needed', { exact: true }).count(), 0)
      await page.clock.install({ time: new Date('2027-01-03T12:00:00Z') })
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      await page.getByRole('button', { name: 'Attendance', exact: true }).click()
      await page.getByText('Attendance needed', { exact: true }).waitFor()
      assert.equal(await page.getByText('Attendance needed', { exact: true }).count(), 1)
      const alignment = await page.getByRole('button', { name: 'Maya Student', exact: true }).first().evaluate(name => {
        const row = name.parentElement
        const controls = row.querySelector('[role="group"]')
        const warning = row.querySelector('span')
        const n = name.getBoundingClientRect(), c = controls.getBoundingClientRect(), w = warning.getBoundingClientRect()
        return { delta: Math.abs((n.top + n.bottom) / 2 - (c.top + c.bottom) / 2), warningDelta: Math.abs((n.top + n.bottom) / 2 - (w.top + w.bottom) / 2), controlsRight: c.right <= innerWidth, nameAlignment: getComputedStyle(name).justifySelf }
      })
      if (width >= 768) assert.ok(alignment.delta < 2, 'Name and attendance controls stay horizontally aligned on desktop')
      if (width >= 768) assert.ok(alignment.warningDelta < 2, 'Attendance warning and name share one row on desktop')
      assert.equal(alignment.controlsRight, true)
      assert.equal(alignment.nameAlignment, 'start')
      await capture('attendance-needed')
      const firstAttendance = page.getByRole('group', { name: 'Attendance for Maya Student in Morning music on 2027-01-02', exact: true })
      const nextAttendance = page.getByRole('group', { name: 'Attendance for Maya Student in Morning music on 2027-01-04', exact: true })
      await firstAttendance.getByRole('button', { name: 'Present', exact: true }).click()
      await page.waitForFunction(() => document.querySelector('[aria-label="Attendance for Maya Student in Morning music on 2027-01-02"] button[aria-pressed="true"]')?.textContent === 'Present')
      assert.equal(await nextAttendance.locator('[aria-pressed="true"]').count(), 0)
      await nextAttendance.getByRole('button', { name: 'No-show', exact: true }).click()
      await page.waitForFunction(() => document.querySelector('[aria-label="Attendance for Maya Student in Morning music on 2027-01-04"] button[aria-pressed="true"]')?.textContent === 'No-show')
      await capture('attendance')
      await page.getByRole('button', { name: 'Communications', exact: true }).click()
      await page.getByRole('region', { name: 'Event communication recipients' }).waitFor()
      await page.getByLabel('Recipients', { exact: true }).selectOption('confirmed')
      await page.getByRole('checkbox', { name: 'Maya Student', exact: true }).waitFor()
      assert.equal(await page.getByRole('checkbox', { name: 'Leo Student', exact: true }).count(), 0)
      const recipientRow = page.getByRole('checkbox', { name: 'Maya Student', exact: true })
      const beforeSelection = await recipientRow.boundingBox()
      await page.getByLabel('Select all participants', { exact: true }).check()
      const afterSelection = await recipientRow.boundingBox()
      assert.ok(beforeSelection && afterSelection)
      assert.ok(Math.abs(beforeSelection.y - afterSelection.y) < 1, 'selection must not move participant rows')
      assert.equal(await page.getByRole('region', { name: 'Table results and actions' }).evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(0, 190, 223)')
      assert.equal(await page.getByRole('button', { name: 'Send SMS', exact: true }).isEnabled(), true)
      await capture('communications')
      await page.getByRole('button', { name: 'Send SMS', exact: true }).click()
      await page.getByText('Actual SMS recipients', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('Session', { exact: true }).count(), 0)
      assert.equal(await page.getByLabel('Event sections', { exact: true }).count(), 0)
      await page.getByRole('heading', { name: 'Compose message', exact: true, level: 1 }).waitFor()
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Winter Workshop', exact: true }).waitFor()
      await page.getByText('Review Parent', { exact: true }).first().waitFor()
      const footer = await page.locator('footer[aria-label="Composer actions"]').boundingBox()
      const editor = await page.getByRole('textbox', { name: 'SMS message' }).boundingBox()
      assert.ok(footer && editor && footer.y >= editor.y + editor.height, 'one footer follows the editor and preview')
      assert.equal(await page.getByRole('dialog', { name: 'Event message composer' }).count(), 0)
      await page.getByPlaceholder('Write your message... Use {first_name} to personalize.').fill('Event reminder draft')
      if (width > 960) {
        const split = await page.locator('[class*="eventComposer"]').evaluate(root => {
          const columns = root.firstElementChild.children
          return [...columns].map(column => column.getBoundingClientRect().width)
        })
        assert.equal(split.length, 2)
        assert.ok(Math.abs(split[0] - split[1]) < 1, 'SMS editor and preview columns have equal widths')
      }
      await capture('communications-composer')
      await page.goBack()
      await page.getByLabel('Recipients', { exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: 'Communications', exact: true }).getAttribute('aria-pressed'), 'true')
      await page.goForward()
      assert.equal(await page.getByPlaceholder('Write your message... Use {first_name} to personalize.').inputValue(), 'Event reminder draft')
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Winter Workshop', exact: true }).click()
      await page.getByLabel('Recipients', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Send SMS', exact: true }).click()
      assert.equal(await page.getByPlaceholder('Write your message... Use {first_name} to personalize.').inputValue(), 'Event reminder draft')
      await page.getByRole('button', { name: 'Back to recipients', exact: true }).click()
      assert.equal(await page.getByRole('group', { name: 'Message channel', exact: true }).count(), 0)
      await page.getByRole('button', { name: 'Send email', exact: true }).click()
      await page.getByLabel('Send email from', { exact: true }).waitFor()
      await capture('communications-email')
      await page.getByRole('button', { name: 'Back to recipients', exact: true }).click()
      assert.equal(await page.getByLabel('Email delivery', { exact: true }).count(), 0)
      await page.getByRole('button', { name: 'Send SMS to Maya Student', exact: true }).click()
      await page.getByText('Actual SMS recipients', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Back to recipients', exact: true }).click()
      await page.getByRole('button', { name: 'Send email to Maya Student', exact: true }).click()
      await page.getByLabel('Send email from', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Back to recipients', exact: true }).click()
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      assert.equal(await page.getByLabel('Attended: Maya Student').count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await add('Ada')
      await page.getByRole('searchbox', { name: 'Search students' }).fill('')
      const participantDialog = page.getByRole('dialog', { name: 'Add participant', exact: true })
      await participantDialog.getByRole('heading', { name: 'Search students', exact: true, level: 2 }).waitFor()
      const pickerGap = () => participantDialog.evaluate(dialog => {
        const radio = dialog.querySelector('input[value="new"]')
        const heading = dialog.querySelector('h2:not([id])')
        return heading.getBoundingClientRect().top - radio.closest('fieldset').getBoundingClientRect().bottom
      })
      const existingGap = await pickerGap()
      await participantDialog.getByRole('radio', { name: 'New contact', exact: true }).check()
      await participantDialog.getByRole('heading', { name: 'Add student', exact: true }).waitFor()
      assert.equal(await pickerGap(), existingGap, 'Existing and new picker headings have the same inset')
      await participantDialog.getByRole('radio', { name: 'Existing contact', exact: true }).check()
      assert.equal(await page.getByLabel('Registration status', { exact: true }).count(), 0)
      await participantDialog.getByRole('switch', { name: 'Classes are for this person', exact: true }).uncheck()
      await participantDialog.getByRole('searchbox', { name: 'Search contacts', exact: true }).fill('Guardian')
      await participantDialog.getByRole('radio', { name: 'Existing Guardian', exact: true }).check()
      assert.equal(await participantDialog.getByRole('button', { name: 'Add to waitlist', exact: true }).isDisabled(), true)
      const contactTypes = participantDialog.getByRole('radio', { name: 'New contact', exact: true })
      await contactTypes.first().check()
      await participantDialog.getByLabel('First name', { exact: true }).fill('Guardian')
      await participantDialog.getByLabel('Last name', { exact: true }).fill('Contact')
      await participantDialog.getByRole('heading', { name: 'Contact details', exact: true }).waitFor()
      await participantDialog.getByRole('button', { name: 'Add and select', exact: true }).click()
      await participantDialog.getByRole('radio', { name: 'Guardian Contact', exact: true }).waitFor()
      assert.equal(contactCreates, 1)
      assert.equal(personCreates, 0, 'Creating the contact must not create or enroll a student')
      assert.equal(await participantDialog.getByRole('button', { name: 'Add to waitlist', exact: true }).isDisabled(), true)
      await contactTypes.last().check()
      await participantDialog.getByRole('heading', { name: 'Add student', exact: true }).waitFor()
      await participantDialog.getByLabel('First name', { exact: true }).fill('External')
      await participantDialog.getByLabel('Last name', { exact: true }).fill('Visitor')
      await participantDialog.getByRole('switch', { name: 'Classes are for this person', exact: true }).check()
      await participantDialog.getByRole('switch', { name: 'Classes are for this person', exact: true }).uncheck()
      assert.equal(await participantDialog.getByLabel('First name', { exact: true }).inputValue(), 'External')
      assert.equal(await participantDialog.getByRole('radio', { name: 'Guardian Contact', exact: true }).isChecked(), true)
      await capture('separate-student')
      for (const [label, value] of Object.entries({ 'First name': 'External', 'Last name': 'Visitor', Email: 'external@example.invalid', Phone: '5551234567', Birthday: '2012-03-04' })) await page.getByLabel(label, { exact: true }).fill(value)
      await page.getByRole('radio', { name: 'Existing contact', exact: true }).last().check()
      await page.getByRole('radio', { name: 'New contact', exact: true }).last().check()
      assert.equal(await page.getByLabel('First name', { exact: true }).inputValue(), 'External')
      createFailure = true
      await page.getByRole('button', { name: 'Add and select', exact: true }).click()
      await page.getByText('Could not add that student.', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('Phone', { exact: true }).inputValue(), '5551234567')
      createFailure = false
      await capture('new-participant')
      await page.getByRole('button', { name: 'Add and select', exact: true }).click()
      await page.getByRole('radio', { name: 'External Visitor', exact: true }).waitFor()
      failRoster = true
      await page.getByRole('dialog').getByRole('button', { name: 'Add to waitlist', exact: true }).click()
      await page.getByText('The participant could not be saved. Please try again.', { exact: true }).waitFor()
      failRoster = false
      await page.getByRole('dialog').getByRole('button', { name: 'Add to waitlist', exact: true }).click()
      await page.getByRole('table', { name: 'Morning music waitlist' }).getByText('External Visitor', { exact: true }).waitFor()
      assert.equal(personCreates, 1, 'Roster retry reuses the new canonical student')
      assert.equal(await page.getByLabel('Registration status for Guardian Contact', { exact: true }).count(), 0)
      assert.equal(await page.getByLabel('Registration status for Existing Guardian', { exact: true }).count(), 0)
      await page.getByRole('button', { name: 'Details', exact: true }).click()
      denied = true
      await page.getByRole('button', { name: 'Participants', exact: true }).click()
      await page.getByText('Student access is required.').waitFor()
      assert.equal(await page.getByText('No participants yet.').count(), 0)
      assert.deepEqual(errors, [])
      console.log(`PASS ${width}px: Onboarding, shared five-step Events save/reload/resume, saved-event editing, deferred room selection and failed-edit retention; booked-event staffing, Calendar, roster, waitlist and denied access (synthetic RPC)`)
      if (interactive || process.env.EVENTS_OWNER_FIXTURE === 'true') {
        denied = false
        // Owner-review data stays inside this window's synthetic adapter.
        for (const [index, status] of ['confirmed', 'waitlisted', 'prospect', 'interested'].entries()) {
          roster.set(students[index].student_id, { ...students[index], status, waitlisted_at: null })
        }
        fixtures.academy_workspaces[0].state.setup.eventTypes.push(
          { id: 'concert', values: { name: 'Concert', description: 'A public performance.', enabled: 'Yes' } },
          { id: 'masterclass', values: { name: 'Masterclass', description: 'An instructor-led masterclass.', enabled: 'Yes' } },
        )
        const reviewDraft = structuredClone(drafts.get(saved.id))
        reviewDraft.id = '00000000-0000-0000-0000-000000000099'
        reviewDraft.state.id = reviewDraft.id
        reviewDraft.state.name = 'Spring Workshop draft'
        delete reviewDraft.booked_event_id
        drafts.set(reviewDraft.id, reviewDraft)
        drafts.get(saved.id).state.image = `data:image/jpeg;base64,${fs.readFileSync(`${__dirname}/../../public/images/services/piano.jpg`).toString('base64')}`
        await page.goto(`${base.origin}/dashboard/events?tenant=${tenant}`)
        await page.getByRole('table', { name: 'Events', exact: true }).waitFor()
        assert.equal(await page.getByRole('table').count(), 1)
        await capture('owner-event-list')
        await page.getByRole('button', { name: 'Spring Workshop draft', exact: true }).click()
        await page.getByRole('heading', { name: 'Create event', exact: true }).waitFor()
        assert.equal(await page.locator('aside').count(), 0)
        await page.goto(`${base.origin}/dashboard/events?tenant=${tenant}`)
        await page.getByRole('table', { name: 'Events', exact: true }).getByRole('button', { name: 'Winter Workshop', exact: true }).click()
        await page.getByRole('heading', { name: 'Morning music', exact: true }).waitFor()
        await capture('owner-participants')
        await page.getByRole('button', { name: 'Details', exact: true }).click()
        await page.getByText(description, { exact: true }).waitFor()
        const poster = page.getByRole('article', { name: 'Event details', exact: true })
        await poster.getByRole('heading', { name: 'Winter Workshop', exact: true }).waitFor()
        await poster.getByText('Instructor', { exact: true }).waitFor()
        await poster.getByText('Capacity Morning music: 1 participant · Afternoon music: 12 participants', { exact: true }).waitFor()
        await poster.getByText('Age range Morning music: 3–10 · Afternoon music: All ages', { exact: true }).waitFor()
        const presentation = await poster.evaluate(article => {
          const title = article.querySelector('h2')
          const header = article.querySelector('header')
          const badge = header.querySelector('span')
          const description = article.querySelector(':scope > p')
          const image = article.querySelector('img')
          return { titleSize: parseFloat(getComputedStyle(title).fontSize), descriptionSize: getComputedStyle(description).fontSize,
            factSizes: [...article.querySelectorAll('[data-event-facts] p')].map(fact => getComputedStyle(fact).fontSize),
            imageBeforeDescription: image.getBoundingClientRect().bottom <= description.getBoundingClientRect().top,
            badgeRight: badge.getBoundingClientRect().right, headerRight: header.getBoundingClientRect().right }
        })
        assert.ok(presentation.titleSize > parseFloat(presentation.descriptionSize))
        assert.ok(presentation.factSizes.length > 0)
        assert.ok(presentation.factSizes.every(size => parseFloat(size) === 15 && parseFloat(size) < parseFloat(presentation.descriptionSize)))
        assert.ok(presentation.imageBeforeDescription)
        assert.ok(Math.abs(presentation.badgeRight - presentation.headerRight) < 2)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
        const settings = page.getByRole('region', { name: 'Event settings', exact: true })
        await settings.getByText('$25.00', { exact: true }).waitFor()
        await settings.getByText('$125.00', { exact: true }).waitFor()
        const policyLink = settings.getByRole('button', { name: 'Read participation agreement', exact: true })
        await policyLink.click()
        const policyDialog = page.getByRole('dialog', { name: 'Participation agreement', exact: true })
        await policyDialog.getByText('School workshop participation agreement.', { exact: true }).waitFor()
        assert.equal(await policyDialog.locator('input, textarea, select').count(), 0)
        await capture('owner-policy')
        await page.keyboard.press('Escape')
        await policyDialog.waitFor({ state: 'hidden' })
        await policyLink.focus()
        await page.keyboard.press('Enter')
        await policyDialog.waitFor()
        await policyDialog.getByRole('button', { name: 'Close', exact: true }).click()
        await policyDialog.waitFor({ state: 'hidden' })
        assert.equal(await policyLink.evaluate(node => node === document.activeElement), true)
        await settings.getByRole('heading', { name: 'Registration questions', exact: true }).waitFor()
        assert.equal(await settings.getByText('Emergency contact', { exact: true }).count(), 0)
        assert.equal(await settings.locator('input, select, textarea').count(), 0)
        assert.equal(await settings.getByRole('button').count(), 1)
        const geometry = await page.locator('[data-event-summary]').evaluate(summary => {
          const poster = summary.querySelector('[data-event-poster-column]').getBoundingClientRect()
          const settings = summary.querySelector('[data-event-settings]').getBoundingClientRect()
          return { poster: { x: poster.x, y: poster.y, width: poster.width, bottom: poster.bottom }, settings: { x: settings.x, y: settings.y, width: settings.width } }
        })
        if (width === 1440) {
          assert.ok(Math.abs(geometry.poster.width / geometry.settings.width - 3) < 0.05)
          assert.ok(Math.abs(geometry.poster.y - geometry.settings.y) < 2)
        } else {
          assert.ok(geometry.settings.y >= geometry.poster.bottom)
          assert.ok(Math.abs(geometry.poster.width - geometry.settings.width) < 2)
        }
        await page.getByText('When January 2nd through January 4th, 2027, 10 AM until 11 AM · Saturday', { exact: true }).waitFor()
        await capture('owner-details')
        await page.getByRole('button', { name: 'Edit event', exact: true }).click()
        for (const name of ['School Workshop', 'Concert', 'Masterclass']) await page.getByText(name, { exact: true }).waitFor()
        await capture('owner-overview')
        const template = structuredClone(drafts.get(saved.id))
        for (const [index, name, capacity, confirmedCount, waitlistCount] of [
          [0, 'Beginner Music Workshop', 8, 3, 0], [1, 'Piano Masterclass', 6, 6, 3],
        ]) {
          const id = `00000000-0000-0000-0000-00000000009${index}`
          const example = { ...saved, id, name, capacity, event_type_id: index ? 'masterclass' : 'workshop', event_type_name: index ? 'Masterclass' : 'School Workshop' }
          reviewEvents.push(example)
          const draft = structuredClone(template)
          draft.id = id; draft.booked_event_id = id; draft.state.id = id; draft.state.name = name; draft.state.typeId = example.event_type_id
          draft.state.activities = [{ ...draft.state.activities[0], id: 'music', name: index ? 'Piano session' : 'Beginner session', capacity }]
          drafts.set(id, draft)
          reviewSessions.set(id, [{ id: 'music', name: draft.state.activities[0].name, capacity }])
          const exampleRoster = new Map()
          const names = ['Emma', 'Noah', 'Olivia', 'Liam', 'Ava', 'Ethan', 'Sophia', 'Lucas', 'Amelia', 'Isla']
          for (let n = 0; n < confirmedCount + waitlistCount + 1; n++) {
            const person = { student_id: `sample-${index}-${n}`, first_name: names[n], last_name: 'Student', person_id: `sample-person-${index}-${n}`,
              email: n === 0 ? 'student@example.test' : null, phone: n === 0 ? '+15555550123' : null,
              date_of_birth: n === 0 ? '2012-03-04' : null,
              enrollments: n === 0 ? [{ status: 'active', service_type: 'private' }] : n === 1 ? [{ status: 'ended', service_type: 'private' }] : [] }
            students.push(person)
            const status = n < confirmedCount ? 'confirmed' : n < confirmedCount + waitlistCount ? 'waitlisted' : 'interested'
            exampleRoster.set(person.student_id, { ...person, status, session_id: 'music', attended: false,
              waitlisted_at: status === 'waitlisted' ? `2026-12-10T10:${String(n).padStart(2, '0')}:00Z` : null })
          }
          reviewRosters.set(id, exampleRoster)
        }
        for (const example of reviewEvents) {
          await page.goto(`${base.origin}/dashboard/events?tenant=${tenant}`)
          await page.getByRole('table', { name: 'Events', exact: true }).getByRole('button', { name: example.name, exact: true }).click()
          const sessionName = reviewSessions.get(example.id)[0].name
          await page.getByRole('table', { name: `${sessionName} seats`, exact: true }).waitFor()
          assert.equal(await page.getByLabel(new RegExp(`Fill seat .* in ${sessionName}`)).count(), example.capacity === 8 ? 5 : 0)
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Sample seats stay within the viewport')
          const tabsFit = await page.getByRole('group', { name: 'Event sections', exact: true }).evaluate(group => {
            const buttons = [...group.querySelectorAll('button')]
            return buttons.every((button, index) => !index || button.getBoundingClientRect().left >= buttons[index - 1].getBoundingClientRect().right)
          })
          assert.equal(tabsFit, true, 'Scrollable tabs retain distinct, non-overlapping labels')
          await capture(example.capacity === 8 ? 'example-open-seats' : 'example-waitlist')
          const contactGeometry = async name => page.getByRole('table', { name, exact: true }).getByRole('columnheader').evaluateAll(cells => cells.map(cell => ({ label: cell.textContent, x: cell.getBoundingClientRect().x, width: cell.getBoundingClientRect().width })))
          const seatGeometry = await contactGeometry(`${sessionName} seats`)
          const seatNameX = await page.getByRole('table', { name: `${sessionName} seats`, exact: true }).getByRole('button', { name: 'Emma Student', exact: true }).evaluate(element => element.getBoundingClientRect().x)
          if (example.capacity === 6) {
            const headers = async name => page.getByRole('table', { name, exact: true }).getByRole('columnheader').evaluateAll(cells => cells.map(cell => ({ label: cell.textContent, x: cell.getBoundingClientRect().x, width: cell.getBoundingClientRect().width })))
            assert.deepEqual(await headers(`${sessionName} waitlist`), await headers(`${sessionName} seats`), 'seats and waitlist share identical columns and alignment')
          }
          await page.getByRole('button', { name: 'Prospects', exact: true }).click()
          await page.getByRole('table', { name: 'Prospects', exact: true }).getByText(example.capacity === 8 ? 'Liam Student' : 'Isla Student', { exact: true }).waitFor()
          await page.getByRole('table', { name: 'Prospects', exact: true }).getByText('Interested', { exact: true }).locator('xpath=self::span').waitFor()
          const prospectGeometry = await contactGeometry('Prospects')
          for (const index of [1, 3, 4, 5, 7]) {
            assert.equal(prospectGeometry[index].x, seatGeometry[index].x, 'shared columns must not shift across tabs')
            assert.equal(prospectGeometry[index].width, seatGeometry[index].width)
          }
          await capture(example.capacity === 8 ? 'example-open-prospects' : 'example-full-prospects')
          const prospectName = example.capacity === 8 ? 'Liam Student' : 'Isla Student'
          await page.getByRole('button', { name: `Actions for ${prospectName}`, exact: true }).click()
          await page.getByRole('menuitem', { name: 'Send email', exact: true }).click()
          await page.getByLabel('Send email from', { exact: true }).waitFor()
          await page.goBack()
          await page.getByLabel('Recipients', { exact: true }).waitFor()
          await page.getByRole('button', { name: 'Participants', exact: true }).click()
          await page.getByRole('button', { name: 'Actions for Emma Student', exact: true }).click()
          await page.getByRole('menuitem', { name: 'Send SMS', exact: true }).click()
          await page.getByText('Actual SMS recipients', { exact: true }).waitFor()
          await page.goBack()
          await page.getByLabel('Recipients', { exact: true }).waitFor()
          await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('heading', { name: example.name, exact: true }).waitFor()
          await page.getByRole('button', { name: 'Attendance', exact: true }).click()
          await page.getByRole('region', { name: `${sessionName} attendance on 2027-01-02`, exact: true }).waitFor()
          const attendanceNameX = await page.getByRole('region', { name: `${sessionName} attendance on 2027-01-02`, exact: true }).getByRole('button', { name: 'Emma Student', exact: true }).evaluate(element => element.getBoundingClientRect().x)
          assert.ok(Math.abs(attendanceNameX - seatNameX) < 1, 'attendance names share the participant name axis')
          await capture(example.capacity === 8 ? 'example-open-attendance' : 'example-full-attendance')
          await page.getByRole('button', { name: 'Communications', exact: true }).click()
          await page.getByRole('checkbox', { name: 'Select all participants', exact: true }).check()
          assert.equal(await page.getByLabel('Email delivery', { exact: true }).count(), 0)
          await capture(example.capacity === 8 ? 'example-open-communications' : 'example-full-communications')
        }
        // Return without editing so the review starts at the Events list.
        await page.goto(`${base.origin}/dashboard/events?tenant=${tenant}`)
        console.log(`PASS owner fixture ${width}px: three event types, legacy prospect displayed as Interested and a resumable draft`)
      }
      if (interactive) {
        console.log('LOCAL REVIEW READY: this Chrome window keeps synthetic API adapters active; no production connection. Close the window to end the review.')
        await page.waitForEvent('close', { timeout: 0 })
      }
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })