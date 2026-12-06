/* eslint-disable @typescript-eslint/no-require-imports -- Loopback native Calendar with synthetic transport, never hosted writes. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'odeon-native-admin-flow-'))
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import Calendar from ${JSON.stringify(join(root, 'components/calendar/OperationalCalendar.tsx'))};createRoot(document.getElementById('root')).render(<Calendar tenantId='00000000-0000-0000-0000-000000000001' enableAdmin/>);`)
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
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:1050}}),errors=[]
    page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message))
    const tenant='00000000-0000-0000-0000-000000000001',person='00000000-0000-0000-0000-000000000004'
    const setup={school:[{id:'school',values:{timezone:'America/Los_Angeles'}}],teachers:[{id:person,values:{name:'Taylor Teacher',canPerformAdmin:'yes'}}],locations:[{id:'location',values:{name:'School'},rooms:[]}],adminResponsibilities:[{id:'closing',values:{name:'Closing',enabled:'Yes'}}]}
    let revision=3,assignments=[],pending=null,writes=0,fail=false,reads=0
    await page.route('**/api/**',async route=>{
      const req=route.request(),url=new URL(req.url()),fulfill=(json,status=200)=>route.fulfill({json,status})
      assert.equal(url.searchParams.get('tenant'),tenant)
      if(url.pathname==='/api/academy/calendar-corrections')return fulfill({series:[]})
      assert.equal(url.pathname,'/api/academy/admin-assignments')
      if(req.method()==='GET'){reads++;await new Promise(r=>setTimeout(r,600));return fulfill({revision,assignments,setup})}
      const body=req.postDataJSON(),p=body.proposal
      if(body.action==='preview') {
        const source=p.action==='replace'?p.replacement:p
        let assignment=p.action==='cancel'?{...assignments.find(a=>a.id===p.id),revision:1,occurrences:assignments.find(a=>a.id===p.id).occurrences.map(o=>({...o,status:o.date>=p.date?'cancelled':o.status}))}:{...source,tenant_id:tenant,revision:0,timezone:'America/Los_Angeles',responsibility_name:'Closing',occurrences:[{date:source.starts_on,status:'confirmed'},...(source.repeat==='weekly'?[{date:'2026-12-08',status:'confirmed'}]:[])]}
        pending={p,assignment};return fulfill({assignment,settings_revision:revision+(p.action==='replace'?2:1),preview_token:'synthetic-token'})
      }
      assert.equal(body.action,'apply');assert.equal(body.preview_token,'synthetic-token');assert.deepEqual(p,pending.p)
      if(fail)return fulfill({error:'The schedule or settings changed. Reload and review again.'},409)
      if(p.action==='replace')assignments=assignments.map(a=>a.id===p.id?{...a,revision:a.revision+1,occurrences:a.occurrences.map(o=>({...o,status:o.date>=p.date?'cancelled':o.status}))}:a)
      assignments=p.action==='cancel'?assignments.map(a=>a.id===p.id?pending.assignment:a):[...assignments,pending.assignment]
      revision+=p.action==='replace'?2:1;writes++;return fulfill({assignment:pending.assignment,settings_revision:revision})
    })
    await page.goto(origin)
    await page.getByRole('status',{name:'Loading administrative time',exact:true}).waitFor()
    assert.equal(await page.getByText('No administrative time scheduled for this day.',{exact:true}).count(),0,'No empty flash during delayed read')
    await page.getByLabel('Administrative day',{exact:true}).fill('2026-12-01')
    await page.getByRole('button',{name:'Schedule administrative time',exact:true}).click()
    await page.getByLabel('Duty',{exact:true}).selectOption('closing')
    await page.getByLabel('Location',{exact:true}).selectOption('location')
    await page.getByLabel('Start time',{exact:true}).selectOption('17:00:00')
    await page.getByLabel('Repeat',{exact:true}).selectOption('weekly')
    await page.getByLabel('Repeat through',{exact:true}).fill('2026-12-08')
    await page.getByRole('checkbox',{name:'Include a 10-minute break',exact:true}).check()
    await page.getByLabel('Reason',{exact:true}).fill('Schedule closing')
    await page.getByText('Protected rest 17:00–17:10 · Admin work 17:10–17:30. The entire block stays reserved.',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Review assignment',exact:true}).click()
    assert.equal(writes,0,'Review never applies')
    await page.getByRole('button',{name:'Save administrative time',exact:true}).click()
    await page.locator('[data-admin-assignment]').waitFor()
    assert.equal(writes,1);assert.equal(await page.locator('[data-protected-break]').count(),1,'Rest and work are one reserved visual block')
    await page.reload()
    await page.getByLabel('Administrative day',{exact:true}).fill('2026-12-08')
    await page.locator('[data-admin-assignment]').click()
    assert.equal(await page.getByRole('checkbox',{name:'Include a 10-minute break',exact:true}).isChecked(),true)
    await page.getByLabel('Start time',{exact:true}).selectOption('17:30:00')
    await page.getByLabel('Change scope',{exact:true}).selectOption('future')
    await page.getByLabel('Reason',{exact:true}).fill('Move future work')
    await page.getByRole('button',{name:'Review assignment',exact:true}).click()
    await page.getByRole('button',{name:'Save administrative time',exact:true}).click()
    await page.getByRole('button',{name:'Closing · Taylor Teacher · 17:30',exact:true}).waitFor()
    assert.equal(writes,2)
    assert.equal(assignments[0].occurrences[0].status,'confirmed','Earlier recurring work preserved')
    assert.equal(assignments[0].occurrences[1].status,'cancelled')
    await page.getByRole('button',{name:'Closing · Taylor Teacher · 17:30',exact:true}).click()
    await page.getByLabel('Reason',{exact:true}).fill('Cancel this occurrence')
    await page.getByRole('button',{name:'Review cancellation',exact:true}).click()
    await page.getByRole('button',{name:'Save administrative time',exact:true}).click()
    await page.getByText('No administrative time scheduled for this day.',{exact:true}).waitFor()
    assert.equal(writes,3)
    await page.getByLabel('Administrative day',{exact:true}).fill('2026-12-01')
    await page.locator('[data-admin-assignment]').click()
    await page.getByLabel('Notes',{exact:true}).fill('Retain this rejected draft')
    await page.getByLabel('Reason',{exact:true}).fill('Try stale save')
    await page.getByRole('button',{name:'Review assignment',exact:true}).click()
    fail=true
    await page.getByRole('button',{name:'Save administrative time',exact:true}).click()
    await page.getByRole('alert').waitFor()
    assert.equal(await page.getByLabel('Notes',{exact:true}).inputValue(),'Retain this rejected draft')
    assert.equal(await page.getByRole('button',{name:'Review assignment',exact:true}).isDisabled(),true)
    assert.equal(writes,3)
    assert.ok(reads>=4)
    assert.deepEqual(errors,[])
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
    await page.screenshot({path:`/private/tmp/odeon-native-admin-flow-${width}.png`,fullPage:true})
    await page.close()
  }
  console.log('PASS actual native Calendar at 1440/390: delayed read skeleton, create/review/save/reload, one protected-rest block, recurrence future replacement with history, cancellation and retained rejected draft with conflict lockout; synthetic transport only')
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{await browser?.close();await new Promise(resolve=>server?server.close(resolve):resolve());rmSync(dir,{recursive:true,force:true})})
