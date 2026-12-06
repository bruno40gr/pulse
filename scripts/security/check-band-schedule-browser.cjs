/* eslint-disable @typescript-eslint/no-require-imports -- Loopback-only synthetic staff journey. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'odeon-band-schedule-'))
const tenant = '00000000-0000-0000-0000-000000000001', teacher = '10000000-0000-0000-0000-000000000001'
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import Host from ${JSON.stringify(join(root, 'components/bands/ProductionBandsWorkspace.tsx'))};createRoot(document.getElementById('root')).render(<Host/>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'next-fixtures', setup(build) {
    build.onResolve({ filter: /^next\/(link|image|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'next/navigation' ? `export const usePathname=()=>'/bands';export const useRouter=()=>({push(){},replace(){}});export const useSearchParams=()=>new URLSearchParams(location.search);` : args.path === 'next/image' ? `import React from 'react';export default function Image({unoptimized,fill,priority,...props}){return React.createElement('img',props)}` : `import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root }))
  } }] })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => { const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://localhost').pathname]; if (!file) return res.writeHead(404).end(); res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'); res.end(readFileSync(join(dir, file))) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1050 } }), errors = []
    page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message))
    const rule = { id: 'existing-band', ensemble: 'Fictional Band', starts_on: '2026-12-01', ends_on: null, weekday: 2, lesson_time: '17:00:00', duration_minutes: 60, teacher_person_id: teacher, location_id: 'location', room_id: 'room', service_id: 'band', members: [] }
    const { createHarness } = require('./synthetic-harness.cjs'), h = createHarness(), { projectWeeklyCommitments } = h.load('lib/weekly-commitments.ts')
    let state = { revision: 4, setup: { school: [{ id: 'school', values: { timezone: 'America/Los_Angeles' } }], services: [{ id: 'band', values: { name: 'Band', durations: '60', formats: '["group"]' } }], teachers: [{ id: teacher, values: { name: 'Fictional Teacher' } }], locations: [{ id: 'location', values: { name: 'Fictional School' }, rooms: [{ id: 'room', name: 'One', capacity: '4', serviceIds: ['band'] }] }], calendarPolicy: [{ id: 'policy', values: { policy: JSON.stringify(projectWeeklyCommitments({ version: 1, capacity_unit: 'everyone', commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-31', series: [], blocks: [], weekly_commitments: [rule] })) } }] } }
    let release, writes = 0, deny = false
    const pending = new Promise(resolve => { release = resolve })
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/bands') return route.fulfill({ json: { bands: [{ name: 'Fictional Band', coach: null, status: 'active', members: [{ person_id: 'person', name: 'Fictional Existing Student', instruments: ['Bass'], membership: 'confirmed', source: 'enrollment' }] }] } })
      if (path === '/api/bands/drafts') return route.fulfill({ json: { drafts: [] } })
      if (path === '/api/leads/tentative-bands/groups') return route.fulfill({ json: { groups: [] } })
      if (path === '/api/academy/operational-onboarding') {
        if (route.request().method() === 'GET') { await pending; return route.fulfill({ json: { ...state, instructors: [{ id: teacher, name: 'Fictional Teacher' }], series: [], bindings: [{ location_id: 'location', room_id: 'room', calendar_location: 'Fictional School', calendar_room: 'One' }], band_enrollments: [{ enrollment_id: 'enrollment', person_id: 'person', name: 'Fictional Existing Student', ensemble: 'Fictional Band' }] } }) }
        writes++
        if (deny) return route.fulfill({ status: 409, json: { error: 'School settings changed. Reload before saving again.' } })
        const body = route.request().postDataJSON(); assert.equal(body.revision, state.revision)
        state = { revision: state.revision + 1, setup: body.setup }; return route.fulfill({ json: { revision: state.revision } })
      }
      return route.fulfill({ status: 503, json: { error: 'Unexpected synthetic request' } })
    })
    await page.addInitScript(({ tenant }) => localStorage.setItem('pulse-active-tenant-id', tenant), { tenant })
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    await page.getByRole('button', { name: 'Fictional Band', exact: true }).first().click()
    await page.getByRole('button', { name: 'Members', exact: true }).click()
    await page.getByText('Fictional Existing Student', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Manage enrolled students and class dates', exact: true }).click()
    await page.getByLabel('Loading saved Band schedule and enrollments').waitFor()
    assert.equal(await page.getByLabel('Band class', { exact: true }).count(), 0)
    release()
    await page.getByText('Manage Band class memberships', { exact: true }).click()
    await page.getByLabel('Band class', { exact: true }).selectOption('existing-band')
    await page.getByLabel('Existing Band enrollment', { exact: true }).selectOption('enrollment')
    await page.getByLabel('First class for this student', { exact: true }).fill('2026-12-01')
    await page.getByRole('button', { name: 'Add enrollment to class draft', exact: true }).click()
    const confirm = page.getByLabel('I confirmed this class roster, membership dates and cancellations.', { exact: true })
    await confirm.check(); await page.getByRole('button', { name: 'Add class changes to school draft', exact: true }).click()
    await page.getByRole('button', { name: 'Save Band schedule', exact: true }).click()
    await page.getByText('Band schedule saved (revision 5).', { exact: false }).waitFor()
    assert.equal(JSON.parse(state.setup.calendarPolicy[0].values.policy).weekly_commitments[0].members[0].enrollment_id, 'enrollment')
    await page.getByLabel('Band class', { exact: true }).selectOption('existing-band')
    await page.getByLabel('Schedule change', { exact: true }).selectOption('occurrence')
    await page.getByLabel('Original class date', { exact: true }).fill('2026-12-08')
    await page.getByLabel('Replacement class reference', { exact: true }).fill('moved-band')
    await page.getByLabel('Replacement first class date', { exact: true }).fill('2026-12-09')
    await page.getByLabel('Replacement class time', { exact: true }).fill('18:00')
    await confirm.check(); await page.getByRole('button', { name: 'Add class changes to school draft', exact: true }).click()
    await page.getByRole('button', { name: 'Save Band schedule', exact: true }).click()
    await page.getByText('Band schedule saved (revision 6).', { exact: false }).waitFor()
    const moved = JSON.parse(state.setup.calendarPolicy[0].values.policy)
    assert.deepEqual(moved.weekly_commitments[0].cancelled_dates, ['2026-12-08']); assert.equal(moved.weekly_commitments[1].members[0].enrollment_id, 'enrollment')
    await page.getByRole('button', { name: 'Reload saved Band schedule', exact: true }).click()
    await page.getByText('moved-band ·', { exact: false }).waitFor()
    await page.getByText('Manage Band class memberships', { exact: true }).click()
    await page.getByLabel('Band class', { exact: true }).selectOption('existing-band')
    await page.getByRole('button', { name: 'Restore 2026-12-08', exact: true }).click()
    await page.getByLabel('Schedule change', { exact: true }).selectOption('future')
    await page.getByLabel('Change classes from', { exact: true }).fill('2026-12-15')
    await page.getByLabel('Replacement class reference', { exact: true }).fill('future-band')
    await page.getByLabel('Replacement first class date', { exact: true }).fill('2026-12-16')
    await confirm.check(); await page.getByRole('button', { name: 'Add class changes to school draft', exact: true }).click()
    await page.getByRole('button', { name: 'Save Band schedule', exact: true }).click()
    await page.getByText('Band schedule saved (revision 7).', { exact: false }).waitFor()
    const transferred = JSON.parse(state.setup.calendarPolicy[0].values.policy)
    assert.equal(transferred.weekly_commitments[0].ends_on, '2026-12-14')
    assert.equal(transferred.weekly_commitments[2].members[0].from, '2026-12-16')
    await page.getByRole('button', { name: 'Reload saved Band schedule', exact: true }).click()
    await page.getByText('future-band ·', { exact: false }).waitFor()
    await page.getByText('Manage Band class memberships', { exact: true }).click()
    await page.getByLabel('Band class', { exact: true }).selectOption('future-band')
    await page.getByLabel('Last class for Fictional Existing Student', { exact: true }).fill('2026-12-23')
    // Closing/tab-switching cannot silently lose a drafted schedule.
    page.once('dialog', d => d.dismiss())
    await page.getByRole('button', { name: 'Members', exact: true }).click()
    await page.getByLabel('Last class for Fictional Existing Student', { exact: true }).waitFor()
    await confirm.check(); await page.getByRole('button', { name: 'Add class changes to school draft', exact: true }).click()
    deny = true
    await page.getByRole('button', { name: 'Save Band schedule', exact: true }).click()
    await page.getByText('School settings changed.', { exact: false }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Save Band schedule', exact: true }).isDisabled(), true)
    await page.getByRole('button', { name: 'Download Band schedule changes', exact: true }).waitFor()
    assert.equal(JSON.parse(state.setup.calendarPolicy[0].values.policy).weekly_commitments[2].members[0].through, null, 'Failed leave never replaces the saved state')
    assert.equal(writes, 4); assert.deepEqual(errors, [])
    page.on('dialog', d => d.accept()); await page.close()
    console.log(`PASS ${width}px: Band roster -> exact existing enrollment -> scheduled membership -> move with roster -> future transfer -> save/reload -> navigation guard -> failed leave lockout and recovery; loopback synthetic only`)
  }
  for (const [width, refusal] of [[1440, false], [390, false], [1440, true], [390, true]]) {
    const page = await browser.newPage({ viewport: { width, height: 1050 } }), errors = []
    let requests = 0, mutations = 0, saved = null
    page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message))
    await page.route('**/api/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname
      if (request.method() !== 'GET') mutations++
      if (path === '/api/bands') return route.fulfill({ json: { bands: [{ name: 'Fictional Band', coach: null, status: 'active', members: [] }] } })
      if (path === '/api/bands/drafts') return route.fulfill({ json: { drafts: [] } })
      if (path === '/api/leads/tentative-bands/groups') return route.fulfill({ json: { groups: [] } })
      if (path === '/api/academy/operational-onboarding') {
        requests++
        if (request.method() === 'PUT') {
          const body = request.postDataJSON(); assert.equal(body.revision, 0)
          if (refusal) return route.fulfill({ status: 409, json: { error: 'School settings changed. Reload before saving again.' } })
          saved = body.setup
          return route.fulfill({ json: { revision: 1 } })
        }
        // Exact structural response when production has no academy workspace.
        return route.fulfill({ json: { revision: saved ? 1 : 0, setup: saved, instructors: [{ id: teacher, name: 'Fictional Teacher' }], series: [], bindings: saved ? [{ location_id: 'initial-band-location', room_id: 'initial-band-room', calendar_location: 'Reviewed Location', calendar_room: 'Reviewed Room' }] : [], band_enrollments: [] } })
      }
      return route.fulfill({ status: 503, json: { error: 'Unexpected synthetic request' } })
    })
    await page.addInitScript(({ tenant }) => localStorage.setItem('pulse-active-tenant-id', tenant), { tenant })
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    await page.getByRole('button', { name: 'Fictional Band', exact: true }).first().click()
    await page.getByRole('button', { name: 'Members', exact: true }).click()
    await page.getByRole('button', { name: 'Manage enrolled students and class dates', exact: true }).click()
    await page.getByRole('button', { name: 'Save initial school settings', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Save Band schedule', exact: true }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Add weekly class for this Band', exact: true }).count(), 0)
    assert.equal(await page.getByLabel('School name', { exact: true }).inputValue(), '')
    assert.equal(requests, 1); assert.equal(mutations, 0)
    const confirmation = page.getByLabel('I reviewed this real school’s timezone, service, teacher qualification and hours, room identity and total capacity, and confirmed no unrecorded commitments inside these dates.', { exact: true })
    await confirmation.check(); await page.getByRole('button', { name: 'Save initial school settings', exact: true }).click()
    await page.getByText('Complete every initial school setting explicitly.', { exact: true }).waitFor()
    assert.equal(mutations, 0)
    for (const [label, value] of Object.entries({ 'School name': 'Fictional School', 'School timezone': 'America/Los_Angeles', 'Booking review first date': '2026-12-01', 'Booking review last date': '2026-12-31', 'Initial Band service name': 'Reviewed Band', 'Initial class duration in minutes': '60', 'Initial lesson level name': 'Reviewed Level', 'Initial location name': 'Fictional Location', 'Initial room name': 'Fictional Room', 'Room capacity including teacher': '4', 'Reviewed calendar location label': 'Reviewed Location', 'Reviewed calendar room label': 'Reviewed Room', 'Teacher working hours start': '09:00', 'Teacher working hours end': '18:00' })) await page.getByLabel(label, { exact: true }).fill(value)
    await page.getByLabel('Initial native teacher', { exact: true }).selectOption(teacher)
    await page.getByLabel('Teacher working weekday', { exact: true }).selectOption('2')
    assert.equal(await confirmation.isChecked(), false)
    page.once('dialog', dialog => dialog.dismiss())
    await page.getByRole('button', { name: 'Members', exact: true }).click()
    assert.equal(await page.getByLabel('School name', { exact: true }).inputValue(), 'Fictional School')
    await confirmation.check(); await page.getByRole('button', { name: 'Save initial school settings', exact: true }).click()
    if (refusal) {
      await page.getByText('School settings changed. Reload before saving again.', { exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: 'Save initial school settings', exact: true }).isDisabled(), true)
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Download initial school changes', exact: true }).click()
      const recovery = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
      assert.equal(recovery.save_status, 'unconfirmed'); assert.equal(recovery.last_known_saved_revision, 0)
      assert.equal(recovery.setup.school[0].values.name, 'Fictional School')
      assert.equal(mutations, 1); assert.equal(saved, null); assert.deepEqual(errors, [])
      page.on('dialog', dialog => dialog.accept()); await page.close()
      console.log(`PASS ${width}px: first-save conflict locks retries and preserves private unconfirmed recovery draft; loopback synthetic only`)
      continue
    }
    await page.getByText('Saved school revision 1.', { exact: false }).waitFor()
    assert.equal(mutations, 1); assert.equal(requests, 3)
    assert.equal(JSON.parse(saved.calendarPolicy[0].values.policy).weekly_commitments.length, 0)
    assert.equal(await page.getByRole('button', { name: 'Save initial school settings', exact: true }).count(), 0)
    assert.deepEqual(errors, [])
    await page.close()
    console.log(`PASS ${width}px: first-save skeleton/blank inputs, invalid draft no writes, navigation refusal, explicit real-input synthetic save once, independent reload, no class/enrollment; loopback synthetic only`)
  }
}
main().catch(e => { console.error(e); process.exitCode = 1 }).finally(async () => { await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })