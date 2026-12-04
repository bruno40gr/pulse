/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic tests only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const route = 'app/api/academy/workspace/route.ts'
const DEMO_HOST = 'demo-database.example'

function setup(env = {}, tenantId = HEAD, membership = true) {
  const h = createHarness()
  h.setScenario({
    env: { NEXT_PUBLIC_SUPABASE_URL: `https://${DEMO_HOST}`, ...env },
    actor: { personId: 'demo-person', displayName: 'Demo', access: { kind: 'demo', tenantId } },
    fixtures: {
      tenants: [{ id: tenantId, name: 'Demo school', is_demo: true }],
      academy_workspaces: [],
      ...(membership ? {
        tenant_memberships: [{ id: 'm', tenant_id: tenantId, person_id: 'demo-person', role_id: 'r', status: 'active', legacy_access_enabled: true }],
        roles: [{ id: 'r', tenant_id: tenantId, key: 'owner' }],
        permissions: [{ id: 'staff.read', key: 'staff.read' }],
        role_permissions: [{ role_id: 'r', permission_id: 'staff.read' }],
      } : {}),
    },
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

test('the demo deployment signs the visitor in as the fictional school staff', () => {
  const fs = require('node:fs')
  const source = fs.readFileSync('app/api/access/demo/route.ts', 'utf8')
  assert.match(source, /demoEnvironmentActive\(\) \? \{ demoTenantId: tenant.id \} : \{ access: \{ kind: 'demo' as const, tenantId: tenant.id \} \}/)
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

test('the demo deployment never calls Gmail, Twilio or campaign sending', async () => {
  const demoEnv = { DEMO_ENVIRONMENT: '1', DEMO_SUPABASE_HOST: DEMO_HOST }
  const cases = [
    ['app/api/communications/email/route.ts', 'http://synthetic.invalid/api/communications/email'],
    ['app/api/communications/email-group/route.ts', 'http://synthetic.invalid/api/communications/email-group'],
    ['app/api/gmail/connect/route.ts', 'http://synthetic.invalid/api/gmail/connect'],
    ['app/api/calls/route.ts', 'http://synthetic.invalid/api/calls'],
    ['app/api/inbox/reply/route.ts', 'http://synthetic.invalid/api/inbox/reply'],
    ['app/api/twilio-config/route.ts', 'http://synthetic.invalid/api/twilio-config'],
    ['app/api/campaigns/[id]/send/route.ts', 'http://synthetic.invalid/api/campaigns/c1/send'],
  ]
  for (const [file, url] of cases) {
    const h = setup(demoEnv)
    const response = await h.load(file).POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), { params: Promise.resolve({ id: 'c1' }) })
    assert.equal(response.status, 403, file)
    assert.match((await response.json()).error, /demo/i, file)
    assert.equal(h.getWrites().length, 0, file)
  }
})
