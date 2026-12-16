/* eslint-disable @typescript-eslint/no-require-imports -- Offline component-effect execution. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function mount(profileType = 'contact') {
  const effects = [], states = [], requests = []
  const exports = {}
  const source = fs.readFileSync(path.resolve(__dirname, '../../components/inbox/ConversationProfilePanel.tsx'), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(code, { exports, URLSearchParams, AbortController,
    fetch(url, options) {
      return new Promise(resolve => requests.push({ url, signal: options.signal, resolve }))
    },
    require(id) {
      if (id === 'react') return {
        useEffect: effect => effects.push(effect), useRef: value => ({ current: value }),
        useState(value) { const index = states.length; states.push(value); return [value, next => { states[index] = next }] },
      }
      if (id === 'react/jsx-runtime') return require(id)
      if (id === 'next/navigation') return { useRouter: () => ({}) }
      if (id === '@/lib/useMediaQuery') return { useIsMobile: () => false }
      if (id === '@/lib/useMobilePanelHistory') return { useMobilePanelHistory: () => ({}) }
      if (id.endsWith('ConversationComposeContext')) return { ConversationComposeContext: { Provider: 'provider' } }
      if (id === '@/components/ui') return { SlidePanel: 'dialog', Notice: 'notice', Button: 'button' }
      if (id.endsWith('ProfilePanelSkeleton')) return { ProfilePanelSkeleton: 'skeleton' }
      return {}
    },
  })
  exports.default({ person: { id: 'person:test', profileId: 'test', profileType }, tenantId: 'school', onClose() {}, onCompose() {} })
  const unmount = effects[0]()
  return { states, requests, unmount }
}
const settle = () => new Promise(resolve => setImmediate(resolve))
const profile = { id: 'test', tenant_id: 'school', first_name: 'Test' }
const response = (data, ok = true) => ({ ok, json: async () => data, headers: new Headers({ 'X-Contacts-Can-Edit': 'true', 'X-Contacts-Can-Read-Notes': 'true', 'X-Contacts-Can-Edit-Notes': 'false' }) })

for (const first of [0, 1]) test(`contact profile starts both requests together and waits for dependency ${1 - first}`, async () => {
  const { states, requests } = mount()
  assert.equal(requests.length, 2, 'Roster must start before profile resolves')
  assert.equal(requests[0].url, '/api/contacts/test?tenant=school')
  assert.equal(requests[1].url, '/api/contacts?tenant=school')
  requests[first].resolve(response(first === 0 ? profile : [profile]))
  await settle()
  assert.equal(states[0], null, 'Never publish a partially hydrated contact')
  requests[1 - first].resolve(response(first === 0 ? [profile] : profile))
  await settle()
  assert.equal(states[0].id, 'test')
  assert.equal(states[2].length, 1)
  assert.equal(states[3].edit, true)
  assert.equal(states[3].editNotes, false)
})

test('failed roster keeps the profile unavailable and permissions denied', async () => {
  const { states, requests } = mount()
  requests[0].resolve(response(profile))
  requests[1].resolve(response({ error: 'Forbidden' }, false))
  await settle()
  assert.equal(states[0], null)
  assert.equal(states[3].edit, false)
  assert.match(states[5], /permissions and family/)
})

test('unmount aborts both reads and ignores late results', async () => {
  const { states, requests, unmount } = mount()
  unmount()
  assert.ok(requests.every(request => request.signal.aborted))
  requests[0].resolve(response(profile))
  requests[1].resolve(response([profile]))
  await settle()
  assert.equal(states[0], null)
  assert.equal(states[5], '')
})

test('lead profiles do not load the contact roster', async () => {
  const { states, requests } = mount('lead')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/api/leads/test?tenant=school')
  requests[0].resolve(response(profile))
  await settle()
  assert.equal(states[1].id, 'test')
})