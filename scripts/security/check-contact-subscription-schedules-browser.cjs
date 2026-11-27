/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic loopback UI acceptance, no hosted services. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const { createHarness } = require('./synthetic-harness.cjs')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'pulse-subscription-browser-'))
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const { contactSubscriptionSchedule: project } = createHarness().load('lib/contact-subscription-schedule.ts')
function fixture() {
  const resource = { duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One' }
  return { id: id(10), revision: 0, timezone: 'America/Los_Angeles', starts_on: '2026-12-01', through_date: '2026-12-31', source_subscription_id: 'source-sub', source_client_id: 'source-client', source_staff_id: 'source-staff', proposal_sha256: 'a'.repeat(64), segments: [{ ...resource, effective_from: '2026-12-01', weekday: 3, lesson_time: '17:00:00' }], occurrences: [
    { ...resource, id: id(30), original_date: '2026-12-02', wall_start: '2026-12-02T17:00:00', status: 'confirmed', is_exception: false },
    { ...resource, id: id(31), original_date: '2026-12-09', wall_start: '2026-12-09T17:00:00', status: 'confirmed', is_exception: false },
  ] }
}
let server, browser
async function main() {
  const student = { id: id(5), first_name: 'Synthetic', last_name: 'Student', profile_enrollments: [{ id: id(7), instrument: 'Piano', plan_name: 'Monthly', lesson_day: 'Wednesday', lesson_time: '17:00', duration: 30, instructor: 'Legacy Teacher' }] }
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import{ContactSubscriptionCards}from ${JSON.stringify(join(root, 'components/contacts/ContactSubscriptionCards.tsx'))};createRoot(document.getElementById('root')!).render(<ContactSubscriptionCards student={${JSON.stringify(student)}} tenantId="${id(1)}" simulated={false} onUnavailable={()=>{throw Error('Unexpected unavailable action')}}/>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR': '"true"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent' })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => { const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://127.0.0.1').pathname]; if (!file) return res.writeHead(404).end(); res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'); res.end(readFileSync(join(dir, file))) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } }); page.setDefaultTimeout(12000)
    let state = fixture(), preview, reads = 0, applies = 0, unavailable = false, denied = false
    const errors = []; page.on('pageerror', e => errors.push(e.message))
    await page.route('**/api/contacts/**/subscription-schedules?**', async route => {
      reads++; await new Promise(resolve => setTimeout(resolve, 180))
      await route.fulfill({ status: unavailable ? 503 : denied ? 403 : 200, json: unavailable || denied ? { error: 'Unavailable' } : { can_manage: true, schedules: [project(id(7), state, new Map([[id(4), 'Verified Teacher']]), new Date('2026-11-26T12:00:00Z'))] } })
    })
    await page.route('**/api/academy/calendar-corrections?**', async route => {
      const req = route.request(), url = new URL(req.url())
      if (req.method() === 'GET') return route.fulfill({ json: url.searchParams.get('view') === 'list' ? { series: [state] } : { series: state } })
      const input = req.postDataJSON(), c = input.correction
      if (input.action === 'preview') { preview = structuredClone(state); preview.revision++; Object.assign(preview.occurrences.find(o => o.id === c.patch.occurrence_id), c.patch, { is_exception: true }); return route.fulfill({ json: { preview: { before: state, after: preview }, preview_token: 'synthetic', expires_in_seconds: 300 } }) }
      applies++; state = preview; return route.fulfill({ json: { revision: state.revision, change_id: id(40) } })
    })
    await page.goto(`${origin}/?series_id=${id(99)}&tenant=${id(99)}&view=lifecycle`)
    await page.getByLabel('Loading Synthetic subscription schedules', { exact: true }).waitFor()
    await page.getByText('Reviewed calendar · revision 0').waitFor(); assert.equal(await page.getByText('Legacy Teacher', { exact: true }).count(), 0)
    await page.getByRole('button', { name: 'Synthetic Student Piano subscription actions' }).click(); await page.getByRole('menuitem', { name: 'Manage subscription' }).click()
    await page.getByRole('dialog', { name: 'Manage subscription schedule', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Correct occurrence 2026-12-02 17:00:00 confirmed' }).click()
    await page.getByLabel('Occurrence date and time', { exact: true }).fill('2026-12-02T14:00')
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic customer panel change')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByText('Reviewed calendar · revision 1').waitFor()
    await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' })
    await page.getByText('2026-12-02 at 14:00 · 30 min · Verified Teacher · School / One · changed occurrence', { exact: true }).waitFor()
    assert.equal(applies, 1); assert.ok(reads >= 2)
    state.revision = 2
    await page.evaluate(tenantId => { const channel = new BroadcastChannel('pulse:subscription-schedule-changed'); channel.postMessage({ tenantId }); channel.close() }, id(1))
    await page.getByText('Reviewed calendar · revision 2').waitFor()
    unavailable = true; await page.evaluate(tenantId => window.dispatchEvent(new CustomEvent('pulse:subscription-schedule-changed', { detail: { tenantId } })), id(1))
    await page.getByText('Operational subscription schedules are unavailable.', { exact: false }).waitFor()
    assert.equal(await page.getByText('Reviewed calendar · revision 2').count(), 0)
    unavailable = false; await page.getByRole('button', { name: 'Reload subscription schedules' }).click(); await page.getByText('Reviewed calendar · revision 2').waitFor()
    denied = true; await page.evaluate(tenantId => window.dispatchEvent(new CustomEvent('pulse:subscription-schedule-changed', { detail: { tenantId } })), id(1));
    try { await page.getByText('Legacy Teacher', { exact: false }).waitFor() } catch (e) { throw new Error(`${e.message}; body=${await page.locator('body').innerText()}; errors=${errors.join(';')}`) }
    assert.equal(await page.getByText('Reviewed calendar · revision 2').count(), 0)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(errors, []); await page.close(); console.log(`PASS ${width}px: delayed skeleton, native card, embedded reviewed correction/save/refresh, exceptions, broadcast invalidation, failure recovery, denied owner surface, no overflow/runtime errors`)
  }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1 }).finally(async () => { if (browser) await browser.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })