/* eslint-disable @typescript-eslint/no-require-imports -- Internal browser regression, not a user-facing demo. Every API is intercepted. */
const {mkdtempSync,writeFileSync,readFileSync,rmSync}=require('node:fs')
const {tmpdir}=require('node:os')
const {join,resolve}=require('node:path')
const {createServer}=require('node:http')
const assert=require('node:assert/strict')
const esbuild=require(process.env.PULSE_ESBUILD_MODULE||'esbuild')
const {chromium}=require(process.env.PULSE_PLAYWRIGHT_MODULE||'playwright')
const root=resolve(__dirname,'../..'),dir=mkdtempSync(join(tmpdir(),'odeon-account-freeze-check-'))
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
let server,browser
async function main(){
  const student={id:id(5),tenant_id:id(1),first_name:'Emma',last_name:'Smith',is_student:true,student_id:id(6),client_status:'active',custom_fields:{},notes_history:[],student_notes_history:[],profile_enrollments:[{id:id(8),instrument:'Piano',service_type:'private',duration:30,instructor:'Taylor Lewis',lesson_day:'Tuesday',lesson_time:'16:30'}]}
  writeFileSync(join(dir,'entry.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import Panel from ${JSON.stringify(join(root,'components/contacts/LiveContactPanel.tsx'))};import{interactionVariables}from ${JSON.stringify(join(root,'lib/interaction-theme.ts'))};Object.assign(document.documentElement.style,interactionVariables);createRoot(document.getElementById('root')).render(<Panel subject={{kind:'student',person:${JSON.stringify(student)}}} tenantId="${id(1)}" capabilities={{edit:true,readNotes:true,editNotes:true}} initialNotesTab="notes" onClose={()=>{}} onUpdated={()=>{}} onAccountUpdated={()=>{}} onNotesUpdated={()=>{}} onOpenStudent={()=>{}} />);`)
  await esbuild.build({entryPoints:[join(dir,'entry.tsx')],outfile:join(dir,'app.js'),bundle:true,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"','process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR':'"true"','process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_SUBSCRIPTION_FREEZE':'"true"','process.env':'{}'},tsconfig:join(root,'tsconfig.json'),nodePaths:[join(root,'node_modules')],logLevel:'silent',plugins:[{name:'internal-router',setup(build){
    build.onResolve({filter:/^next\/(link|image|navigation)$/},a=>({path:a.path,namespace:'router'}))
    build.onLoad({filter:/.*/,namespace:'router'},a=>({contents:a.path==='next/navigation'?`export const usePathname=()=>'/dashboard/contacts';export const useRouter=()=>({push(){},replace(){}});export const useSearchParams=()=>new URLSearchParams();`:`import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`,loader:'jsx',resolveDir:root}))
  }}]})
  writeFileSync(join(dir,'index.html'),'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>:root{--font-dm-sans:Arial,sans-serif;--font-baloo-2:Arial,sans-serif;--font-pridi:serif}body{margin:0}*{box-sizing:border-box}button,input,textarea{font:inherit}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server=createServer((req,res)=>{const file={'/':'index.html','/app.js':'app.js','/app.css':'app.css'}[new URL(req.url,'http://localhost').pathname];if(!file){res.writeHead(404).end();return}res.setHeader('content-type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(readFileSync(join(dir,file)))})
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  browser=await chromium.launch({headless:true,executablePath:process.env.PULSE_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:1050},screen:{width,height:1050}})
    page.setDefaultTimeout(12000)
    const errors=[];page.on('pageerror',e=>errors.push(e.message))
    let revision=0,freezes=[],previews=0,applies=0,fail=0
    await page.route('**/api/**',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname
      const send=(json,status=200)=>route.fulfill({json,status})
      if(path.endsWith('/subscription-schedules'))return send({can_manage:true,schedules:[{enrollment_id:id(8),series_id:id(10),revision,timezone:'America/Los_Angeles',through_date:'2027-04-01',segments:[{effective_from:'2026-12-01',weekday:2,time:'16:30',duration:30,teacher_id:id(4),teacher:'Taylor Lewis',location:'Headliner',room:'Studio 1'}],upcoming:[{date:'2027-02-02',time:'16:30',duration:30,teacher_id:id(4),teacher:'Taylor Lewis',location:'Headliner',room:'Studio 1',exception:false}],cancelled_occurrences:revision?2:0,cancel_from:null}]})
      if(path.endsWith('/subscription-freeze')){
        if(req.method()==='GET'){await new Promise(r=>setTimeout(r,400));return send({enrollment_id:id(8),revision,school_revision:9,timezone:'America/Los_Angeles',today:'2026-11-27',slot_policy:'Hold the slot',fee_policy:'No fee',freezes})}
        const body=req.postDataJSON(),proposal=body.proposal
        assert.equal(proposal.enrollment_id,id(8));assert.equal(proposal.revision,revision)
        if(fail)return send({error:'The subscription changed. Reload and review again.'},fail)
        const result={proposal,revision:revision+1,released:2,added:0,fingerprint:'a'.repeat(64),timezone:'America/Los_Angeles'}
        if(body.mode==='preview'){previews++;return send({preview:result,preview_token:'bound-test-token',expires_in_seconds:300})}
        applies++;assert.equal(body.preview_token,'bound-test-token');revision++;freezes.push({operation_id:proposal.operation_id,starts_on:proposal.starts_on,returns_on:proposal.returns_on,reason:proposal.reason});return send(result)
      }
      assert.equal(req.method(),'GET','No unrelated mutations')
      return send(path.includes('/funding/')||path.endsWith('/follow-ups')?[]:{})
    })
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    await page.getByLabel('Loading subscription',{exact:true}).waitFor()
    assert.equal(await page.getByRole('button',{name:'Emma Smith Piano subscription actions'}).count(),0,'No partially hydrated card actions')
    const open=async()=>{await page.getByRole('button',{name:'Emma Smith Piano subscription actions'}).click();await page.getByRole('menuitem',{name:'Freeze subscription',exact:true}).click()}
    await open()
    const dialog=page.getByRole('dialog',{name:'Freeze subscription',exact:true})
    await dialog.getByLabel('Freeze starts',{exact:true}).fill('2027-01-12')
    await dialog.getByLabel('Returns on',{exact:true}).fill('2027-02-01')
    await dialog.getByLabel('Reason for freeze',{exact:true}).fill('Family holiday')
    await dialog.getByRole('button',{name:'Review freeze',exact:true}).click()
    const review=page.getByRole('dialog',{name:'Review freeze',exact:true})
    await review.getByText('Jan 12, 2027',{exact:true}).waitFor()
    assert.equal(applies,0,'Review does not save')
    assert.match(await review.innerText(),/usual slot will be kept/)
    assert.doesNotMatch(await review.innerText(),/revision|lifecycle|tombstone|populated|PostgreSQL|synthetic/i)
    await review.getByRole('button',{name:'Edit dates',exact:true}).click()
    await dialog.getByLabel('Returns on',{exact:true}).fill('2027-02-02')
    assert.equal(await page.getByRole('button',{name:'Confirm freeze',exact:true}).count(),0,'Editing invalidates preview')
    await dialog.getByRole('button',{name:'Review freeze',exact:true}).click()
    await review.getByRole('button',{name:'Confirm freeze',exact:true}).click()
    await page.getByText('Returns Feb 2, 2027 · Usual slot kept',{exact:true}).waitFor()
    assert.equal(applies,1);assert.equal(previews,2)
    await page.reload()
    await page.getByText('Returns Feb 2, 2027 · Usual slot kept',{exact:true}).waitFor()
    assert.equal(await page.getByRole('img',{name:'Scheduled freeze',exact:true}).count(),1)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    await open()
    await dialog.getByLabel('Freeze starts',{exact:true}).fill('2027-03-09')
    await dialog.getByLabel('Returns on',{exact:true}).fill('2027-04-01')
    await dialog.getByLabel('Reason for freeze',{exact:true}).fill('Second break')
    fail=409;await dialog.getByRole('button',{name:'Review freeze',exact:true}).click()
    await dialog.getByRole('alert').waitFor()
    assert.equal(applies,1);assert.equal(await dialog.getByRole('button',{name:'Review freeze',exact:true}).isDisabled(),true)
    fail=0;await dialog.getByRole('button',{name:'Reload subscription',exact:true}).click()
    await dialog.getByRole('button',{name:'Review freeze',exact:true}).waitFor({state:'visible'})
    assert.equal(await dialog.getByLabel('Reason for freeze',{exact:true}).inputValue(),'Second break','Failed save keeps draft')
    assert.deepEqual(errors,[])
    await page.close()
    console.log(`PASS ${width}px actual account panel: delayed skeleton, card menu, styled dialog, date review, edit invalidation, confirm, saved return/snowflake, reload and stale-edit recovery; mocked transport only`)
  }
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}rmSync(dir,{recursive:true,force:true})})