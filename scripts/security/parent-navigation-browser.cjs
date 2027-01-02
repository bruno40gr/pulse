/* eslint-disable @typescript-eslint/no-require-imports -- Local Chromium check against a portal build with fictional API responses. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = 'http://127.0.0.1:3217'
const student = { id: 'child', firstName: 'Alex', lastName: 'Example', canEdit: true, notes: [] }
const family = {
  today: '2028-02-01', accountId: 'family', holderName: 'Sam Example', emailSession: true, familyOnly: true,
  holder: { id: 'holder', firstName: 'Sam', lastName: 'Example', email: 'sam@example.invalid' },
  credits: [], billingComplete: true, invoices: [{ id: 'lesson', accountId: 'family', date: '2028-01-01',
    due: '2028-01-20', total: 15000, paid: 5000, recipient: 'Sam Example', description: 'Piano tuition' }],
  subscriptions: [{ id: 'piano', studentId: student.id, program: 'Piano', rate: 15000, cadence: 'Monthly', starts: '2028-01-01', ends: null }], students: [student, { ...student, id: 'sibling', firstName: 'Casey', canEdit: false }],
  lessons: [{ id: 'one', date: '2028-02-03', time: '15:30', duration: 30, studentId: student.id, enrollmentId: 'piano',
    program: 'Piano', teacher: 'Teacher', room: 'Studio', makeup: false, timezone: 'America/Los_Angeles',
    options: { move: true, timely: true, credit: true, cancel: true, notice: 24, version: 'd'.repeat(64) } }],
}

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 950 } })
  page.setDefaultTimeout(20000)
  await page.clock.setFixedTime(new Date("2028-02-01T16:00:00Z"))
  let reads = 0
  let revoked = false
  const requests = []
  let lessonRequest
  const quote = { originalStart: '2028-02-03T15:30', scope: 'recurring', executionMode: 'staff_approval',
    feeCents: 0, creditEffect: 'Credits stay unchanged.', policySummary: 'Staff review required.',
    changeType: 'move', version: 'd'.repeat(64), durationMinutes: 30, timezone: 'America/Los_Angeles' }
  const invoices = [...family.invoices, ...Array.from({ length: 4 }, (_, n) => ({
    ...family.invoices[0], id: 'past-' + n, date: '2027-12-01', paid: 15000,
  }))]
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== base) return route.abort()
    if (url.pathname === '/api/academy/parent-portal/makeups' && req.method() === 'POST' && req.postDataJSON().action === 'list') {
      return route.fulfill({ json: { credits: [] } })
    }
    if (url.pathname === '/api/academy/parent-portal/billing' && req.method() === 'POST') {
      const command = req.postDataJSON()
      if (command.action === 'invoice' || command.action === 'payer') requests.push({
        id: command.id, mine: true, kind: command.action, date: family.today, summary: 'Alex',
        status: command.action === 'payer' ? 'awaiting' : 'pending', payer: 'Taylor Example',
      })
      if (command.action === 'withdraw') requests.find(row => row.id === command.id).status = 'withdrawn'
      return route.fulfill({ json: { requests, payers: ['Sam Example'], holders: [{ id: 'other', name: 'Taylor Example' }],
        transactions: Array.from({ length: 6 }, (_, n) => ({ id: 'payment-' + n, invoice: n ? 'past-0' : 'lesson', method: 'Cash', date: family.today, cents: n ? 3000 : 5000 })) } })
    }
    if (url.pathname === '/api/academy/parent-portal/lesson-changes') {
      if (req.method() === 'GET') return route.fulfill({ json: { ok: true, requests: lessonRequest ? [lessonRequest] : [] } })
      const command = req.postDataJSON()
      if (command.action === 'withdraw') {
        assert.equal(command.requestId, lessonRequest.id)
        lessonRequest.status = 'withdrawn'
        lessonRequest.outcomeSummary = 'Request withdrawn.'
      } else {
        assert.equal(command.scope, 'recurring')
        assert.equal(command.proposedStart, '2028-02-10T15:30')
        if (command.action === 'preview') return route.fulfill({ json: { ok: true, ...quote, proposedStart: command.proposedStart } })
        assert.equal(command.action, 'submit')
        assert.equal(command.version, quote.version)
        assert.ok(command.clientRequestId)
        lessonRequest = { ...quote, proposedStart: command.proposedStart, id: 'request', studentId: student.id,
          program: 'Piano', studentName: 'Alex', referenceCode: 'CHG-ABC123', status: 'pending', outcomeSummary: 'Waiting for staff.' }
      }
      return route.fulfill({ json: { ok: true, request: lessonRequest } })
    }
    if (req.method() !== 'GET') return route.abort()
    if (url.pathname === '/api/academy/parent-portal') {
      assert.deepEqual([...url.searchParams.keys()], ['tenant'])
      reads++
      return route.fulfill(revoked ? { status: 403, json: {} } : { json: { ...family, invoices } })
    }
    return url.pathname.startsWith('/api/') ? route.abort() : route.continue()
  })
  await page.goto(base + '/parent-portal?tenant=11111111-1111-4111-8111-111111111111')
  const button = name => page.getByRole('button', { name, exact: true })
  const portal = page.locator('[data-parent-portal]')
  await portal.waitFor()
  const beforeChanges = reads
  const scheduleResponse = () => page.waitForResponse(res => new URL(res.url()).pathname === '/api/academy/parent-portal')
  await button('Lessons').click()
  await button('Cancel Alex Piano lesson 2028-02-03').click()
  await page.getByText('Cancelling returns a makeup credit.').waitFor()
  await button('Back to lessons').click()
  await button('Reschedule Alex Piano lesson 2028-02-03').waitFor()
  await button('Reschedule Alex Piano lesson 2028-02-03').click()
  await page.getByRole('radio', { name: /Every week going forward/ }).click()
  await page.locator('input[type=date]:visible').fill('2028-02-10')
  await button('Review request').click()
  await page.getByText('Credits stay unchanged.').waitFor()
  assert.equal(lessonRequest, undefined)
  await Promise.all([scheduleResponse(), button('Submit request for approval').click()])
  await page.getByText('CHG-ABC123').waitFor()
  await button('Back to lessons').last().click()
  await Promise.all([scheduleResponse(), button('Withdraw request').click()])
  await page.getByText('Request withdrawn.').waitFor()
  const initial = reads
  assert.equal(initial, beforeChanges + 2)
  assert.equal(await page.getByText('View lesson').count(), 0)
  const selector = page.getByRole('combobox', { name: 'Student' })
  await selector.selectOption('sibling')
  for (const tab of ['Lessons', 'Makeups', 'Notes']) {
    await button(tab).click()
    assert.equal(await button(tab).getAttribute('aria-pressed'), 'true')
    const heading = page.getByRole('heading', { name: tab, level: 1, exact: true })
    assert.ok(Math.abs((await selector.boundingBox()).x - (await heading.boundingBox()).x) < 2)
    assert.equal(await selector.inputValue(), 'sibling')
    if (tab === 'Makeups') await page.getByText('No available or upcoming private makeups.').waitFor()
  }
  assert.equal(await page.getByText(/Notes shared with your family/).count(), 0)
  await button('Home').click()
  assert.equal(await page.getByRole('navigation', { name: 'Parent portal navigation' }).getByRole('button', { name: 'Account', exact: true }).count(), 0)
  const child = page.getByRole('region', { name: 'Alex Example contact details' })
  await page.getByRole('heading', { name: 'Member Portal', level: 1, exact: true }).waitFor()
  await child.getByRole('heading', { name: 'Piano', exact: true }).waitFor()
  await child.getByText('30 min', { exact: true }).waitFor()
  const profileHeading = page.getByRole('heading', { name: 'Account holder', exact: true })
  const upcomingHeading = page.getByRole('heading', { name: 'Upcoming lessons', exact: true })
  if (width <= 760) assert.ok((await profileHeading.boundingBox()).y < (await upcomingHeading.boundingBox()).y)
  else assert.ok((await profileHeading.boundingBox()).x > (await upcomingHeading.boundingBox()).x)
  await button('Edit profile').click()
  const profile = page.getByRole('dialog', { name: 'Edit profile' })
  await profile.getByLabel('Phone', { exact: true }).waitFor()
  assert.equal(await profile.getByLabel('Email', { exact: true }).isDisabled(), true)
  await profile.getByRole('button', { name: 'Cancel', exact: true }).click()
  await child.getByText('Birthday', { exact: true }).waitFor()
  assert.equal(await child.locator('[data-field-grid]').count(), 0)
  assert.equal(await page.getByRole('region', { name: 'Casey Example contact details' }).getByRole('button', { name: 'Edit contact' }).count(), 0)
  await child.getByRole('button', { name: 'Edit contact' }).click()
  const phone = child.getByLabel('Phone', { exact: true })
  await phone.fill('202-555-0101')
  await button('Billing').click()
  await page.getByText('$100.00 overdue', { exact: true }).waitFor()
  assert.equal(await page.getByRole('group', { name: 'Billing sections' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: /^View invoice / }).count(), 3)
  const download = page.waitForEvent('download')
  await button('Download invoice lesson').click()
  assert.equal((await download).suggestedFilename(), 'invoice-lesson.pdf')
  await button('Show more invoices').click()
  assert.equal(await page.getByRole('button', { name: /^View invoice / }).count(), 5)
  await page.getByLabel('Invoice status').selectOption('unpaid')
  assert.equal(await page.getByRole('button', { name: /^View invoice / }).count(), 1)
  await button('Show more transactions').click()
  assert.equal(await page.getByRole('button', { name: /^Open invoice / }).count(), 6)
  await button('Filter transactions').click()
  await button('Open invoice lesson').click()
  await button('Back to invoices').click()
  assert.equal(await button('Clear and close').getAttribute('aria-expanded'), 'true')
  await button('Invoice actions').click()
  await page.getByRole('menuitem', { name: 'Request custom invoice' }).click()
  await page.getByLabel('Service start').fill('2028-01-01')
  await page.getByLabel('Service end').fill('2028-01-31')
  await button('Send request').click()
  await button('Withdraw request').click()
  await page.getByText('Request withdrawn.').waitFor()
  await button('Change payer').click()
  await page.getByLabel('New payer').selectOption('other')
  await button('Request payer change').click()
  await page.getByText('Waiting for the proposed payer to accept.').waitFor()
  assert.equal(await page.locator('input[autocomplete^="cc-"]').count(), 0)
  assert.ok(await portal.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await button('Home').click()
  assert.equal(await phone.inputValue(), '202-555-0101')
  assert.equal(reads, initial)
  assert.ok(await portal.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  async function resume() {
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await portal.waitFor({ state: 'hidden' })
    await page.evaluate(() => {
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  await resume()
  await phone.waitFor()
  assert.equal(reads, initial + 1)
  assert.equal(await phone.inputValue(), '202-555-0101')
  await button('Ask').click()
  const drawer = page.getByRole('dialog', { name: 'Ask' })
  await drawer.waitFor()
  await drawer.getByLabel('Question', { exact: true }).fill('What is my balance?')
  await button('Submit question').click()
  await drawer.getByText('$100.00 due', { exact: true }).waitFor()
  assert.equal(reads, initial + 2)
  assert.equal(await drawer.locator('select, a, [role="link"]').count(), 0)
  assert.equal(await drawer.getByRole('button', { name: /^View / }).count(), 0)
  await drawer.getByText('$50.00 applied').waitFor()
  await drawer.getByText('Piano tuition · $150.00').waitFor()
  const beforeAsk = page.url()
  const ask = async question => {
    await drawer.getByLabel('Question', { exact: true }).fill(question)
    await button('Submit question').click()
  }
  await ask('Let me see that invoice')
  await drawer.getByRole('button', { name: 'View invoice' }).waitFor()
  assert.equal(page.url(), beforeAsk)
  await drawer.getByRole('button', { name: 'View invoice' }).click()
  await button('Back to invoices').click()
  await button('Ask').click()
  await ask("Show me Alex’s account")
  await button("Open Alex’s account").click()
  await drawer.waitFor({ state: 'hidden' })
  await page.locator('[data-dependent-id="child"]:focus').waitFor()
  assert.equal(await phone.inputValue(), '202-555-0101')
  assert.equal(page.url(), beforeAsk)
  await button('Ask').click()
  for (const question of ['Lessons this week', 'When is Alex’s next lesson?']) {
    await drawer.getByLabel('Question', { exact: true }).fill(question)
    await button('Submit question').click()
    await drawer.getByText(/Alex Example.*Piano/).waitFor()
    assert.equal(page.url(), beforeAsk)
  }
  await page.keyboard.press('Escape')
  await drawer.waitFor({ state: 'hidden' })
  assert.equal(await phone.inputValue(), '202-555-0101')
  await button('Ask').click()
  await button('When is my next lesson?').click()
  await drawer.getByText(/Alex Example.*Piano/).waitFor()
  await resume()
  await drawer.waitFor({ state: 'hidden' })
  await phone.waitFor()
  await button('Ask').click()
  await ask('Open invoice #lesson')
  await drawer.getByRole('button', { name: 'View invoice' }).waitFor()
  revoked = true
  await drawer.getByRole('button', { name: 'View invoice' }).click()
  await drawer.waitFor({ state: 'hidden' })
  await page.getByLabel('Email address').waitFor()
  assert.equal(await portal.count(), 0)
  assert.deepEqual(errors, [])
  await page.close()
  console.log(width, 'lesson actions, navigation, drafts and revocation passed')
}

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH })
  try {
    for (const width of [390, 1280]) await check(browser, width)
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
