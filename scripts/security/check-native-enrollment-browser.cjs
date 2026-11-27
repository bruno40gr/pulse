/* eslint-disable @typescript-eslint/no-require-imports -- Isolated native host with an in-memory API double; no network or database. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'pulse-native-enrollment-'))
let server, browser

async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import Host from ${JSON.stringify(join(root, 'components/enrollment/NativeEnrollmentHost.tsx'))};
    const tenant = '00000000-0000-0000-0000-000000000001'
    const learner = {id:'00000000-0000-0000-0000-000000000007',firstName:'Fictional',lastName:'Learner',email:'learner@example.test',phone:'',birthday:'',activeTeacher:false}
    const teacher = '00000000-0000-0000-0000-000000000004'
    const school = {levels:[{id:'level1',name:'Foundation'}],revision:3,timezone:'America/Los_Angeles',starts_on:'2026-12-01',through_date:'2026-12-31',
      people:[learner],services:[{id:'lesson',values:{name:'Custom instrument',durations:'30, 50',formats:'["private","semi"]',levelIds:'["level1"]'}}],
      teachers:[{id:teacher,name:'Fictional Teacher',instruments:['Custom instrument'],values:{availability:JSON.stringify(Array.from({length:7},(_,day)=>({day,from:360,to:1320}))),availabilityWeeks:'[]',availabilityOverrides:'[]',timeOff:'[]'}}],
      rooms:[{location_id:'location',room_id:'room',name:'Fictional School / One',capacity:2,service_ids:['lesson']}],occurrences:[],blocks:[]}
    const lesson = {id:'lesson-one',studentId:learner.id,service:'Private',serviceId:'lesson',levelId:'level1',instrument:'Custom instrument',teacher:'Fictional Teacher',roomId:'room',day:'Tuesday',time:'10:00',start:'2026-12-01',duration:'30',frequency:'Monthly subscription'}
    const record = {id:'00000000-0000-0000-0000-000000000050',step:3,reviewedSteps:[0,1,2],started:true,updatedAt:'2026-11-26T00:00:00.000Z',draft:{contact:learner,contactIsStudent:true,student:learner,additionalStudents:[],manager:null,payer:'student',payment:'later',consent:{termsAccepted:false,serviceSms:false},studentRelationships:{},lessons:[lesson]}}
    const scenario = new URLSearchParams(location.search).get('scenario')
    window.events=[]; window.posts=[]; window.saved=false; window.receipt=null; let draftRevision=0, issued=null
    const dates=(from,to)=>{const out=[];const step=86400000;const day=new Date(from+'T00:00:00Z').getUTCDay();for(let t=Date.parse(from+'T00:00:00Z');t<=Date.parse(to+'T00:00:00Z');t+=step)if(new Date(t).getUTCDay()===day)out.push(new Date(t).toISOString().slice(0,10));return out}
    const approve=(p,preview)=>({operation_id:p.operation_id,account_id:'00000000-0000-0000-0000-000000000060',contact_person_id:'00000000-0000-0000-0000-000000000007',settings_revision:p.settings_revision+1,registration_status:'required',payment_status:'not_collected',...(preview?{version:1,fingerprint:'a'.repeat(64)}:{}),
      enrollments:p.lessons.map((l,i)=>{const days=dates(l.starts_on,l.through_date),resource={duration_minutes:l.duration_minutes,teacher_person_id:l.teacher_person_id,location:'Fictional School',room:'One'};return {enrollment_id:l.enrollment_id,person_id:'00000000-0000-0000-0000-000000000008',student_id:'00000000-0000-0000-0000-000000000009',series:{id:l.series_id,revision:0,timezone:'America/Los_Angeles',starts_on:l.starts_on,through_date:l.through_date,source_subscription_id:'native:enrollment:'+l.enrollment_id,source_client_id:'native:person:00000000-0000-0000-0000-000000000008',source_staff_id:'native:person:'+l.teacher_person_id,proposal_sha256:'b'.repeat(64),segments:[{...resource,effective_from:l.starts_on,weekday:(new Date(l.starts_on+'T00:00:00Z').getUTCDay()+6)%7,lesson_time:l.lesson_time}],occurrences:days.map((d,n)=>({...(preview?{}:{id:'0000000'+n+'-0000-0000-0000-0000000000'+(n+10)}),...resource,original_date:d,wall_start:d+'T'+l.lesson_time,status:'confirmed',is_exception:false}))}}})})
    const json=(body,status=200)=>Promise.resolve(new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}}))
    window.fetch=(input,init={})=>{const url=String(input);const body=init.body?JSON.parse(init.body):null
      if(!init.method||init.method==='GET'){
        if(url.includes('draft_id='))return json({revision:draftRevision,record:record})
        if(url.includes('operation_id='))return json(window.saved?{saved:true,proposal:window.receipt.proposal,result:window.receipt.result}:{saved:false})
        return json(school)
      }
      window.posts.push(body)
      if(body.action==='draft_save')return json({revision:++draftRevision})
      if(body.action==='preview'){issued=body.proposal;window.receipt={proposal:body.proposal,result:approve(body.proposal,false)};return json({...approve(body.proposal,true),preview_token:'synthetic-token',expires_in_seconds:300})}
      if(body.action==='apply'){if(body.preview_token!=='synthetic-token'||JSON.stringify(body.proposal)!==JSON.stringify(issued))return json({error:'Enrollment review expired or changed. Review again.'},409)
        if(scenario==='ambiguous'){window.pending=body.proposal;return json({error:'Enrollment could not be confirmed. Check its operation status before retrying.'},503)}
        window.saved=true;return json(approve(body.proposal,false))}
      return json({error:'Unsupported'},400)}
    for(const name of ['pulse:native-enrollment-changed','pulse:subscription-schedule-changed'])window.addEventListener(name,e=>window.events.push({name,detail:e.detail}))
    createRoot(document.getElementById('root')).render(<Host tenantId={tenant}/>)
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
    const page = await browser.newPage({ viewport: { width, height: 1000 } })
    const errors = [], offsite = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (!req.url().startsWith(origin)) offsite.push(req.url()) })
    await page.goto(origin)
    await page.getByRole('button', { name: 'Review enrollment', exact: true }).waitFor()
    // No sample roster, demo pricing or card capture is exposed by the native host.
    const text = await page.locator('body').innerText()
    for (const forbidden of ['Avery Lane', 'Jamie Park', 'Credit card', 'Teacher discount applied', 'Due today']) assert.equal(text.includes(forbidden), false, forbidden)
    assert.ok(text.includes('Account-holder registration and terms remain required'))

    await page.getByRole('button', { name: 'Review enrollment', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('heading', { name: 'Review enrollment and schedule' }).waitFor()
    const review = await dialog.innerText()
    for (const expected of ['Fictional Learner', 'Custom instrument', 'Fictional Teacher', '30 minutes', 'Fictional School / One', '2026-12-01 10:00', '2026-12-29 10:00']) assert.ok(review.includes(expected), expected)
    assert.equal((review.match(/2026-12-/g) || []).length, 5, 'Five bounded weekly lessons are previewed')
    assert.ok(review.includes('No records have been saved by this preview'))
    assert.equal(await page.evaluate(() => window.events.length), 0, 'Nothing is announced before a confirmed save')

    const apply = dialog.getByRole('button', { name: 'Create reviewed enrollment and schedule' })
    assert.equal(await apply.isDisabled(), true, 'Confirmation requires an explicit review checkbox')
    await dialog.getByRole('checkbox').check()
    await apply.click()
    await page.getByRole('heading', { name: 'Enrollment and schedule saved' }).waitFor()
    const done = await page.locator('body').innerText()
    assert.ok(done.includes('Payment has not been collected'))
    assert.ok(done.includes('no invitation has been sent'))
    assert.ok(done.includes('5 confirmed lessons'))
    assert.deepEqual(await page.evaluate(() => window.events.map(event => event.name)), ['pulse:native-enrollment-changed', 'pulse:subscription-schedule-changed'])
    assert.equal(await page.evaluate(() => window.events.every(event => event.detail.accountId === '00000000-0000-0000-0000-000000000060')), true)
    assert.equal(await page.evaluate(() => window.posts.map(post => post.action).join(',')), 'preview,apply')
    await page.screenshot({ path: `/private/tmp/native-enrollment-saved-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)

    await page.goto(`${origin}/?scenario=ambiguous`)
    await page.getByRole('button', { name: 'Review enrollment', exact: true }).click()
    const retry = page.getByRole('dialog')
    await retry.getByRole('checkbox').check()
    await retry.getByRole('button', { name: 'Create reviewed enrollment and schedule' }).click()
    await retry.getByRole('button', { name: 'Verify saved operation', exact: true }).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Enrollment and schedule saved' }).count(), 0, 'An unverified save is never shown as booked')
    assert.equal(await page.evaluate(() => window.events.length), 0)
    const pendingBody = await page.locator('body').innerText()
    assert.ok(pendingBody.includes('This save is not yet confirmed'))
    assert.ok(pendingBody.includes('No confirmed receipt is available yet'))
    await page.screenshot({ path: `/private/tmp/native-enrollment-unconfirmed-${width}.png`, fullPage: true })
    // The receipt appears only after an independent read confirms it.
    await page.evaluate(() => { window.saved = true })
    await retry.getByRole('button', { name: 'Verify saved operation', exact: true }).click()
    await page.getByRole('heading', { name: 'Enrollment and schedule saved' }).waitFor()
    assert.equal(await page.evaluate(() => window.events.length), 2)
    assert.deepEqual(errors, [])
    assert.deepEqual(offsite, [])
    await page.close()
    console.log(`PASS ${width}: native host blocks sample data, previews bounded lessons, awaits confirmed receipt, never treats an unverified apply as booked`)
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
  rmSync(dir, { recursive: true, force: true })
})
