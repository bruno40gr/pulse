/* eslint-disable @typescript-eslint/no-require-imports -- Isolated shared editor, fictional data, no APIs. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'pulse-enrollment-promotion-'))
let server, browser

async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import Editor from ${JSON.stringify(join(root, 'components/enrollment/StaffEnrollment.tsx'))};
    import BetaEditor from ${JSON.stringify(join(root, 'beta-source/app/content-studio-prototype/enrollment/StaffEnrollment.tsx'))};
    import {CalendarEnrollmentContext} from ${JSON.stringify(join(root, 'beta-source/app/odeon-demo/CalendarEnrollmentContext.tsx'))};
    const params = new URLSearchParams(location.search), scenario = params.get('scenario');
    const person = {id:'synthetic-student',firstName:'Synthetic',lastName:'Learner',email:'student@example.test',phone:'',activeTeacher:false};
    const lesson = {id:'lesson-one',studentId:person.id,service:'Private',instrument:'Piano',teacher:'Synthetic Teacher',start:'2026-12-01',day:'Tuesday',time:'10:00',duration:'30',frequency:'Monthly subscription'};
    const record = {id:'synthetic-draft',step:scenario==='services'?1:scenario==='schedule'?2:3,reviewedSteps:[0,1,2],started:true,updatedAt:'2026-11-26T00:00:00Z',draft:{contact:person,contactIsStudent:true,student:person,additionalStudents:[],manager:null,payer:'student',payment:'later',consent:{termsAccepted:false,serviceSms:false},studentRelationships:{},lessons:[lesson]}};
    window.calls={complete:0,close:0,draft:0};
    function save(kind) { window.calls[kind]++; return new Promise((resolve,reject)=>{window.confirmSave=resolve;window.rejectSave=()=>reject(new Error('Synthetic save rejected; entries retained.'))}) }
    const props = {initialRecord:record,availablePeople:[person],academyTeachers:scenario==='schedule'?[]:[{name:'Synthetic Teacher',instruments:['Piano']}],availability:()=>[{name:'Synthetic Teacher'}],onDraftChange:()=>{window.calls.draft++},onComplete:()=>save('complete'),...(scenario==='completion-only'?{}:{onSaveAndClose:()=>save('close')})};
    const context={services:[{id:'native-service',values:{name:'Synthetic Piano Service',bookingKind:'lesson',durations:'30,45'}}],save:()=>{},teachers:[],availability:()=>[]};
    createRoot(document.getElementById('root')).render(scenario==='services'?<CalendarEnrollmentContext.Provider value={context}><BetaEditor {...props}/></CalendarEnrollmentContext.Provider>:<Editor {...props}/>);
  `)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent' })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>*{box-sizing:border-box}body{margin:0}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => {
    const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://127.0.0.1').pathname]
    if (!file) return res.writeHead(404).end()
    res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(readFileSync(join(dir, file)))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 960 } })
    const errors = [], requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (!req.url().startsWith(origin)) requests.push(req.url()) })
    await page.goto(`${origin}/?scenario=completion-only`)
    const complete = page.getByRole('button', { name: 'Complete booking', exact: true })
    await complete.click()
    await page.waitForFunction(() => window.calls.complete === 1 && !!window.confirmSave)
    assert.equal(await page.locator('form').getAttribute('aria-busy'), 'true')
    assert.equal(await page.getByRole('button', { name: 'Saving…', exact: true }).isDisabled(), true)
    await page.locator('form').evaluate(form => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    assert.equal(await page.evaluate(() => window.calls.complete), 1)
    assert.equal(await page.getByText('Booked', { exact: true }).count(), 0)
    await page.evaluate(() => window.rejectSave())
    await page.getByRole('alert').filter({ hasText: 'Synthetic save rejected' }).waitFor()
    assert.equal(await complete.isEnabled(), true)
    assert.ok((await page.locator('form').innerText()).includes('Synthetic Learner'))
    await complete.click()
    await page.waitForFunction(() => window.calls.complete === 2)
    await page.evaluate(() => window.confirmSave())
    await page.waitForFunction(() => document.querySelector('form').getAttribute('aria-busy') === 'false')
    // A resolved host callback does not fabricate local booking/payment success.
    assert.equal(await page.getByText('Booked', { exact: true }).count(), 0)
    await page.screenshot({ path: `/private/tmp/enrollment-promotion-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)

    await page.goto(`${origin}/?scenario=close`)
    await page.getByRole('button', { name: 'Save & close', exact: true }).click()
    await page.waitForFunction(() => window.calls.close === 1)
    assert.equal(await page.evaluate(() => window.calls.complete), 0)
    await page.evaluate(() => window.rejectSave())
    await page.getByRole('alert').waitFor()
    await page.getByRole('button', { name: 'Complete booking', exact: true }).click()
    await page.waitForFunction(() => window.calls.complete === 1)
    assert.equal(await page.evaluate(() => window.calls.close), 1)
    await page.evaluate(() => window.confirmSave())

    await page.goto(`${origin}/?scenario=services`)
    await page.getByRole('heading', { name: 'Set up lessons', exact: true }).waitFor()
    assert.ok((await page.getByLabel('Service', { exact: true }).innerText()).includes('Synthetic Piano Service'))
    await page.goto(`${origin}/?scenario=schedule`)
    await page.getByRole('heading', { name: 'Choose times', exact: true }).waitFor()
    assert.equal(await page.getByLabel('Teacher', { exact: true }).locator('option').count(), 1, 'Empty teacher directory does not restore sample teachers')
    assert.deepEqual(errors, [])
    assert.deepEqual(requests, [])
    await page.close()
    console.log(`PASS ${width}: shared editor, family-compatible callbacks, delayed/rejected save, duplicate suppression, service adapter, empty teacher directory`)
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
  rmSync(dir, { recursive: true, force: true })
})