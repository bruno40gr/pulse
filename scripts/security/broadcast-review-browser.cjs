/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic API fixtures; no live writes. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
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

async function capture(browser, width, { failBroadcasts }) {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 1000 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/inbox/broadcasts') {
      if (failBroadcasts) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Broadcasts could not be loaded.' }) })
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ broadcasts: [legacyBroadcast] }) })
    }
    if (url.pathname === '/api/conversations') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ people }) })
    if (url.pathname === '/api/inbox') return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    if (url.pathname === '/api/inbox/reconcile') return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
    if (url.pathname === '/api/account/identity') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ identity: { fullName: 'Review User' } }) })
    if (url.pathname === '/api/communications/senders') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ senders: [] }) })
    if (url.pathname === '/api/conversations/email') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mailboxes: [] }) })
    if (url.pathname === '/api/conversations/templates') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ templates: [] }) })
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })

  await page.goto(URL_UNDER_REVIEW, { waitUntil: 'networkidle' })
  await page.waitForSelector('text=Message to 3 contacts', { timeout: 15000 }).catch(() => {})
  if (failBroadcasts) {
    // The failure state must be visible without a row to click.
    await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-error.png` })
    return { errors }
  }
  const row = page.getByText('Message to 3 contacts').first()
  if (await row.count()) await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-list.png` })
  if (await row.count()) {
    await row.click()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${OUT}/pulse-broadcast-${width}-detail.png` })
  }
  return { errors }
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const width of [1440, 390]) {
      const { errors } = await capture(browser, width, { failBroadcasts: false })
      if (errors.length) console.error(`page errors at ${width}:`, errors.join(' | '))
    }
    await capture(browser, 1440, { failBroadcasts: true })
    console.log(`captured to ${OUT}/pulse-broadcast-*.png`)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exit(1) })
