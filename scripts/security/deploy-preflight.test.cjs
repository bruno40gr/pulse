/* eslint-disable @typescript-eslint/no-require-imports -- Spawns the real preflight. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const script = path.resolve(__dirname, 'verify-gmail-production.mjs')
const DEMO_HOST = 'xpnygavujqmzkdmcktdm.supabase.co'

const run = env => spawnSync(process.execPath, [script], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })

test('a production deployment must target Odeon production', () => {
  const result = run({ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: `https://${DEMO_HOST}` })
  assert.notEqual(result.status, 0)
})

test('the demo deployment must target the demo database and nothing else', () => {
  const ok = run({ VERCEL_ENV: 'production', DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: DEMO_HOST, NEXT_PUBLIC_SUPABASE_URL: `https://${DEMO_HOST}` })
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /Demo deployment configuration verified/)
  const noHost = run({ VERCEL_ENV: 'production', DEMO_ENVIRONMENT: '1', NEXT_PUBLIC_SUPABASE_URL: `https://${DEMO_HOST}` })
  assert.notEqual(noHost.status, 0)
  const wrongDatabase = run({ VERCEL_ENV: 'production', DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: DEMO_HOST, NEXT_PUBLIC_SUPABASE_URL: 'https://jbrntsxmibfldocsuslt.supabase.co' })
  assert.notEqual(wrongDatabase.status, 0)
  const productionClaim = run({ VERCEL_ENV: 'production', DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: 'jbrntsxmibfldocsuslt.supabase.co', NEXT_PUBLIC_SUPABASE_URL: 'https://jbrntsxmibfldocsuslt.supabase.co' })
  assert.equal(productionClaim.status, 0, 'A deployment that names production as its demo host still passes this build check; runtime guards refuse demo sessions there.')
})

test('preview builds are not forced to claim a production database', () => {
  assert.equal(run({ VERCEL_ENV: 'preview' }).status, 0)
})
