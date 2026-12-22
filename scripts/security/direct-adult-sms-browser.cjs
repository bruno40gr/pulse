/* eslint-disable @typescript-eslint/no-require-imports -- Local browser fixture with intercepted APIs. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { createHarness } = require('./synthetic-harness.cjs')
const assert = require('node:assert/strict')
const { conversationContact } = createHarness().load('lib/conversations-directory.ts')
const holder = { id: 'h', first_name: 'Kit', phone: '+12025550102', account_holders: [{ account_id: 'one', is_primary: true }] }
const adult = { id: 'a', first_name: 'Ari', phone: '+12025550101', students: [{ account_id: 'one', is_minor: false, message_routing: 'account_holder', accounts: { ...holder, name: 'Kit' } }] }
const people = [adult, holder].map(conversationContact)
const inbox = [holder, adult].map(({ phone, first_name: name }) => ({ thread_key: phone, contact_id: 'a', profile_type: 'contact', profile_id: 'a', other_phone: phone, display_name: name, student_name: 'Ari', has_unread: true,
  messages: [{ id: phone, body: `${name} history`, direction: 'inbound', status: 'received', created_at: new Date().toISOString() }] }))
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
      const sends = [], reads = [], errors = []
      page.setDefaultTimeout(6000)
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/*', route => {
        const request = route.request(), url = new URL(request.url())
        if (url.hostname !== '127.0.0.1') return route.abort()
        if (!url.pathname.startsWith('/api/')) return route.continue()
        const reply = json => route.fulfill({ json })
        if (url.pathname === '/api/conversations') return reply({ people })
        if (url.pathname === '/api/bands') return reply({ bands: [{ name: 'Solo', members: [{ person_id: 'a' }] }] })
        if (url.pathname === '/api/inbox/reply') { sends.push(request.postDataJSON()); return reply({ success: true }) }
        if (url.pathname === '/api/inbox') {
          if (request.method() === 'PATCH') { reads.push(request.postDataJSON().other_phone); return reply({ success: true }) }
          return reply(inbox)
        }
        if (url.pathname === '/api/conversations/email') return reply({ mailboxes: [], threads: [] })
        return reply([])
      })
      const button = name => page.getByRole('button', { name, exact: true })
      for (const mode of ['person', 'family', 'band', 'history']) {
        const individual = mode === 'person' || mode === 'history'
        const target = individual ? adult : holder
        await page.goto(process.env.CONVERSATIONS_LIVE_REVIEW_URL || 'http://127.0.0.1:3102', { timeout: 30000 })
        if (mode === 'history') await button('Open conversation with Ari').click()
        else {
          await button('Send new text message').click()
          if (mode === 'band') await page.getByLabel('Add band').selectOption({ label: 'Solo' })
          else await page.getByLabel(`${mode === 'family' ? 'Select ' : ''}Add ${target.first_name} to SMS recipients`, { exact: true }).click()
          await button('Send text message (1)').click()
        }
        const region = page.getByRole('region', { name: `Conversation with ${target.first_name}`, exact: true })
        await region.waitFor()
        if (individual) {
          await region.getByText('Ari history', { exact: true }).waitFor()
          assert.doesNotMatch(await region.innerText(), /Kit/)
          if (mode === 'person') assert.deepEqual(reads, [adult.phone])
          await region.getByRole('button', { name: 'Email', exact: true }).click()
          await page.getByRole('group', { name: 'Conversation channel' }).getByRole('button', { name: 'SMS', exact: true }).click()
          await region.getByText('Ari history', { exact: true }).waitFor()
        } else {
          assert.doesNotMatch(await region.innerText(), /Ari history/)
        }
        await page.getByLabel('SMS message', { exact: true }).fill('Synthetic message')
        if (process.env.SMS_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SMS_SCREENSHOT_DIR}/${mode}-${width}.png` })
        await Promise.all([page.waitForResponse(response => response.url().includes('/api/inbox/reply')), button('Send').click()])
        const sent = sends.pop()
        assert.equal(sent.to_phone, target.phone)
        assert.equal(sent.direct_sms, individual ? true : undefined)
        assert.equal(sent.contact_id, mode === 'family' ? 'h' : 'a')
        assert.deepEqual(errors, [])
        console.log(width, mode, 'passed')
      }
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
