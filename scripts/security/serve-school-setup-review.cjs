/* eslint-disable @typescript-eslint/no-require-imports -- Local owner review, isolated fictional settings only. */
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { createServer } = require('node:http')
const esbuild = require(process.env.PULSE_ESBUILD_MODULE || 'esbuild')
const root = resolve(__dirname, '../..')
const dir = mkdtempSync(join(tmpdir(), 'odeon-school-review-'))
const tenant = '00000000-0000-0000-0000-000000000001'
let server
let state = { revision: 1, setup: {
  school: [{ id: 'school', values: { name: 'Review school — test data', timezone: 'America/Los_Angeles', level1: 'Foundation', level2: 'Developing', level3: 'Advanced' } }],
  services: [{ id: 'piano', values: { name: 'Piano — example program', durations: '30, 60', formats: '["private","semi"]', levelIds: '["level1","level2","level3"]', scheduling: '["Recurring appointments"]', planIds: '[]' }, curriculum: {} }],
  locations: [], teachers: [], policies: [], plans: [],
} }
const instructors = [{ id: '10000000-0000-0000-0000-000000000001', name: 'Example teacher' }]
async function main() {
  writeFileSync(join(dir, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import Host from ${JSON.stringify(join(root, 'components/calendar/ConnectedSchoolOnboarding.tsx'))};createRoot(document.getElementById('root')).render(<><aside style={{padding:16,background:'#fff5cf',color:'#202020'}}>LOCAL REVIEW · TEST DATA ONLY. Try editing a program, save its changes, then choose Save to school account and reload. Saves stay in this review server’s memory until it stops. This is not your real school account. Nothing is sent to production.</aside><Host/></>);`)
  await esbuild.build({ entryPoints: [join(dir, 'entry.tsx')], outfile: join(dir, 'app.js'), bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' }, tsconfig: join(root, 'tsconfig.json'), nodePaths: [join(root, 'node_modules')], logLevel: 'silent', plugins: [{ name: 'review-next', setup(build) {
    build.onResolve({ filter: /^next\/(link|image|navigation)$/ }, args => ({ path: args.path, namespace: 'review' }))
    build.onLoad({ filter: /.*/, namespace: 'review' }, args => ({ contents: args.path === 'next/navigation' ? `export const usePathname=()=>'/';export const useRouter=()=>({push(){},replace(){}});export const useSearchParams=()=>new URLSearchParams(location.search);` : args.path === 'next/image' ? `import React from 'react';export default function Image({unoptimized,fill,priority,...props}){return React.createElement('img',props)}` : `import React from 'react';export default function Link({children,...props}){return React.createElement('a',props,children)}`, loader: 'jsx', resolveDir: root }))
    build.onResolve({ filter: /^@\/lib\/tenant$/ }, () => ({ path: 'tenant', namespace: 'review-tenant' }))
    build.onLoad({ filter: /.*/, namespace: 'review-tenant' }, () => ({ contents: `export const getActiveTenantId=()=>${JSON.stringify(tenant)};` }))
  } }] })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>School setup review — test data</title><link rel="stylesheet" href="/app.css"><style>body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/api/academy/operational-onboarding' && url.searchParams.get('tenant') === tenant) {
      res.setHeader('Content-Type', 'application/json')
      if (req.method === 'GET') return res.end(JSON.stringify({ ...state, instructors }))
      if (req.method === 'PUT') {
        try {
          let raw = ''
          for await (const chunk of req) { raw += chunk; if (raw.length > 2_000_000) throw new Error('Too large') }
          const body = JSON.parse(raw)
          if (body.revision !== state.revision) { res.statusCode = 409; return res.end(JSON.stringify({ error: 'Review settings changed. Reload before saving again.' })) }
          if (!body.setup || typeof body.setup !== 'object' || Array.isArray(body.setup)) throw new Error('Invalid settings')
          state = { revision: state.revision + 1, setup: body.setup }
          return res.end(JSON.stringify({ revision: state.revision }))
        } catch { res.statusCode = 400; return res.end(JSON.stringify({ error: 'Review settings could not be saved.' })) }
      }
    }
    if (req.method !== 'GET') return res.writeHead(405).end()
    const file = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css' }[url.pathname]
    if (!file) return res.writeHead(404).end()
    res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(readFileSync(join(dir, file)))
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(Number(process.env.PULSE_REVIEW_PORT || 3295), '127.0.0.1', resolve) })
  console.log(`School setup review: http://127.0.0.1:${server.address().port}/?section=services — fictional data, memory-only saves`)
}
function stop() { server?.close(); rmSync(dir, { recursive: true, force: true }); process.exit() }
process.on('SIGTERM', stop); process.on('SIGINT', stop)
main().catch(error => { console.error(error); rmSync(dir, { recursive: true, force: true }); process.exitCode = 1 })