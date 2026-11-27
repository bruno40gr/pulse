/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic loopback provisioning UI, no hosted access. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const { createHarness } = require('./synthetic-harness.cjs')
const { contactSubscriptionSchedule: project } = createHarness().load('lib/contact-subscription-schedule.ts')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'pulse-provision-browser-'))
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
let server, browser
async function main() {
  const student = { id: id(5), first_name: 'Synthetic', last_name: 'Student', profile_enrollments: [{ id: id(8), instrument: 'Piano', service_type: 'private', plan_name: 'Monthly', lesson_day: 'Tuesday', lesson_time: '10:00', instructor_person_id: id(4), instructor: 'Verified Teacher' }] }
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import{ContactSubscriptionCards}from ${JSON.stringify(join(root, 'components/contacts/ContactSubscriptionCards.tsx'))};createRoot(document.getElementById('root')!).render(<ContactSubscriptionCards student={${JSON.stringify(student)}} tenantId="${id(1)}" simulated={false} onUnavailable={()=>{throw Error('Unexpected unavailable action')}}/>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR': '"true"', 'process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR_PROVISIONING': '"true"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent' })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => { const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://127.0.0.1').pathname]; if (!file) return res.writeHead(404).end(); res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'); res.end(readFileSync(join(dir, file))) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } }); page.setDefaultTimeout(12000)
    let state = null, lastProposal, previews = 0, applies = 0, stale = false
    const errors = []; page.on('pageerror', e => errors.push(e.message))
    const school = { revision: 2, setup: { school: [{ id: 'school', values: { timezone: 'America/Los_Angeles' } }], services: [{ id: 'lesson', values: { name: 'Private piano' } }], teachers: [{ id: id(4), values: {} }] }, instructors: [{ id: id(4), name: 'Verified Teacher' }], series: [], bindings: [{ location_id: 'school', room_id: 'one', calendar_location: 'School', calendar_room: 'One' }] }
    await page.route('**/api/contacts/**/subscription-schedules?**', route => route.fulfill({ json: { can_manage: true, schedules: state ? [project(id(8), state, new Map([[id(4), 'Verified Teacher']]), new Date('2026-11-26T12:00:00Z'))] : [] } }))
    await page.route('**/api/academy/operational-onboarding?**', async route => { await new Promise(resolve => setTimeout(resolve, 180)); await route.fulfill({ json: school }) })
    await page.route('**/api/contacts/**/provision-schedule?**', async route => {
      const input = route.request().postDataJSON(), p = input.proposal
      const series = { id: p.series_id, revision: 0, timezone: 'America/Los_Angeles', starts_on: p.starts_on, through_date: p.through_date, source_subscription_id: 'sub', source_client_id: 'client', source_staff_id: 'staff', proposal_sha256: 'a'.repeat(64), segments: [{ effective_from: p.starts_on, weekday: p.weekday, lesson_time: p.lesson_time, duration_minutes: p.duration_minutes, teacher_person_id: p.teacher_person_id, location: 'School', room: 'One' }], occurrences: [{ original_date: '2026-12-01', wall_start: `2026-12-01T${p.lesson_time}`, duration_minutes: p.duration_minutes, teacher_person_id: p.teacher_person_id, location: 'School', room: 'One', status: 'confirmed', is_exception: false }] }
      series.occurrences = ['01','08','15','22','29'].map(day => ({ ...series.occurrences[0], original_date: `2026-12-${day}`, wall_start: `2026-12-${day}T${p.lesson_time}` }))
      if (input.action === 'preview') { previews++; lastProposal = p; return route.fulfill({ json: { preview: { version: 1, fingerprint: 'b'.repeat(64), series, settings_revision: 3 }, preview_token: 'synthetic-only', expires_in_seconds: 300 } }) }
      applies++; assert.deepEqual(p, lastProposal)
      if (stale) return route.fulfill({ status: 409, json: { error: 'The subscription, settings or schedule changed. Reload and review again.' } })
      series.occurrences.forEach((o, i) => { o.id = id(30 + i) }); state = series; return route.fulfill({ json: { series, settings_revision: 3 } })
    })
    await page.goto(origin)
    const open = async () => { await page.getByRole('button', { name: 'Synthetic Student Piano subscription actions' }).click(); await page.getByRole('menuitem', { name: 'Manage subscription' }).click() }
    await open(); await page.getByLabel('Loading schedule provisioning settings', { exact: true }).waitFor()
    await page.getByLabel('Schedule starts on').waitFor(); assert.equal(applies, 0)
    await page.getByLabel('Schedule starts on').fill('2026-12-01'); await page.getByLabel('Populated through').fill('2026-12-31')
    await page.getByLabel('Lesson weekday').selectOption('2'); await page.getByLabel('Lesson start time').fill('10:00'); await page.getByLabel('Lesson duration (minutes)').fill('30')
    await page.getByLabel('Total occupants including teacher').fill('2'); await page.getByLabel('Reviewed room binding').selectOption('0'); await page.getByLabel('Reviewed lesson service').selectOption('lesson'); await page.getByLabel('Provisioning reason and evidence').fill('Reviewed existing subscription')
    await page.getByRole('button', { name: 'Preview new schedule' }).click(); await page.getByRole('button', { name: 'Create reviewed schedule' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Create reviewed schedule' }).isDisabled(), true)
    await page.getByLabel('Lesson start time').fill('11:00'); assert.equal(await page.getByRole('button', { name: 'Create reviewed schedule' }).count(), 0)
    await page.getByRole('button', { name: 'Preview new schedule' }).click(); await page.getByLabel('I reviewed the dates, assigned instructor, service, room and total occupants for this subscription.').check()
    stale = true; await page.getByRole('button', { name: 'Create reviewed schedule' }).click(); await page.getByRole('button', { name: 'Reload school settings' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Preview new schedule' }).isDisabled(), true)
    stale = false; await page.getByRole('button', { name: 'Reload school settings' }).click(); await page.getByRole('button', { name: 'Preview new schedule' }).click()
    await page.getByLabel('I reviewed the dates, assigned instructor, service, room and total occupants for this subscription.').check(); await page.getByRole('button', { name: 'Create reviewed schedule' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' }); await page.getByText('Reviewed calendar · revision 0').waitFor()
    await page.getByText('2026-12-01 at 11:00 · 30 min · Verified Teacher · School / One', { exact: true }).waitFor()
    assert.equal(previews, 3); assert.equal(applies, 2); assert.deepEqual(errors, []); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.close(); console.log(`PASS ${width}px: existing subscription → provisioning modal → delayed skeleton → explicit proposal → preview invalidation → owner confirmation → stale-save lockout/reload → create → verified card refresh; synthetic transport`)
  }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1 }).finally(async () => { if (browser) await browser.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })