/* eslint-disable @typescript-eslint/no-require-imports -- Local compiled candidate only; synthetic identity and transport. */
const assert = require('node:assert/strict')
const { createHash, createHmac } = require('node:crypto')
const { readFileSync, writeFileSync, readdirSync } = require('node:fs')
const { createServer } = require('node:net')
const { resolve, join } = require('node:path')
const { spawn } = require('node:child_process')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')

const tenant = '00000000-0000-0000-0000-000000000001'
const secret = 'synthetic-local-build-only-not-a-production-key'
let server, browser

async function main() {
  assert.ok(process.env.PULSE_SCHOOL_CANDIDATE_ROOT, 'Select an isolated candidate directory')
  const root = resolve(process.env.PULSE_SCHOOL_CANDIDATE_ROOT)
  const manifest = JSON.parse(readFileSync(join(root, 'school-settings-candidate-manifest.json'), 'utf8'))
  assert.equal(manifest.kind, 'local-full-school-settings-candidate')
  assert.equal(readdirSync(root).some(name => /^\.env(?:\.|$)/.test(name)), false, 'Candidate must have no environment files, including local production credentials')
  for (const item of manifest.applicationSelections) {
    assert.equal(createHash('sha256').update(readFileSync(join(root, item.path))).digest('hex'), item.sha256, `Candidate changed: ${item.path}`)
  }
  const probe = createServer()
  await new Promise(done => probe.listen(0, '127.0.0.1', done))
  const port = probe.address().port
  await new Promise(done => probe.close(done))
  const origin = `http://127.0.0.1:${port}`
  // Do not inherit credentials or load .env files from the working checkout.
  server = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: root,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: '/private/tmp',
      NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-only',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-only', CRM_SUPABASE_URL: 'http://127.0.0.1:9',
      CRM_SUPABASE_SERVICE_ROLE_KEY: 'synthetic-only', PULSE_SESSION_SECRET: secret,
      ENABLE_CONNECTED_SCHOOL_ONBOARDING: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  server.stdout.on('data', data => { output += data })
  server.stderr.on('data', data => { output += data })
  try {
    let ready = false
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw new Error(`Local server stopped: ${output}`)
      try { ready = (await fetch(`${origin}/login`)).status === 200 } catch { /* starting */ }
      if (ready) break
      await new Promise(done => setTimeout(done, 100))
    }
    assert.ok(ready, `Local server did not start: ${output}`)
    const route = '/odeon-demo/school-setup?section=services'
    const anonymous = await fetch(origin + route, { redirect: 'manual' })
    assert.equal(anonymous.status, 307)
    const login = new URL(anonymous.headers.get('location'))
    assert.equal(login.pathname, '/login')
    assert.equal(login.searchParams.get('next'), route)
    const api = `${origin}/api/academy/operational-onboarding?tenant=${tenant}`
    assert.equal((await fetch(api)).status, 401)
    assert.equal((await fetch(api, { method: 'PUT', body: JSON.stringify({ revision: 0, setup: {} }) })).status, 401)
    // A signed synthetic demo session can load the page, but never authorizes
    // real-account settings. Browser routes below mock only the settings transport.
    const payload = Buffer.from(JSON.stringify({ actor: { instructorId: 'synthetic', personId: 'synthetic', displayName: 'Local fixture', fullName: 'Local fixture', access: { kind: 'demo', tenantId: tenant } }, expiresAt: Date.now() + 600_000 })).toString('base64url')
    const session = `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`
    const headers = { Cookie: `pulse_access=${session}` }
    assert.equal((await fetch(api, { headers })).status, 403)
    assert.equal((await fetch(api, { method: 'PUT', headers, body: JSON.stringify({ revision: 0, setup: {} }) })).status, 403)
    console.log('PASS compiled middleware/API: anonymous page redirects, anonymous reads/writes denied, synthetic demo reads/writes denied')
    browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 1050 } })
      await context.addCookies([{ name: 'pulse_access', value: session, url: origin, httpOnly: true, sameSite: 'Lax' }])
      const page = await context.newPage(), errors = [], failedAssets = [], externalRequests = []
      page.setDefaultTimeout(15_000)
      page.on('pageerror', error => errors.push(error.message))
      page.on('response', response => { if (response.url().includes('/_next/static/') && response.status() >= 400) failedAssets.push(response.url()) })
      await page.route('**/*', async intercepted => {
        const request = intercepted.request()
        if (new URL(request.url()).origin !== origin) { externalRequests.push(request.url()); return intercepted.abort() }
        return intercepted.continue()
      })
      let writes = 0
      let state = { revision: 4, setup: {
        school: [{ id: 'school', values: { name: 'Compiled fixture school', timezone: 'America/Los_Angeles', level1: 'Foundation' } }],
        services: [{ id: 'piano', values: { name: 'Compiled Piano', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1"]', scheduling: '["Recurring appointments"]', planIds: '[]' }, curriculum: {} }],
        locations: [], teachers: [], plans: [], policies: [],
      } }
      await page.route('**/api/academy/operational-onboarding?**', async intercepted => {
        const request = intercepted.request()
        assert.equal(new URL(request.url()).searchParams.get('tenant'), tenant)
        if (request.method() === 'GET') {
          await new Promise(done => setTimeout(done, 400))
          return intercepted.fulfill({ json: { ...state, instructors: [], bindings: [], series: [] } })
        }
        assert.equal(request.method(), 'PUT')
        const body = request.postDataJSON()
        assert.equal(body.revision, state.revision)
        writes++
        state = { revision: state.revision + 1, setup: body.setup }
        return intercepted.fulfill({ json: { revision: state.revision } })
      })
      await page.addInitScript(() => { localStorage.setItem('pulse_active_tenant', '00000000-0000-0000-0000-000000000001'); localStorage.setItem('odeon:app-sample:v2', 'ORIGINAL SOURCE — DO NOT MODIFY') })
      assert.equal((await page.goto(origin + route)).status(), 200)
      await page.getByLabel('Loading saved school onboarding', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Edit Compiled Piano', exact: true }).click()
      await page.getByLabel('Service name', { exact: true }).fill('Reopened compiled Piano')
      assert.equal(await page.getByRole('button', { name: 'Save to school account', exact: true }).isDisabled(), true)
      await page.getByRole('button', { name: 'Save changes', exact: true }).click()
      assert.equal(writes, 0)
      await page.getByRole('button', { name: 'Save to school account', exact: true }).click()
      await page.getByText('Saved to this school account (revision 5).', { exact: false }).waitFor()
      assert.equal(writes, 1)
      await page.reload()
      await page.getByRole('button', { name: 'Edit Reopened compiled Piano', exact: true }).waitFor()
      await page.evaluate(() => document.fonts.ready)
      assert.equal(await page.title(), 'Odeon · School settings')
      assert.ok(await page.locator('link[rel="stylesheet"]').count() > 0)
      assert.equal(await page.evaluate(() => document.fonts.check('400 16px "DM Sans"')), true)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      assert.equal(await page.evaluate(() => localStorage.getItem('odeon:app-sample:v2')), 'ORIGINAL SOURCE — DO NOT MODIFY')
      assert.equal(state.setup.services[0].values.formats, '["private","semi"]')
      assert.deepEqual(errors, [])
      assert.deepEqual(failedAssets, [])
      assert.deepEqual(externalRequests, [])
      await page.screenshot({ path: `/private/tmp/odeon-full-settings-production-${width}.png`, fullPage: true })
      await context.close()
      console.log(`PASS ${width}px compiled Next route: delayed skeleton, fonts/CSS/assets, explicit mocked save/reopen, original storage, no overflow/runtime errors/external browser requests`)
    }
    const receipt = { buildId: readFileSync(join(root, '.next/BUILD_ID'), 'utf8').trim(), scope: 'compiled local route with synthetic demo identity and browser-mocked settings transport; not owner/account acceptance', productionCalls: 0 }
    writeFileSync('/private/tmp/odeon-full-settings-production-receipt.json', JSON.stringify(receipt, null, 2) + '\n')
  } finally {
    await browser?.close()
    server.kill('SIGTERM')
  }
}

main().catch(error => { console.error(error); server?.kill('SIGTERM'); process.exitCode = 1 })