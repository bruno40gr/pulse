/* eslint-disable @typescript-eslint/no-require-imports -- Real lead handlers with synthetic storage; no external requests. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const base = new URL(process.env.EVENTS_REVIEW_URL || 'http://127.0.0.1:3289')
assert.equal(base.hostname, '127.0.0.1')
const person = '00000000-0000-0000-0000-000000000013'
const leadId = '00000000-0000-0000-0000-000000000080'
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [1440, 390]) {
      const h = createHarness(), now = new Date().toISOString()
      h.setScenario({ enforceRangeFilters: true, actor: { access: { kind: 'demo', tenantId: HEAD } }, fixtures: {
        people: [{ id: person, tenant_id: HEAD, first_name: 'Ada', last_name: 'Student', email: 'ada@example.invalid', phone: null }],
        students: [{ id: 'student', tenant_id: HEAD, person_id: person }],
        enrollments: [{ id: 'lessons', tenant_id: HEAD, student_id: 'student', status: 'active' }],
        lead_intakes: [{ id: leadId, tenant_id: HEAD, person_id: person, contact_id: null, intake_type: 'service_inquiry',
          source_system: 'pulse-manual', source_form: 'contact-event-opportunity', service_label: 'Winter Camp',
          status: 'new', priority: 'normal', temperature: 'warm', created_at: now, updated_at: now, crm_contacts: null,
          payload: { student_name: 'Ada Student', service_type: 'event', event_id: 'event-camp', event_name: 'Winter Camp', opportunity_origin: 'staff_initiated' } }],
      } })
      const list = h.load('app/api/leads/route.ts'), detail = h.load('app/api/leads/[id]/route.ts')
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      const errors = [], unexpectedWrites = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url())
        if (url.origin !== base.origin) return route.abort()
        if (!url.pathname.startsWith('/api/')) return route.continue()
        if (req.method() !== 'GET' && url.pathname !== '/api/inbox/reconcile') unexpectedWrites.push(`${req.method()} ${url.pathname}`)
        let response
        if (url.pathname === '/api/leads') response = await list.GET(new Request(req.url()))
        else if (url.pathname === `/api/leads/${leadId}`) response = await detail.GET(new Request(req.url()), { params: Promise.resolve({ id: leadId }) })
        if (response) return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
        if (url.pathname === '/api/account/me') return route.fulfill({ json: { tenantId: HEAD, membershipId: 'review', isOwner: true } })
        if (url.pathname === '/api/account/identity') return route.fulfill({ json: { fullName: 'School Owner', firstName: 'School', isDemo: false } })
        if (url.pathname.startsWith('/api/notifications')) return route.fulfill({ json: { notifications: [], unreadCount: 0 } })
        return route.fulfill({ json: { configured: false, connected: false } })
      })
      await page.goto(`${base.origin}/dashboard/leads?tenant=${HEAD}`)
      await page.getByRole('button', { name: /^Service inquiries/ }).click()
      const table = page.getByRole('table', { name: 'Leads', exact: true })
      await table.getByText('Ada Student', { exact: true }).waitFor()
      await table.getByText('Winter Camp', { exact: true }).waitFor()
      await table.getByText('Enrolled', { exact: true }).waitFor()
      await table.getByText('Ada Student', { exact: true }).click()
      await page.getByRole('heading', { name: 'Ada Student', exact: true }).waitFor()
      await page.getByRole('heading', { name: 'Service details', exact: true }).waitFor()
      const detailResponse = await detail.GET(new Request(`${base.origin}/api/leads/${leadId}?intake_type=service_inquiry`), { params: Promise.resolve({ id: leadId }) })
      assert.equal((await detailResponse.json()).contact.id, person)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      if (process.env.EVENTS_SCREENSHOTS) await page.screenshot({ path: `${process.env.EVENTS_SCREENSHOTS}/prospect-${width}.png`, fullPage: true })
      assert.deepEqual(errors, [])
      assert.deepEqual(unexpectedWrites, [])
      assert.equal(h.getWrites().length, 0)
      console.log(`PASS ${width}px: enrolled student's event opportunity in Service inquiries and shared detail, canonical person identity retained; real handlers, synthetic storage, no writes`)
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })