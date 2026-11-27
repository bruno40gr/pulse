/* eslint-disable @typescript-eslint/no-require-imports -- Loopback existing onboarding with synthetic transport, never hosted writes. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'odeon-connected-school-'))
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import Setup from ${JSON.stringify(join(root, 'beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx'))};import{setupAreas}from ${JSON.stringify(join(root,'beta-source/app/content-studio-prototype/school-setup/setup-content.ts'))};import{readBrowserCatalogueSource}from ${JSON.stringify(join(root,'lib/school-catalogue-backup.ts'))};const source=readBrowserCatalogueSource(localStorage,sessionStorage);createRoot(document.getElementById('root')).render(<Setup embedded configuredData={{...Object.fromEntries(setupAreas.map(a=>[a.id,[]])),...source.setup}} catalogueSource={()=>readBrowserCatalogueSource(localStorage,sessionStorage)}/>);`)

  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'next-fixtures', setup(build) {
    build.onResolve({ filter: /^next\/(link|image|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'next/navigation' ? `export const usePathname=()=>'/odeon-demo/school-setup';export const useRouter=()=>({push(){},replace(){}});export const useSearchParams=()=>new URLSearchParams(location.search);` : args.path === 'next/image' ? `import React from 'react';export default function Image({unoptimized,fill,priority,...props}){return React.createElement('img',props)}` : `import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root }))
  } }] })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => { const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://localhost').pathname]; if (!file) return res.writeHead(404).end(); res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'); res.end(readFileSync(join(dir, file))) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) for (const savedSettings of [false, true]) {
    const page = await browser.newPage({ viewport: { width, height: 1050 } }), errors = []
    page.setDefaultTimeout(12000); page.on('pageerror', error => errors.push(error.message))
    const setup = { school: [{ id:'school',values:{name:'Saved academy',timezone:'America/Los_Angeles',level1:'Custom foundation',level4:'Custom mastery'} }], services:[{id:'piano',values:{name:'Saved Piano',durations:'30, 60',formats:'["private","semi"]',levelIds:'["level1","level4"]',planIds:'["monthly"]'},curriculum:{level4:['saved-book-id']}}],plans:[{id:'monthly',values:{name:'Saved monthly'}}],teachers:[],locations:[],policies:[] }
    const settings = { version: 1, enabledLevels: ['level1', 'level4'], materials: [{ id: 'saved-book-id', name: 'Owner workbook', cost: '12.50', fileName: 'workbook.pdf', fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }], discounts: [{ id: 'sibling', name: 'Sibling discount', amount: '10', unit: '%', match: 'all', conditions: [{ id: 'family-size', field: 'familyStudents', comparison: 'gte', value: '2' }] }], discountPolicy: { combination: 'combine', order: 'fixed-first' } }
    if (savedSettings) setup.school[0].values.catalogueSettings = JSON.stringify(settings)
    const raw = JSON.stringify({setup,snapshot:{people:['private-person'],lessons:['private-lesson']}})
    const writes=[]
    await page.route('**/*',route=>{if(route.request().method()!=='GET')writes.push(route.request().url());return route.continue()})
    await page.addInitScript(({raw})=>{localStorage.setItem('odeon:app-sample:v2',raw);sessionStorage.setItem('sentinel','unchanged')},{raw})
    await page.goto(`${origin}/?section=services`)
    await page.getByRole('button',{name:'Download catalogue backup',exact:true}).waitFor().catch(async error=>{console.error(errors,await page.locator('body').innerText());throw error})
    const downloaded=page.waitForEvent('download')
    await page.getByRole('button',{name:'Download catalogue backup',exact:true}).click()
    const file=await downloaded,backup=JSON.parse(readFileSync(await file.path(),'utf8'))
    assert.deepEqual(backup.saved_catalogue.services,setup.services)
    assert.deepEqual(backup.saved_catalogue.plans,setup.plans)
    assert.equal(backup.saved_catalogue.level_names.level4,'Custom mastery')
    assert.equal(backup.provenance.saved_source,'browser-local')
    assert.deepEqual(backup.saved_catalogue.settings, savedSettings ? settings : null, 'Download preserves saved levels, material attachments and discount choices without inventing missing settings')
    assert.match(backup.provenance.material_library,/sample-defaults/)
    assert.equal(JSON.stringify(backup).includes('private-person'),false)
    assert.equal(JSON.stringify(backup).includes('private-lesson'),false)
    assert.equal(await page.evaluate(()=>localStorage.getItem('odeon:app-sample:v2')),raw)
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('sentinel')),'unchanged')
    const updatedSetup = JSON.parse(JSON.stringify(setup))
    updatedSetup.services[0].values.name = 'Piano saved in another tab'
    updatedSetup.school[0].values.level4 = 'Newly saved mastery'
    const updatedRaw = JSON.stringify({ setup: updatedSetup, snapshot: { people: ['private-person'], lessons: ['private-lesson'] } })
    await page.evaluate(raw => localStorage.setItem('odeon:app-sample:v2', raw), updatedRaw)
    const changedDownload = page.waitForEvent('download')
    await page.getByRole('button',{name:'Download catalogue backup',exact:true}).click()
    const changedFile = await changedDownload
    const changedBackup = JSON.parse(readFileSync(await changedFile.path(), 'utf8'))
    assert.deepEqual(changedBackup.saved_catalogue.services, updatedSetup.services, 'Read the latest saved choices when downloading')
    assert.equal(changedBackup.saved_catalogue.level_names.level4, 'Newly saved mastery')
    assert.equal(changedBackup.services[0].values.name, 'Saved Piano', 'Keep the older open-page view separate from saved choices')
    assert.equal(await page.evaluate(() => localStorage.getItem('odeon:app-sample:v2')), updatedRaw)
    const unexpectedDownloads = []
    const recordDownload = download => unexpectedDownloads.push(download)
    page.on('download', recordDownload)
    const brokenRaw = '{unreadable saved setup'
    await page.evaluate(raw => localStorage.setItem('odeon:app-sample:v2', raw), brokenRaw)
    await page.getByRole('button',{name:'Download catalogue backup',exact:true}).click()
    await page.getByText('Your saved school setup could not be read. No download was created and your saved data was not changed.', { exact: true }).waitFor()
    assert.equal(unexpectedDownloads.length, 0, 'Unreadable saved data must not produce a replacement download')
    assert.equal(await page.evaluate(() => localStorage.getItem('odeon:app-sample:v2')), brokenRaw, 'Leave unreadable saved data untouched')
    page.off('download', recordDownload)
    await page.evaluate(raw => localStorage.setItem('odeon:app-sample:v2', raw), updatedRaw)
    await page.getByRole('button',{name:'Edit Saved Piano',exact:true}).click()
    await page.getByLabel('Service name',{exact:true}).fill('Unsaved name')
    assert.equal(await page.getByRole('button',{name:'Download catalogue backup',exact:true}).isDisabled(),true)
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
    await page.close(); console.log(`PASS ${width}px (${savedSettings ? 'saved materials/levels/discounts' : 'legacy settings'}): saved-source download, custom labels/plans/curriculum, sample provenance, privacy, no storage/network writes, dirty disablement`)
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => { await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })