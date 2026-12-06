/* eslint-disable @typescript-eslint/no-require-imports -- Loopback Staff editor with synthetic transport, never hosted writes. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'odeon-connected-staff-'))
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import Staff from ${JSON.stringify(join(root, 'app/dashboard/staff/page.tsx'))};createRoot(document.getElementById('root')).render(<Staff/>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'next-fixtures', setup(build) {
    build.onResolve({ filter: /^next\/(link|image|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'next/navigation' ? `export const usePathname=()=>'/odeon-demo/school-setup';export const useRouter=()=>({push(url){history.pushState({},'',url)},replace(url){history.replaceState({},'',url)}});export const useSearchParams=()=>new URLSearchParams(location.search);` : args.path === 'next/image' ? `import React from 'react';export default function Image({unoptimized,fill,priority,...props}){return React.createElement('img',props)}` : `import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root }))
  } }] })
  writeFileSync(join(dir, 'global.css'),readFileSync(join(root,'.next/static/css/app/layout.css'),'utf8'))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/global.css"><link rel="stylesheet" href="/app.css"><style>:root{--font-dm-sans:"DM Sans",sans-serif;--font-baloo-2:"Baloo 2",sans-serif;--font-pridi:"Pridi",serif}body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer((req, res) => { if(/^\/_next\/static\/media\/[a-zA-Z0-9_.-]+\.(woff2?|ttf)$/.test(new URL(req.url,'http://localhost').pathname)){try{return res.end(readFileSync(join(root,'.next/static/media',require('node:path').basename(req.url))))}catch{return res.writeHead(404).end()}} const file = { '/global.css':'global.css', '/': 'index.html', '/staff-profile-review': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[new URL(req.url, 'http://localhost').pathname]; if (!file) return res.writeHead(404).end(); res.setHeader('content-type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'); res.end(readFileSync(join(dir, file))) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, ...(process.env.PULSE_BROWSER_EXECUTABLE ? { executablePath: process.env.PULSE_BROWSER_EXECUTABLE } : {}) })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1050 } }), errors = []
    page.setDefaultTimeout(12000); page.on('pageerror', error => errors.push(error.message))
    const tenant='00000000-0000-0000-0000-000000000001',person='10000000-0000-0000-0000-000000000001'
    const contact={id:person,first_name:'Taylor',last_name:'Teacher',phone:'2025550101',email:'teacher@example.test',staff_id:'instructor',is_active:true,is_student:false,custom_fields:{},notes_history:[],student_notes_history:[],active_students:[]}
    const values={name:'Taylor Teacher',serviceIds:'["piano"]',availability:'[{"day":0,"from":840,"to":1080}]',availabilityWeeks:'[]',availabilityOverrides:'[]',timeOff:'[]'}
    let saved={revision:3,record:{id:person,values},setup:{school:[{id:'school',values:{timezone:'America/New_York'}}],services:[{id:'piano',values:{name:'Piano'}}],locations:[{id:'studio',values:{name:'Studio'}}],policies:[]}}
    let writes=0,fail=0,canEdit=true
    await page.addInitScript(()=>localStorage.setItem('pulse_active_tenant','00000000-0000-0000-0000-000000000001'))
    await page.route('**/api/**',async route=>{
      const req=route.request(),url=new URL(req.url())
      const fulfill=(json,extra={})=>route.fulfill({json,...extra})
      if(url.pathname==='/api/staff')return fulfill([{id:'instructor',person_id:person,...contact}],{headers:{'X-Staff-Can-Edit-Work':String(canEdit)}})
      if(url.pathname==='/api/contacts')return fulfill([contact],{headers:{'X-Contacts-Can-Edit':'true','X-Contacts-Can-Read-Notes':'true','X-Contacts-Can-Edit-Notes':'true'}})
      if(url.pathname===`/api/contacts/${person}`)return fulfill(contact)
      if(url.pathname.endsWith('/follow-ups'))return fulfill({follow_ups:[],can_edit_inquiries:true})
      if(url.pathname==='/api/staff/work-settings'){
        assert.equal(url.searchParams.get('tenant'),tenant);assert.equal(url.searchParams.get('person'),person)
        if(req.method()==='GET'){await new Promise(r=>setTimeout(r,400));return fulfill(saved)}
        writes++;if(fail)return fulfill({error:fail===409?'School settings changed. Reopen this profile before saving.':'Review qualifications, availability and existing lessons.'},{status:fail})
        const body=req.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['revision','values']);assert.equal(body.revision,saved.revision)
        assert.equal(body.values.name,undefined);assert.equal(body.values.email,undefined)
        await new Promise(r=>setTimeout(r,250))
        saved={...saved,revision:saved.revision+1,record:{...saved.record,values:{...saved.record.values,...body.values}}}
        return fulfill({revision:saved.revision})
      }
      assert.equal(req.method(),'GET','No unrelated writes');return fulfill([])
    })
    const open=async()=>{
      await page.getByRole('table',{name:'Staff',exact:true}).getByText('Taylor Teacher',{exact:true}).click()
      await page.getByRole('button',{name:'Qualifications & availability',exact:true}).click()
      await page.getByLabel('Loading staff qualifications and availability',{exact:true}).waitFor()
      assert.equal(await page.getByRole('button',{name:'Add availability',exact:true}).count(),0)
      await page.getByRole('button',{name:'Add availability',exact:true}).waitFor()
      assert.equal(await page.getByLabel('Teacher name',{exact:true}).count(),0)
      assert.equal(await page.getByRole('heading',{name:'Additional duties',exact:true}).count(),1)
      assert.equal(await page.getByLabel('Piano',{exact:true}).isChecked(),true,'Existing native qualifications remain checked')
    }
    await page.goto(origin);await open()
    const eligibility=page.getByRole('checkbox',{name:'Can be scheduled for administrative time',exact:true})
    assert.equal(await eligibility.isChecked(),false,'Absent eligibility never implies Admin qualification')
    await eligibility.check()
    assert.equal(writes,0,'Eligibility stays a draft until explicit save')
    await page.getByRole('button',{name:'Add availability',exact:true}).click()
    await page.getByLabel('Starts',{exact:true}).fill('10:00');await page.getByLabel('Ends',{exact:true}).fill('11:00')
    await page.getByRole('button',{name:'Save availability',exact:true}).click()
    page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Cancel',exact:true}).click()
    assert.equal(await page.getByRole('button',{name:'Save changes',exact:true}).count(),1)
    await page.getByRole('button',{name:'Save changes',exact:true}).dblclick()
    await page.getByRole('table',{name:'Staff',exact:true}).waitFor();assert.equal(writes,1)
    await page.reload();await open()
    assert.equal(await eligibility.isChecked(),true,'Admin eligibility survives connected save/reload')
    assert.equal(saved.record.values.serviceIds,'["piano"]','Admin eligibility does not change teaching qualifications')
    assert.ok(saved.record.values.availabilityWeeks.includes('600'))
    await eligibility.uncheck()
    await page.getByRole('button',{name:'Save changes',exact:true}).click()
    await page.getByRole('table',{name:'Staff',exact:true}).waitFor()
    assert.equal(writes,2,'Revoking eligibility is an explicit second save')
    await page.reload();await open()
    assert.equal(await eligibility.isChecked(),false,'Revocation survives connected save/reload')
    fail=422
    await eligibility.check()
    await page.getByLabel('Piano',{exact:true}).uncheck()
    await page.getByRole('button',{name:'Save changes',exact:true}).click()
    await page.getByText('Review qualifications, availability and existing lessons.',{exact:true}).waitFor()
    assert.equal(await eligibility.isChecked(),true,'Rejected save retains the eligibility draft')
    assert.equal(await page.getByLabel('Piano',{exact:true}).isChecked(),false)
    fail=409
    await page.getByRole('button',{name:'Save changes',exact:true}).click()
    await page.getByText('School settings changed. Reopen this profile before saving.',{exact:true}).waitFor()
    const blockedWrites=writes
    await page.getByRole('button',{name:'Save changes',exact:true}).click()
    await page.getByText('Reopen this profile before saving again. Your changes are still on this page.',{exact:true}).waitFor()
    assert.equal(writes,blockedWrites)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    await page.evaluate(()=>document.fonts.ready)
    await page.screenshot({path:`/private/tmp/odeon-connected-staff-${width}.png`,fullPage:true})
    canEdit=false;await page.reload()
    await page.getByRole('table',{name:'Staff',exact:true}).getByText('Taylor Teacher',{exact:true}).click()
    await page.getByRole('button',{name:'Sunset / offboard',exact:true}).waitFor()
    assert.equal(await page.getByRole('button',{name:'Qualifications & availability',exact:true}).count(),0)
    assert.deepEqual(errors,[])
    await page.close();console.log(`PASS ${width}px live Staff journey with synthetic transport: identity, skeleton, qualification preservation, Admin eligibility enable/revoke/save/reload, availability, draft/error retention, conflict lockout, permission visibility`)

  }
  const {execFile}=require('node:child_process')
  await new Promise((resolve,reject)=>execFile(process.execPath,[join(root,'scripts/security/staff-contact-profile-browser.cjs')],{env:{...process.env,PLAYWRIGHT_MODULE:process.env.PULSE_PLAYWRIGHT_MODULE,STAFF_PROFILE_REVIEW_URL:origin+'/staff-profile-review'}},(error,stdout,stderr)=>{console.log(stdout);if(error)reject(new Error(stderr||String(error)));else resolve()}))
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => { await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })