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
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react'; import {createRoot} from 'react-dom/client'; import Bands from ${JSON.stringify(join(root, 'components/bands/ProductionBandsWorkspace.tsx'))}; createRoot(document.getElementById('root')!).render(<Bands />);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}', 'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://synthetic.invalid"', 'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '"synthetic-only"' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'next-link-fixture', setup(build) { build.onResolve({ filter: /^next\/link$/ }, () => ({ path: 'next-link', namespace: 'fixture' })); build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `import React from 'react'; export default function Link({children,...props}) {return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root })) } }] })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => {
    const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[req.url]
    if (!file) { res.writeHead(404).end(); return }
    res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(readFileSync(join(dir, file)))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } })
    page.setDefaultTimeout(10000)
    const errors = [], unexpected = []
    let reviewed = false, removed = false, deletes = 0
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url())
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
      if (url.origin !== origin) { unexpected.push(req.url()); return route.abort() }
      let body = {}, status = 200
      if (url.pathname === '/api/bands') body = { bands: [{ name: 'Synthetic band', status: 'active', coach: null, members: removed ? [] : [{ person_id: id(5), name: 'Synthetic student', instruments: [], membership: 'confirmed', source: 'enrollment' }] }] }
      else if (url.pathname === '/api/account/me') body = { tenantId: id(1), membershipId: id(2), roleKey: 'owner', isOwner: true }
      else if (url.pathname === '/api/bands/drafts') body = { drafts: [] }
      else if (url.pathname === '/api/leads/tentative-bands/groups') body = { groups: [] }
      else if (url.pathname === '/api/bands/members' && req.method() === 'DELETE') {
        deletes++
        if (!reviewed) { status = 409; body = { error: 'Review calendar cancellation first. No membership or enrollment was changed.', calendar_review_required: true, series: [{ id: id(10), timezone: 'America/Los_Angeles' }] } }
        else { removed = true; body = { removed: true, endedEnrollments: 1, calendar_checked: true } }
      } else { unexpected.push(req.url()); return route.abort() }
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    })
    await page.goto(origin)
    await page.getByRole('button', { name: 'Synthetic band', exact: true }).click()
    await page.getByRole('button', { name: 'Members', exact: true }).click()
    await page.getByRole('button', { name: 'Actions for Synthetic student' }).click()
    await page.getByRole('menuitem', { name: 'Remove from band' }).click()
    const dialog = page.getByRole('dialog', { name: 'Remove from band', exact: true })
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    await dialog.getByRole('link', { name: 'Review calendar cancellation (America/Los_Angeles)' }).waitFor()
    assert.equal(removed, false)
    const link = new URL(await dialog.getByRole('link').getAttribute('href'), origin)
    assert.equal(link.searchParams.get('series_id'), id(10)); assert.equal(link.searchParams.get('tenant'), id(1)); assert.equal(link.searchParams.get('view'), 'lifecycle')
    reviewed = true // Calendar approval separately rehearsed by the real Calendar UI/DB scripts.
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    assert.equal(removed, true); assert.equal(deletes, 2)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, [])
    console.log(`PASS: ${width}px blocked removal stays open, shows review link, retries after review and closes only on success`)
    await page.close()
  }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1 }).finally(async () => {
  if (browser) await browser.close()
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
  rmSync(dir, { recursive: true, force: true })
})
