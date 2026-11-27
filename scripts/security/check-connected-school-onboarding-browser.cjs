/* eslint-disable @typescript-eslint/no-require-imports -- Loopback existing onboarding with synthetic transport, never hosted writes. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'odeon-connected-school-'))
const tenant = '00000000-0000-0000-0000-000000000001'
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import Host from ${JSON.stringify(join(root, 'components/calendar/ConnectedSchoolOnboarding.tsx'))};createRoot(document.getElementById('root')).render(<Host/>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'next-fixtures', setup(build) {
    build.onResolve({ filter: /^next\/(link|image|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'next/navigation' ? `export const usePathname=()=>'/odeon-demo/school-setup';export const useRouter=()=>({push(){},replace(){}});export const useSearchParams=()=>new URLSearchParams(location.search);` : args.path === 'next/image' ? `import React from 'react';export default function Image({unoptimized,fill,priority,...props}){return React.createElement('img',props)}` : `import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root }))
  } }] })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => { const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://localhost').pathname]; if (!file) return res.writeHead(404).end(); res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'); res.end(readFileSync(join(dir, file))) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1050 } }), errors = []
    page.setDefaultTimeout(12000); page.on('pageerror', error => errors.push(error.message))
    let writes = 0, denied = false
    let state = { revision: 4, setup: { school: [{ id: 'school', values: { name: 'Real identity fixture', timezone: 'America/Los_Angeles', level1: 'Foundation', level2: 'Advanced', level3: 'Mastery' } }], services: [{ id: 'piano', values: { name: 'Configured Piano', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1","level2"]', scheduling: '["Recurring appointments"]', planIds: '[]' }, curriculum: { level1: ['preserved-material-id'] } }], locations: [], teachers: [], policies: [], plans: [] } }
    await page.route('**/api/academy/operational-onboarding?**', async route => {
      assert.equal(new URL(route.request().url()).searchParams.get('tenant'), tenant)
      if (route.request().method() === 'GET') { await new Promise(resolve => setTimeout(resolve, 250)); return route.fulfill({ json: state }) }
      writes++
      if (denied) return route.fulfill({ status: 409, json: { error: 'School settings changed. Reload before saving again.' } })
      const body = route.request().postDataJSON(); assert.equal(body.revision, state.revision)
      state = { revision: state.revision + 1, setup: body.setup }
      return route.fulfill({ json: { revision: state.revision } })
    })
    await page.addInitScript(() => { localStorage.setItem('pulse_active_tenant', '00000000-0000-0000-0000-000000000001'); localStorage.setItem('odeon:app-sample:v2', 'DO NOT IMPORT OR OVERWRITE') })
    await page.goto(`${origin}/?section=services`)
    await page.getByLabel('Loading saved school onboarding', { exact: true }).waitFor()
    const downloaded = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download catalogue backup', exact: true }).click()
    const backupFile = await downloaded
    const backup = JSON.parse(readFileSync(await backupFile.path(), 'utf8'))
    assert.equal(backup.services[0].values.durations, '30, 60')
    assert.equal(backup.services[0].values.formats, '["private","semi"]')
    assert.deepEqual(backup.services[0].curriculum.level1, ['preserved-material-id'])
    assert.equal(backup.provenance.saved_source, 'school-account')
    assert.equal(backup.saved_catalogue.level_names.level1, 'Foundation')
    assert.equal(backup.saved_catalogue.services[0].values.formats, '["private","semi"]')
    assert.equal(writes, 0, 'Backup download never uploads or saves records')
    await page.getByRole('button', { name: 'Edit Configured Piano', exact: true }).click()
    assert.equal(await page.getByLabel('30 min', { exact: true }).isChecked(), true)
    assert.equal(await page.getByLabel('60 min', { exact: true }).isChecked(), true)
    assert.equal(await page.getByLabel('45 min', { exact: true }).isChecked(), false)
    assert.equal(await page.getByLabel('Semi-private', { exact: true }).isChecked(), true)
    await page.getByLabel('Service name', { exact: true }).fill('Updated Piano')
    assert.equal(await page.getByRole('button', { name: 'Download catalogue backup', exact: true }).isDisabled(), true)
    assert.equal(await page.getByRole('button', { name: 'Save to school account', exact: true }).isDisabled(), true)
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    assert.equal(writes, 0, 'Tab save is a draft, never an autosave')
    await page.getByRole('button', { name: 'Save to school account', exact: true }).click()
    await page.getByText('Saved to this school account (revision 5).', { exact: false }).waitFor()
    assert.equal(state.setup.services[0].values.name, 'Updated Piano')
    assert.deepEqual(state.setup.services[0].curriculum.level1, ['preserved-material-id'])
    assert.equal(state.setup.school[0].values.level1, 'Foundation')
    assert.equal(state.setup.services[0].values.formats, '["private","semi"]')
    assert.equal(await page.evaluate(() => localStorage.getItem('odeon:app-sample:v2')), 'DO NOT IMPORT OR OVERWRITE')
    await page.reload(); await page.getByRole('button', { name: 'Edit Updated Piano', exact: true }).waitFor()
    await page.goto(`${origin}/?section=curriculum`)
    await page.getByLabel('Level 1 name', { exact: true }).fill('Owner foundation')
    await page.getByLabel('Level 4', { exact: true }).check()
    await page.getByLabel('Level 4 name', { exact: true }).fill('Owner mastery')
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    const beforeMaterial = writes
    await page.getByRole('button', { name: 'Add material', exact: true }).click()
    await page.getByLabel('Book name', { exact: true }).fill('Owner lesson book')
    await page.getByLabel('Cost (USD)', { exact: true }).fill('12.50')
    await page.getByRole('button', { name: 'Save material', exact: true }).click()
    assert.equal(writes, beforeMaterial, 'Curriculum tab save stays a draft')
    await page.getByRole('button', { name: 'Save to school account', exact: true }).click()
    await page.getByText('Saved to this school account (revision 6).', { exact: false }).waitFor()
    const settings = JSON.parse(state.setup.school[0].values.catalogueSettings)
    assert.equal(settings.materials[0].name, 'Owner lesson book')
    assert.ok(settings.enabledLevels.includes('level4'))
    await page.reload()
    assert.equal(await page.getByLabel('Level 1 name', { exact: true }).inputValue(), 'Owner foundation')
    assert.equal(await page.getByLabel('Level 4', { exact: true }).isChecked(), true)
    await page.getByText('Owner lesson book,', { exact: false }).waitFor()
    denied = true
    await page.getByRole('button', { name: 'Save to school account', exact: true }).click()
    await page.getByText('School settings changed. Reload before saving again.', { exact: false }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Save to school account', exact: true }).isDisabled(), true)
    assert.deepEqual(errors, [])
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.close(); console.log(`PASS ${width}px: existing Services & programs tab, saved tenant catalogue, custom levels, draft/explicit save/reload, preserved curriculum/sample storage, conflict lockout`)
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => { await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })