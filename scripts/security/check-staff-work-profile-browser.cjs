/* eslint-disable @typescript-eslint/no-require-imports -- Loopback Staff editor with synthetic transport, never hosted writes. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const { chromium } = require(process.env.PULSE_PLAYWRIGHT_MODULE || 'playwright')
const root = resolve(__dirname, '../..'), dir = mkdtempSync(join(tmpdir(), 'odeon-staff-editor-'))
let server, browser
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Editor from ${JSON.stringify(join(root, 'beta-source/app/dashboard/staff/StaffWorkProfile.tsx'))};import{createSetupData}from ${JSON.stringify(join(root, 'beta-source/app/content-studio-prototype/school-setup/setup-content.ts'))};function App(){const [setup,setSetup]=useState(()=>{const saved=localStorage.getItem('staff-fixture');return saved?JSON.parse(saved):createSetupData('configured')});const[editing,setEditing]=useState(true);const record=setup.teachers[0];return editing?<Editor record={record} setup={setup} onClose={()=>setEditing(false)} onSave={next=>{const value={...setup,teachers:setup.teachers.map(item=>item.id===next.id?next:item)};localStorage.setItem('staff-fixture',JSON.stringify(value));setSetup(value);setEditing(false)}}/>:<button onClick={()=>setEditing(true)}>Reopen staff profile</button>}createRoot(document.getElementById('root')).render(<App/>);`)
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
    await page.goto(origin)
    await page.getByLabel('Teacher email', {exact:true}).fill('staff@example.test')
    await page.getByLabel('Teacher phone', {exact:true}).fill('2025550101')
    await page.getByLabel('Teacher name', {exact:true}).fill('Staff draft')
    page.once('dialog', dialog=>dialog.dismiss())
    await page.getByRole('button',{name:'Cancel',exact:true}).click()
    assert.equal(await page.getByLabel('Teacher name', {exact:true}).inputValue(),'Staff draft')
    await page.getByRole('button',{name:'Add availability',exact:true}).click()
    await page.getByLabel('Starts', {exact:true}).fill('10:00')
    await page.getByLabel('Ends', {exact:true}).fill('11:00')
    await page.getByRole('button',{name:'Save availability',exact:true}).click()
    await page.getByRole('button',{name:'Save changes',exact:true}).click()
    await page.getByRole('button',{name:'Reopen staff profile',exact:true}).waitFor()
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('staff-fixture')))
    assert.equal(saved.teachers[0].values.name,'Staff draft')
    assert.ok(saved.teachers[0].values.availabilityWeeks || saved.teachers[0].values.availability)
    await page.reload()
    assert.equal(await page.getByLabel('Teacher name',{exact:true}).inputValue(),'Staff draft')
    assert.ok(await page.getByRole('heading',{name:'Availability',exact:true}).count())
    await page.screenshot({path:`/private/tmp/odeon-staff-${width}.png`,fullPage:true})
    assert.deepEqual(errors,[])
    await page.close(); console.log(`PASS ${width}px Staff editor: existing editor, availability edit, save/reopen/reload, cancelled discard`)

  }
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => { await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } rmSync(dir, { recursive: true, force: true }) })