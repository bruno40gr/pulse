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
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react'; import {createRoot} from 'react-dom/client'; import Setup from ${JSON.stringify(join(root, 'beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx'))}; import {createDemoSetup} from ${JSON.stringify(join(root, 'beta-source/lib/odeon-demo-setup.ts'))}; import {upgradeSampleRoomCapacities} from ${JSON.stringify(join(root, 'beta-source/lib/owner-room-capacities.ts'))}; const data=createDemoSetup(); delete data.ownerRoomCapacityReview; data.locations[0].rooms.forEach(r=>{if(['Kids n Keys','Performance Room','Control Room'].includes(r.name))r.capacity='1'}); const updated=upgradeSampleRoomCapacities(data,true); createRoot(document.getElementById('root')!).render(<Setup demo configuredData={updated}/>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'next-fixtures', setup(build) {
    build.onResolve({ filter: /^next\/(link|image|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path==='next/navigation' ? `export const usePathname=()=>'/odeon-demo/school-setup'; export const useRouter=()=>({push(){},replace(){}}); export const useSearchParams=()=>new URLSearchParams();` : args.path==='next/image' ? `import React from 'react'; export default function Image({unoptimized,fill,priority,...props}) {return React.createElement('img',props)}` : `import React from 'react'; export default function Link({children,...props}) {return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root }))
  } }] })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server=createServer((req,res)=>{const file={'/':'index.html','/app.js':'app.js','/app.css':'app.css'}[req.url];if(!file){res.writeHead(404).end();return}res.setHeader('content-type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(readFileSync(join(dir,file)))})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`
  browser=await chromium.launch({headless:true,...(process.env.PULSE_BROWSER_EXECUTABLE?{executablePath:process.env.PULSE_BROWSER_EXECUTABLE}:{})})
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:960}}),errors=[],writes=[]
    page.setDefaultTimeout(10000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>{const req=route.request();if(req.method()!=='GET')writes.push(req.url());if(new URL(req.url()).origin!==origin)return route.abort();return route.continue()})
    await page.goto(origin)
    if(width===390) await page.getByRole('button',{name:'Open menu'}).click()
    await page.getByRole('button',{name:'Locations & rooms',exact:true}).click()
    const expected={'Performance Room':'30','Recording Studio':'6','Control Room':'4','Kids n Keys':'10','Green Day':'6','Maroon 5':'6','Rolling Stones':'6','Pink Floyd':'6'}
    for(const [name,capacity]of Object.entries(expected)) {
      const row=page.getByRole('row').filter({has:page.getByText(name,{exact:true})});await row.waitFor();assert.equal(await row.getByRole('cell').nth(1).innerText(),capacity)
    }
    await page.getByRole('button',{name:'Edit Headliner Music Academy'}).click()
    assert.equal(await page.getByLabel('Capacity',{exact:true}).nth(4).inputValue(),'10')
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
    console.log(`PASS: ${width}px actual onboarding room table and editable capacity show retrofitted owner values; no writes/runtime errors`)
    await page.close()
  }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}rmSync(dir,{recursive:true,force:true})})
