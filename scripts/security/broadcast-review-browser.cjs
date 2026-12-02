/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic API fixtures; no live writes. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const URL_UNDER_REVIEW = process.env.BROADCAST_REVIEW_URL || 'http://127.0.0.1:3000/temporary-broadcast-review'
const OUT = process.env.BROADCAST_REVIEW_OUT || '/tmp'

const people = [
  { id: 'p1', name: 'Guitar Dad', email: 'guitar@example.invalid', phone: '(202) 555-0101', student: 'Ava', stage: '', profileType: 'contact', profileId: 'p1', smsContactId: 'c1' },
  { id: 'p2', name: 'Bass Mom', email: 'bass@example.invalid', phone: '+12025550102', student: 'Sam', stage: '', profileType: 'contact', profileId: 'p2', smsContactId: 'c2' },
]

// Legacy send: no contact id on any recipient. One resolves by phone, one matches
// nobody, so both branches of the fix are on screen at once.
const legacyBroadcast = {
  campaignId: 'legacy-58', body: 'Rehearsal is cancelled tonight — Mr. Bell is out sick. I will confirm Thursday by noon.',
  personalised: false, sentAt: '2026-12-01T16:00:00.000Z', sentCount: 3, failedCount: 1, repliedCount: 1, awaitingCount: 1,
  lastReplyAt: '2026-12-02T09:00:00.000Z',
  recipients: [
    { contactId: null, destination: '+12025550101', failed: false, repliedAt: '2026-12-02T09:00:00.000Z', awaitingReply: true, name: '' },
    { contactId: null, destination: '2025550102', failed: false, repliedAt: null, awaitingReply: false, name: '' },
    { contactId: null, destination: '+12025550999', failed: true, repliedAt: null, awaitingReply: false, name: '' },
  ],
}

async function capture(browser, width, { failBroadcasts = false, denyBroadcasts = false, deepLink = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 1000 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/inbox/broadcasts') {
      if (denyBroadcasts) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Owner or Admin access required.' }) })
      if (failBroadcasts) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Broadcasts could not be loaded.' }) })
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ broadcasts: [legacyBroadcast] }) })
    }
    if (url.pathname === '/api/conversations') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ people }) })
    if (url.pathname === '/api/inbox') return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    if (url.pathname === '/api/inbox/reconcile') return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
    if (url.pathname === '/api/account/identity') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fullName: 'Review User', firstName: 'Review', avatarUrl: null, isDemo: false }) })
    if (url.pathname === '/api/communications/senders') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ senders: [] }) })
    if (url.pathname === '/api/conversations/email') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mailboxes: [] }) })
    if (url.pathname === '/api/conversations/templates') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ templates: [] }) })
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })

  const reviewUrl = `${URL_UNDER_REVIEW}${deepLink ? '?broadcast=legacy-58' : ''}`
  await page.goto(reviewUrl, { waitUntil: 'networkidle' })
  if (denyBroadcasts || failBroadcasts) {
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-${denyBroadcasts ? 'denied' : 'error'}.png` })
    if (denyBroadcasts) {
      assert.equal(await page.getByText(/Broadcasts could not be loaded/).count(), 0, 'a 403 must not show a broadcast error')
      assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 0, 'a 403 must not offer a broadcast retry')
    } else {
      assert.equal(await page.getByText(/Broadcasts could not be loaded/).count(), 1, 'a real failure must be visible')
      assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 1, 'a real failure must offer a retry')
    }
    return { errors }
  }

  await page.waitForSelector('text=Message to 3 contacts', { timeout: 15000 })
  if (!deepLink) {
    await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-list.png` })
    await page.getByText('Message to 3 contacts').first().click()
  }
  await page.waitForTimeout(600)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-${deepLink ? 'deep-link' : 'detail'}.png` })

  // Opening a recipient is another workspace step; Back must return to the message.
  await page.getByText('Guitar Dad').first().click()
  await page.waitForTimeout(600)
  assert.equal(await page.locator('[aria-label="Conversation with Guitar Dad"]').count(), 1, 'recipient thread should open')
  await page.getByRole('button', { name: 'Back to message' }).click()
  await page.waitForTimeout(600)
  assert.equal(await page.getByText('Message to 3 contacts').count() > 0, true, 'Back should return to the broadcast')
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-detail-return.png` })

  // Browser Back must restore the same workspace step, not skip to the list.
  await page.getByText('Guitar Dad').first().click()
  await page.waitForTimeout(400)
  await page.goBack()
  await page.waitForTimeout(600)
  assert.equal(await page.getByText('Message to 3 contacts').count() > 0, true, 'browser Back should return to the broadcast')

  // The detail's own Back returns to Communications.
  await page.getByRole('button', { name: 'Back to Communications' }).click()
  await page.waitForTimeout(600)
  assert.equal(await page.getByRole('heading', { name: 'Communications' }).count(), 1, 'the detail Back should return to Communications')

  if (width === 390) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    assert.equal(overflow, false, 'the broadcast surface must not overflow the mobile viewport')
  }
  return { errors }
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const width of [1440, 390]) {
      const { errors } = await capture(browser, width)
      if (errors.length) console.error(`page errors at ${width}:`, errors.join(' | '))
    }
    await capture(browser, 1440, { failBroadcasts: true })
    await capture(browser, 1440, { denyBroadcasts: true })
    await capture(browser, 1440, { deepLink: true })
    console.log(`captured to ${OUT}/pulse-broadcast-*.png`)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exit(1) })
