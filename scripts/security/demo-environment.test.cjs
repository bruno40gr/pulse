/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic tests only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const route = 'app/api/academy/workspace/route.ts'
const DEMO_HOST = 'demo-database.example'

function setup(env = {}, tenantId = HEAD) {
  const h = createHarness()
  h.setScenario({
    env: { NEXT_PUBLIC_SUPABASE_URL: `https://${DEMO_HOST}`, ...env },
    actor: { personId: 'demo-person', displayName: 'Demo', access: { kind: 'demo', tenantId } },
    fixtures: { tenants: [{ id: tenantId, name: 'Demo school', is_demo: true }], academy_workspaces: [] },
  })
  return h
}

const get = h => h.load(route).GET(new Request('http://synthetic.invalid/api/academy/workspace'))

test('a demo session stays blocked when the deployment is not the demo environment', async () => {
  assert.equal((await get(setup())).status, 403)
  assert.equal((await get(setup({ DEMO_ENVIRONMENT: '1' }))).status, 403)
  assert.equal((await get(setup({ DEMO_SUPABASE_HOST: DEMO_HOST }))).status, 403)
  const mismatch = setup({ DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: 'production.example' })
  assert.equal((await get(mismatch)).status, 403)
})

test('the demo deployment serves the demo school workspace', async () => {
  const h = setup({ DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: DEMO_HOST })
  const response = await get(h)
  assert.equal(response.status, 200)
})

test('the environment check needs both the flag and a matching database host', () => {
  const { demoEnvironmentActive } = createHarness().load('lib/demo-environment.ts')
  const base = { NEXT_PUBLIC_SUPABASE_URL: 'https://demo-database.example' }
  assert.equal(demoEnvironmentActive({ ...base, DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: DEMO_HOST }), true)
  assert.equal(demoEnvironmentActive({ ...base, DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: ' DEMO-DATABASE.example ' }), true)
  assert.equal(demoEnvironmentActive({ ...base, DEMO_ENVIRONMENT: '1' }), false)
  assert.equal(demoEnvironmentActive({ ...base, DEMO_SUPABASE_HOST: DEMO_HOST }), false)
  assert.equal(demoEnvironmentActive({ ...base, DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: 'production.example' }), false)
  assert.equal(demoEnvironmentActive({ DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: DEMO_HOST }), false)
})
