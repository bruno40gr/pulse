/* eslint-disable @typescript-eslint/no-require-imports -- Execute the real route with isolated worker and database stubs. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
function load(file, dependencies = {}, store = '1') {
  const loaded = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new vm.Script(code).runInNewContext({ module: loaded, exports: loaded.exports, Buffer, URL, URLSearchParams, Date, console: { warn() {} }, process: { env: { CONVERSATION_EMAIL_STORE: store } }, require(id) {
    if (id.startsWith('node:')) return require(id)
    assert.ok(id in dependencies, `Unexpected dependency ${id}`)
    return dependencies[id]
  } })
  return loaded.exports
}
const permission = { PERMISSIONS: { communicationsRead: 'communications.read' } }

function route(options = {}) {
  const calls = []
  const result = load('app/api/conversations/email/sync/route.ts', {
    'next/server': { NextResponse: Response }, '@/lib/permissions': permission,
    '@/lib/supabase/crm-admin': { crmSupabaseAdmin: { from: () => { const q = { select: () => q, eq: () => q, limit: async () => ({ data: options.noMailbox ? [] : [{ id: 'box' }], error: null }) }; return q } } },
    '@/lib/demo-environment': { demoEnvironmentActive: () => !!options.demo },
    '@/lib/tenant-request': { authorizeTenantRequest: async () => options.access || { ok: true, tenantId: 'tenant', context: { membershipId: 'member' } } },
    '@/lib/gmail/conversation-worker': { runConversationEmailJob: async deadline => { calls.push(deadline); if (options.throws) throw new Error('queue unavailable'); return options.steps?.[calls.length - 1] || { idle: true } } },
  }, options.store === undefined ? '1' : options.store)
  return { post: () => result.POST(new Request('https://app.example/api/conversations/email/sync?tenant=tenant', { method: 'POST' })), calls }
}

test('sync runs the scheduled worker now and stops when no job is waiting', async () => {
  const { post, calls } = route({ steps: [{ processed: 7, complete: false }, { processed: 3, complete: true }, { idle: true }] })
  const response = await post()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { stored: 10, idle: true })
  assert.equal(calls.length, 3)
})

test('sync keeps each worker claim inside the request budget', async () => {
  const { post, calls } = route({ steps: [{ processed: 1, complete: false }] })
  await post()
  const budget = calls[0] - Date.now()
  assert.ok(budget > 0 && budget <= 20000, 'each claim is bounded by the remaining request budget')
})

test('sync requires a signed-in member of the tenant', async () => {
  const denied = route({ access: { ok: false, status: 403, error: 'Sign in to read email.' } })
  assert.equal((await denied.post()).status, 403)
  assert.equal(denied.calls.length, 0)
  const anonymous = route({ access: { ok: true } })
  assert.equal((await anonymous.post()).status, 403)
  assert.equal(anonymous.calls.length, 0)
})

test('sync is unavailable in the demo and when the saved store is off', async () => {
  const demo = route({ demo: true })
  assert.equal((await demo.post()).status, 403)
  assert.equal(demo.calls.length, 0)
  const legacy = route({ store: '0' })
  assert.deepEqual(await (await legacy.post()).json(), { stored: 0, idle: true })
  assert.equal(legacy.calls.length, 0)
})

test('sync reports a queue outage without claiming success', async () => {
  const { post } = route({ throws: true })
  const response = await post()
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error, 'Email sync is unavailable. Try again shortly.')
})

test('a tenant without a connected mailbox does not start the shared worker', async () => {
  const { post, calls } = route({ noMailbox: true })
  assert.deepEqual(await (await post()).json(), { stored: 0, idle: true })
  assert.equal(calls.length, 0)
})

test('a throttled provider batch ends the request instead of spending the whole budget', async () => {
  const { post, calls } = route({ steps: [{ processed: 4, complete: false }, { delayed: true }, { processed: 9, complete: false }] })
  const response = await post()
  assert.deepEqual(await response.json(), { stored: 4, idle: false })
  assert.equal(calls.length, 2)
})

test('Sync now sits in the page header beside the messaging actions, not in the table toolbar', () => {
  const source = fs.readFileSync(path.join(root, 'components/inbox/Conversations.tsx'), 'utf8')
  assert.match(source, /right=\{!openBroadcast && location\.view === 'contacts' \? <div role="group" aria-label="Communications actions"[\s\S]{0,400}\{channelFilter === 'email' && <Button type="button" variant="secondary" size="md" disabled=\{emailSyncing\} onClick=\{\(\) => void syncEmail\(\)\}>\{emailSyncing \? 'Syncing…' : 'Sync now'\}<\/Button>\}[\s\S]{0,200}<MessageActions/)
  const toolbar = source.slice(source.indexOf('displayToolbar='), source.indexOf('getRowKey='))
  assert.ok(!toolbar.includes('syncEmail'), 'the table toolbar keeps only the channel toggles')
})
