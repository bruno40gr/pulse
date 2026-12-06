/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic loopback component rehearsal only. */
const {mkdtempSync,writeFileSync,readFileSync,rmSync}=require('node:fs')
const {tmpdir}=require('node:os')
const {join,resolve}=require('node:path')
const {createServer}=require('node:http')
const assert=require('node:assert/strict')
const esbuild=require(process.env.PULSE_ESBUILD_MODULE||'esbuild')
const {chromium}=require(process.env.PULSE_PLAYWRIGHT_MODULE||'playwright')
const root=resolve(__dirname,'../..'), dir=mkdtempSync(join(tmpdir(),'pulse-pupil-review-browser-'))
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
let server,browser
async function main(){
  writeFileSync(join(dir,'entry.tsx'),`import React from 'react'; import {createRoot} from 'react-dom/client'; import Review from ${JSON.stringify(join(root,'components/calendar/PupilExceptionReview.tsx'))}; createRoot(document.getElementById('root')!).render(<Review tenantId="${id(1)}" seriesId="${id(10)}" />);`)
  await esbuild.build({entryPoints:[join(dir,'entry.tsx')],outfile:join(dir,'app.js'),bundle:true,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"','process.env':'{}'},tsconfig:join(root,'tsconfig.json'),nodePaths:[join(root,'node_modules')],logLevel:'silent'})
  writeFileSync(join(dir,'index.html'),'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server=createServer((req,res)=>{const file={'/':'index.html','/app.js':'app.js','/app.css':'app.css'}[new URL(req.url,'http://localhost').pathname];if(!file){res.writeHead(404).end();return}res.setHeader('content-type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(readFileSync(join(dir,file)))})
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  browser=await chromium.launch({headless:true,...(process.env.PULSE_BROWSER_EXECUTABLE?{executablePath:process.env.PULSE_BROWSER_EXECUTABLE}:{})})
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:960}}), errors=[]
    page.setDefaultTimeout(10000)
    page.on('pageerror',e=>errors.push(e.message))
    let revision=2, previews=0, applies=0, unsafe=false
    const approval=()=>({version:1,tenant_id:id(1),enrollment_id:id(8),student_id:id(6),teacher_person_id:id(4),source_subscription_id:'sub',source_client_id:'client',source_staff_id:'staff',service_id:'piano',location_id:'school',room_id:'one',timezone:'America/Los_Angeles',weekday:2,lesson_time:'15:00:00',duration_minutes:30,effective_from:'2026-12-01',through_date:'2026-12-29',revision,approved_by_membership_id:id(2),reason:'Preserve existing lesson',revoked:false})
    await page.route('**/api/academy/calendar-corrections/pupil-review?**',async route=>{
      if(route.request().method()==='GET'){
        await new Promise(r=>setTimeout(r,500))
        return route.fulfill({json:{series_id:id(10),school_revision:9,approval:approval(),teacher_name:'Named native teacher',room_name:'School / Reviewed room',history:[{revision,recorded_at:'2026-11-26T10:00:00Z',actor_name:'School owner',reason:'Preserve existing lesson',revoked:false}]}})
      }
      const body=route.request().postDataJSON()
      if(unsafe)return route.fulfill({status:422,json:{error:'Approval was not revoked. Confirmed lessons still depend on it.'}})
      if(body.mode==='preview'){previews++;return route.fulfill({json:{approval:{...approval(),revision:revision+1},preview_token:'synthetic-token',expires_in_seconds:300}})}
      applies++;revision++;return route.fulfill({json:{approval:approval()}})
    })
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    await page.getByRole('button',{name:'Review preserved lesson approval',exact:true}).click()
    await page.getByLabel('Loading approval and review history',{exact:true}).waitFor()
    await page.getByText('Named native teacher · School / Reviewed room · service piano',{exact:true}).waitFor()
    await page.getByLabel('Reason for this review').fill('Recheck current rules')
    await page.getByRole('button',{name:'Preview approval review',exact:true}).click()
    await page.getByRole('button',{name:'Apply approval review',exact:true}).waitFor()
    await page.getByLabel('Reason for this review').fill('Changed reason invalidates preview')
    assert.equal(await page.getByRole('button',{name:'Apply approval review',exact:true}).count(),0)
    await page.getByRole('button',{name:'Preview approval review',exact:true}).click()
    await page.getByRole('button',{name:'Apply approval review',exact:true}).click()
    await page.getByText('The exact saved approval was reviewed. General availability is unchanged.',{exact:true}).waitFor()
    await page.getByLabel('Approval review action').selectOption('revoke')
    await page.getByLabel('Reason for this review').fill('Try unsafe revocation')
    unsafe=true
    await page.getByRole('button',{name:'Preview approval review',exact:true}).click()
    await page.getByRole('alert').waitFor()
    assert.match(await page.getByRole('alert').innerText(),/not revoked/)
    assert.equal(await page.getByRole('button',{name:'Apply approval review',exact:true}).count(),0)
    assert.equal(await page.getByRole('button',{name:'Preview approval review',exact:true}).isDisabled(),true)
    await page.getByRole('button',{name:'Reload approval history',exact:true}).click()
    await page.getByLabel('Loading approval and review history',{exact:true}).waitFor()
    await page.getByText('Named native teacher · School / Reviewed room · service piano',{exact:true}).waitFor()
    assert.equal(await page.getByRole('alert').count(),0)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    assert.equal(previews,2);assert.equal(applies,1);assert.deepEqual(errors,[])
    await page.close();console.log(`PASS owner review ${width}px: skeleton, named scope/history, invalidated preview, apply/reload, unsafe-revoke refusal and recovery`)
  }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true})})