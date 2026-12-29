/* eslint-disable @typescript-eslint/no-require-imports -- Offline browser fixture. */
// Run from the repository root with esbuild and Playwright on NODE_PATH.
const assert = require('node:assert/strict')
const { build } = require('esbuild')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const entry = `
import {createRoot} from 'react-dom/client'
import LiveContactPanel from '@/components/contacts/LiveContactPanel'
const student = { id:'person', first_name:'Avery', last_name:'Smith', tenant_id:'school',
  student_id:'student', account_id:'family', is_student:true, custom_fields:{},
  notes_history:[], student_notes_history:[], client_status:'active' }
const family = { kind:'account-holder', students:[student],
  account:{id:'family',name:'Smith Family',memberSince:null,phone:null,email:null} }
const noop = () => {}
createRoot(document.getElementById('app')).render(<LiveContactPanel
  subject={location.hash==='#family' ? family : {kind:'student',person:student}}
  tenantId="school" initialNotesTab="notes" startOnNotes={false}
  capabilities={{edit:true,readNotes:true,editNotes:true}}
  onClose={noop} onUpdated={noop} onNotesUpdated={noop} onAccountUpdated={noop} onOpenStudent={noop}/>)
`
async function check(browser, assets, width, family) {
  const page = await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'})
  const origin = 'http://127.0.0.1:3248'
  const errors = [], requests = []
  page.setDefaultTimeout(8000)
  page.on('pageerror',error=>errors.push(error.stack))
  await page.clock.setFixedTime(new Date('2027-01-11T17:00:00Z'))
  const base = { student:'Avery',studentId:'student',subject:'Piano',minutes:30,location:'Main',
    timezone:'America/Los_Angeles',missed:'2027-01-04T15:00:00',expires:'2027-07-04T22:00:00Z' }
  const available = {...base,credit:'a',booking:null,scheduled:null}
  const booked = {...base,credit:'b',booking:'prior',scheduled:'2027-01-11T16:00:00'}
  await page.route('**/*',async route=>{
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/app.css"><div id="app"></div><script src="/app.js"></script>'})
    if (assets.has(url.pathname)) return route.fulfill(assets.get(url.pathname))
    if (url.pathname !== '/api/academy/operational-calendar/makeups' || url.search !== '?tenant=school') return route.abort()
    const input = route.request().postDataJSON()
    requests.push(input)
    const reply = json => route.fulfill({json})
    switch (input.action) {
      case 'list': return reply({credits:family ? [booked,available] : [available,booked]})
      case 'week': return reply({lessons:[]})
      case 'times': return reply({times:input.start==='2027-01-12T15:00' ? [input.start] : []})
      case 'preview': return reply({credit:input.credit,request:input.requestId,timezone:base.timezone,
        start:'2027-01-12T23:00:00Z',outcome:input.cancel ? 'available' : 'booked'})
      case 'confirm':
        available.booking = input.cancel ? null : 'replacement'
        available.scheduled = input.cancel ? null : input.start
        return reply({occurrence:'replacement',outcome:input.review.outcome})
      default: return route.abort()
    }
  })
  try {
    await page.goto(origin+'/#'+(family?'family':'student'))
    await page.getByText('Makeups',{exact:true}).first().click()
    const button = name => page.getByRole('button',{name,exact:true})
    const book = button('Book makeup for Avery')
    const cancel = button('Cancel Avery’s makeup')
    await book.waitFor()
    assert.equal(await cancel.count(),1)
    assert.deepEqual(requests[0],{action:'list',view:'staff',account:'family',...family ? {} : {student:'student'}})
    await book.click()
    await button('Schedule makeup').waitFor()
    assert.equal(await cancel.count(),0)
    await button('Cancel').click()
    await cancel.waitFor()
    assert.equal(requests.some(x=>x.action==='confirm'),false)
    await book.click()
    await page.getByRole('button',{name:/Tuesday.*3:00 PM/}).click()
    await page.getByText('Makeup lesson',{exact:true}).waitFor()
    assert.equal(await cancel.count(),0)
    await button('Schedule makeup').click()
    await cancel.nth(1).waitFor()
    await cancel.nth(family ? 1 : 0).click()
    await button('Check cancellation policy').click()
    await page.getByText(/will get this makeup credit back/).waitFor()
    await button('Confirm cancellation').click()
    await book.waitFor()
    assert.equal(await cancel.count(),1)
    assert.deepEqual(requests.filter(x=>x.action==='confirm').map(x=>[x.credit,x.start||x.cancel]),[['a','2027-01-12T15:00'],['a','replacement']])
    assert.deepEqual(errors,[])
    console.log(width,family?'family':'student','passed')
  } catch (error) {
    console.error(errors, (await page.locator('body').innerText()).slice(-400))
    throw error
  } finally { await page.close() }
}
async function main() {
  const bundle = await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},write:false,
    bundle:true,alias:{'@':process.cwd()},jsx:'automatic',outfile:'app.js',
    define:{'process.env':'{}','process.env.NEXT_PUBLIC_ENABLE_PRIVATE_MAKEUPS':'"true"','process.env.NODE_ENV':'"production"'}})
  const assets = new Map(bundle.outputFiles.map(f=>f.path.endsWith('.css')
    ? ['/app.css',{contentType:'text/css',body:f.text}] : ['/app.js',{contentType:'text/javascript',body:f.text}]))
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
  try {
    for (const width of [1440,390]) for (const family of [false,true]) await check(browser,assets,width,family)
  } finally { await browser.close() }
}
main().catch(error=>{ console.error(error);process.exitCode=1 })
