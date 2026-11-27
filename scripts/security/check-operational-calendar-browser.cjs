/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic loopback browser rehearsal; no project env or production services. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')

// Use existing externally cached tooling, not new project dependencies.
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..')
const dir = mkdtempSync(join(tmpdir(), 'pulse-operational-calendar-browser-'))
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const clone = value => JSON.parse(JSON.stringify(value))
function fixture() {
  return { id: id(10), revision: 0, timezone: 'America/Los_Angeles', starts_on: '2026-12-01', through_date: '2026-12-31',
    source_subscription_id: 'synthetic-subscription', source_client_id: 'synthetic-client', source_staff_id: 'synthetic-staff', proposal_sha256: 'a'.repeat(64),
    segments: [{ effective_from: '2026-12-01', weekday: 3, lesson_time: '17:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One' }],
    occurrences: [{ id: id(30), original_date: '2026-12-02', wall_start: '2026-12-02T17:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One', status: 'confirmed', is_exception: false },
      { id: id(31), original_date: '2026-12-09', wall_start: '2026-12-10T14:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One', status: 'confirmed', is_exception: true }], latest_change: null }
}
let server, browser
async function main() {
  console.log('Building synthetic operational UI bundle')
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react'; import {createRoot} from 'react-dom/client'; import Calendar from ${JSON.stringify(join(root, 'components/calendar/OperationalCalendar.tsx'))}; createRoot(document.getElementById('root')!).render(<Calendar tenantId="${id(1)}" />);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent' })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => {
    const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://127.0.0.1').pathname]
    if (!file) { res.writeHead(404).end(); return }
    res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(readFileSync(join(dir, file)))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  console.log('Browser launched')
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } })
    page.setDefaultTimeout(10000)
    console.log(`Checking ${width}px`)
    let state = fixture(), previous, lastPreview, previews = 0, applies = 0, stale = false, configurationBlocked = false
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/api/academy/calendar-corrections?**', async route => {
      const request = route.request(), url = new URL(request.url())
      let body, status = 200
      if (request.method() === 'GET') {
        await new Promise(resolve => setTimeout(resolve, url.searchParams.get('view') === 'list' ? 250 : 350))
        body = url.searchParams.get('view') === 'list' ? { series: [{ id: state.id, source_subscription_id: state.source_subscription_id, source_client_id: state.source_client_id, timezone: state.timezone, starts_on: state.starts_on, through_date: state.through_date }] } : { series: state }
      } else {
        const input = request.postDataJSON(), c = input.correction
        if (configurationBlocked && input.action === 'preview') {
          await route.fulfill({ status: 422, json: { error: 'Scheduling is blocked until saved school settings, timezone and resource identities are verified. Calendar cancellation remains available.', configuration_required: true } })
          return
        }
        if (input.action === 'preview') {
          previews++
          const after = c.scope === 'reversal' ? { ...clone(previous), revision: state.revision + 1 } : clone(state)
          after.revision = state.revision + 1
          after.latest_change = null
          if (c.scope === 'occurrence') Object.assign(after.occurrences.find(o => o.id === c.patch.occurrence_id), c.patch, { is_exception: true })
          if (c.scope === 'series_from_date') { after.segments.push(clone(c.patch)); after.occurrences.filter(o => o.original_date >= c.patch.effective_from && !o.is_exception).forEach(o => { o.wall_start = `${o.original_date}T${c.patch.lesson_time}` }) }
          if (c.scope === 'end_schedule') { after.cancel_from = c.patch.cancel_from; after.occurrences.filter(o => o.wall_start >= c.patch.cancel_from && o.status === 'confirmed').forEach(o => { o.status = 'cancelled' }) }
          lastPreview = { correction: clone(c), before: clone(state), after }
          body = { preview: { version: 1, scope: c.scope, before: state, after, fingerprint: 'b'.repeat(64) }, preview_token: 'synthetic-preview-token', expires_in_seconds: 300 }
        } else {
          applies++
          if (stale) { status = 409; body = { error: 'The schedule or preview changed. Reload and review again.' } }
          else {
            assert.deepEqual(c, lastPreview.correction)
            previous = clone(state); state = clone(lastPreview.after)
            state.latest_change = { id: id(40 + state.revision), scope: c.scope, actor_membership_id: id(2), changed_at: '2026-11-24T22:00:00Z', reason: c.reason, after_revision: state.revision }
            body = { revision: state.revision, change_id: state.latest_change.id }
          }
        }
      }
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    })
    await page.goto(`${origin}/?series_id=${id(10)}&view=lifecycle&tenant=${id(1)}`, { waitUntil: 'domcontentloaded' })
    try { await page.getByLabel('Loading operational calendar').waitFor() } catch (e) { throw new Error(`${e.message}; runtime=${errors.join(';')}; body=${(await page.locator('body').innerText()).slice(0,1000)}`) }
    assert.equal(await page.getByRole('button', { name: 'Correct schedule', exact: true }).count(), 0, 'No editor while initial dependencies load')
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    await page.getByText('Lifecycle review only.', { exact: false }).waitFor()
    console.log(`${width}px initial loading passed`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `No page overflow at ${width}`)
    await page.getByRole('button', { name: 'Correct occurrence 2026-12-02 17:00:00 confirmed' }).click()
    await page.getByRole('dialog', { name: 'Correct operational schedule' }).waitFor()
    await page.getByLabel('Correction scope').selectOption('occurrence')
    await page.getByLabel('Occurrence date and time', { exact: true }).fill('2026-12-02T14:00')
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic individual move')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).waitFor()
    await page.getByLabel('Room', { exact: true }).fill('Two')
    assert.equal(await page.getByRole('button', { name: 'Apply reviewed correction' }).count(), 0, 'Changed fields clear approval')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    console.log(`${width}px individual move passed`)
    assert.equal(state.occurrences[0].wall_start, '2026-12-02T14:00:00')
    assert.equal(state.segments[0].lesson_time, '17:00:00', 'Individual move preserves baseline')
    await page.getByRole('button', { name: 'Correct occurrence 2026-12-02 14:00:00 confirmed' }).click()
    await page.getByLabel('Correction scope').selectOption('occurrence')
    await page.getByLabel('Occurrence status', { exact: true }).selectOption('cancelled')
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic individual cancellation')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    assert.equal(state.occurrences[0].status, 'cancelled')
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).click()
    await page.getByLabel('Correction scope').selectOption('reversal')
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic cancellation reversal')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    assert.equal(state.occurrences[0].status, 'confirmed')
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).click()
    await page.getByLabel('Correction scope').selectOption('series_from_date')
    await page.getByLabel('Effective from').fill('2026-12-09')
    await page.getByLabel('Lesson time', { exact: true }).fill('16:00')
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic effective-date schedule change')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    assert.equal(state.segments.at(-1).lesson_time, '16:00:00')
    assert.equal(state.occurrences[1].wall_start, '2026-12-10T14:00:00', 'Series form preserves existing exception in transport')
    await page.getByRole('button', { name: 'Review source lifecycle', exact: true }).click()
    await page.getByText('Lifecycle review only.', { exact: false }).waitFor()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).click()
    assert.equal(await page.getByLabel('Correction scope').inputValue(), 'end_schedule')
    assert.equal(await page.getByLabel('Cancel from (series timezone)', { exact: true }).inputValue(), '', 'No implicit retroactive boundary')
    await page.getByLabel('Cancel from (series timezone)', { exact: true }).fill('2026-12-09T17:00')
    await page.getByLabel('Reason and supporting evidence').fill('Reviewed band removal boundary')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).waitFor()
    assert.equal(lastPreview.after.occurrences[0].status, 'confirmed', 'Earlier actual start preserved')
    assert.equal(lastPreview.after.occurrences[1].status, 'cancelled', 'Moved exception is cancelled by actual start')
    await page.getByLabel('Cancel from (series timezone)', { exact: true }).fill('2026-12-10T14:00')
    assert.equal(await page.getByRole('button', { name: 'Apply reviewed correction' }).count(), 0, 'Boundary changes clear approval')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    assert.equal(state.cancel_from, '2026-12-10T14:00:00')
    await page.getByText('Schedule ended from', { exact: false }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `No lifecycle review overflow at ${width}`)
    console.log(`${width}px lifecycle cancellation and boundary invalidation passed`)
    stale = true
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).click()
    await page.getByLabel('Cancel from (series timezone)', { exact: true }).fill('2026-12-10T14:00')
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic stale correction')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('button', { name: 'Apply reviewed correction' }).click()
    await page.getByRole('button', { name: 'Reload schedule before editing' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Preview correction', exact: true }).isDisabled(), true)
    await page.getByRole('button', { name: 'Reload schedule before editing' }).click()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    configurationBlocked = true
    await page.getByRole('button', { name: 'Correct schedule', exact: true }).click()
    await page.getByLabel('Reason and supporting evidence').fill('Synthetic configuration denial')
    await page.getByRole('button', { name: 'Preview correction', exact: true }).click()
    await page.getByRole('dialog').getByText('Scheduling is blocked until saved school settings, timezone and resource identities are verified. Calendar cancellation remains available.', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Apply reviewed correction' }).count(), 0)
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(errors, [])
    assert.equal(previews, 8); assert.equal(applies, 6)
    await page.close()
  }
  console.log('PASS: actual operational UI at 1440/390px; delayed skeleton, preview invalidation, individual move/cancel, reversal, series effective date, preserved exception, stale-save reload, Escape, no page overflow/runtime errors. Synthetic transport only; database/API separately rehearsed.')
}
main().catch(error => { console.error(error.message); process.exitCode = 1 }).finally(async () => {
  if (browser) await browser.close()
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
  rmSync(dir, { recursive: true, force: true })
})