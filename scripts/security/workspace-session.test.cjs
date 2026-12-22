/* eslint-disable @typescript-eslint/no-require-imports -- Offline route fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const { NextResponse } = require('next/server')
const ts = require('typescript')
const fs = require('node:fs')

test('logout ends only this session and clears both local cookies', async () => {
  const sessions = new Set(['here', 'other'])
  const auth = { signOut: async ({ scope = 'global' } = {}) => {
    if (scope === 'local') sessions.delete('here')
    else sessions.clear()
    return { error: null }
  } }
  const modules = {
    'next/server': { NextResponse },
    '@/lib/access': createHarness().load('lib/access.ts'),
    '@/lib/supabase/server': { createClient: async () => ({ auth }) },
  }
  const route = {}
  const code = ts.transpileModule(fs.readFileSync('app/api/access/logout/route.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  new Function('exports', 'require', code)(route, id => modules[id])
  const response = await route.POST()
  assert.equal(response.status, 200)
  assert.deepEqual([...sessions], ['other'])
  for (const name of ['pulse_access', 'pulse_claim_prompt_dismissed']) assert.equal(response.cookies.get(name).maxAge, 0)
  auth.signOut = async () => ({ error: new Error('Offline') })
  assert.equal((await route.POST()).status, 503)
})

async function session(kind, expected) {
  const h = createHarness()
  h.setScenario({ authUser: kind === 'personal' ? { id: 'auth' } : null, fixtures: {
    tenant_memberships: [{ id: 'member', person_id: 'person', tenant_id: HEAD, auth_user_id: 'auth', status: 'active', legacy_access_enabled: true }],
  } })
  const cookie = kind === 'legacy' ? await h.load('lib/access.ts').createAccessSession({ personId: 'person', instructorId: 'teacher', displayName: 'Fixture' }) : null
  const url = new URL(expected ? 'https://synthetic.invalid/api/leads/lead' : 'https://synthetic.invalid/api/account/session')
  const req = new Request(url, expected ? { method: 'PATCH', headers: { 'X-Pulse-Workspace': expected } } : {})
  req.nextUrl = url
  req.cookies = { get: () => cookie ? { value: cookie } : undefined, getAll: () => [], set() {} }
  return h.load('middleware.ts').middleware(req)
}

for (const kind of ['personal', 'legacy']) test(`${kind}: original membership can resume, stale writes cannot`, async () => {
  const response = await session(kind)
  assert.match(response.headers.get('cache-control'), /no-store/)
  const data = await response.json()
  assert.equal(data.workspace, 'member')
  if (kind === 'legacy') assert.ok(data.expiresAt > Date.now())
  else assert.equal(data.expiresAt, null)
  assert.equal((await session(kind, 'member')).status, 200)
  for (const result of [await session(kind, 'different'), await session('expired', 'member')]) {
    assert.equal(result.status, 401)
    assert.equal(result.headers.get('X-Pulse-Session'), 'required')
  }
})
