/* eslint-disable @typescript-eslint/no-require-imports -- Offline hook event contracts, no router mutation. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const vm = require('node:vm')
const path = require('node:path')

function harness(dirty, sections = false, supported = true, accepted = false) {
  const listeners = new Map()
  const target = prefix => ({ addEventListener: (name, fn) => listeners.set(prefix + name, fn), removeEventListener: name => listeners.delete(prefix + name) })
  let prompts = 0, cleanup
  const window = { ...target('window:'), location: { href: 'https://example.test/setup?section=services' }, confirm: () => { prompts++; return accepted }, ...(supported ? { navigation: target('navigation:') } : {}) }
  const loaded = { exports: {} }
  const source = fs.readFileSync(path.resolve(__dirname, '../../lib/use-school-navigation-guard.ts'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module: loaded, exports: loaded.exports, URL, window, document: target('document:'),
    require: name => { if (name === './school-navigation') return { schoolNavigationEvent: 'pulse:school-navigation-request' }; assert.equal(name, 'react'); return { useRef: current => ({ current }), useEffect: effect => { cleanup = effect() } } },
  })
  loaded.exports.useSchoolNavigationGuard(dirty, sections)
  return { listeners, prompts: () => prompts, cleanup, fire(name, extra = {}) {
    const event = { prevented: false, button: 0, preventDefault() { this.prevented = true }, stopImmediatePropagation() {}, ...extra }
    listeners.get(name)?.(event)
    return event
  } }
}

test('dirty links, unload and cancellable traversal are blocked; listeners are removed', () => {
  const h = harness(true)
  assert.equal(h.fire('window:beforeunload').prevented, true)
  const link = { href: 'https://example.test/outside', getAttribute: () => '/outside' }
  assert.equal(h.fire('document:click', { target: { closest: () => link } }).prevented, true)
  assert.equal(h.fire('navigation:navigate', { navigationType: 'traverse', cancelable: true, destination: { url: link.href } }).prevented, true)
  assert.equal(h.prompts(), 2)
  h.cleanup(); assert.equal(h.listeners.size, 0)
})

test('clean navigation and explicitly allowed section changes do not prompt', () => {
  for (const dirty of [false, true]) {
    const h = harness(dirty, true)
    assert.equal(h.fire('navigation:navigate', { navigationType: 'traverse', cancelable: true, destination: { url: 'https://example.test/setup?section=teachers' } }).prevented, false)
    assert.equal(h.prompts(), 0)
    h.cleanup()
  }
})

test('unsupported browsers retain link/unload guards; noncancellable traversal is not claimed guarded', () => {
  const fallback = harness(true, false, false)
  assert.equal(fallback.listeners.has('navigation:navigate'), false)
  assert.equal(fallback.fire('window:beforeunload').prevented, true)
  fallback.cleanup()
  const h = harness(true)
  assert.equal(h.fire('navigation:navigate', { navigationType: 'traverse', cancelable: false }).prevented, false)
  assert.equal(h.prompts(), 0)
  h.cleanup()
})

test('programmatic exit can be cancelled before side effects, accepted or clean without browser Navigation API', () => {
  for (const [dirty, accepted, prevented, prompts] of [[true, false, true, 1], [true, true, false, 1], [false, false, false, 0]]) {
    const h = harness(dirty, true, false, accepted)
    assert.equal(h.fire('window:pulse:school-navigation-request').prevented, prevented)
    assert.equal(h.prompts(), prompts)
    h.cleanup(); assert.equal(h.listeners.size, 0)
  }
})

test('navigation request reports cancellation and permits exits with no mounted guard', () => {
  const target = new EventTarget(), loaded = { exports: {} }
  const source = fs.readFileSync(path.resolve(__dirname, '../../lib/school-navigation.ts'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { module: loaded, exports: loaded.exports, window: target, Event })
  assert.equal(loaded.exports.requestSchoolNavigation(), true)
  const cancel = event => event.preventDefault()
  target.addEventListener(loaded.exports.schoolNavigationEvent, cancel)
  assert.equal(loaded.exports.requestSchoolNavigation(), false)
  target.removeEventListener(loaded.exports.schoolNavigationEvent, cancel)
  assert.equal(loaded.exports.requestSchoolNavigation(), true)
})

test('both logout controls ask before identity, storage, network and routing side effects', async () => {
  for (const file of ['components/layout/LogoutButton.tsx', 'beta-source/components/layout/LogoutButton.tsx']) {
    const source = fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')
    const callback = source.slice(source.indexOf('  const handleLogout ='), source.indexOf('\n  return ('))
    for (const accepted of [false, true]) {
      const effects = []
      const context = { loading: false, requestSchoolNavigation: () => accepted, setLoading: value => effects.push(['loading', value]), clearIdentity: () => effects.push(['identity']), fetch: async () => effects.push(['fetch']), window: { localStorage: { removeItem: () => effects.push(['storage']) } }, onLogout: () => effects.push(['callback']), router: { replace: () => effects.push(['replace']), refresh: () => effects.push(['refresh']) } }
      vm.runInNewContext(ts.transpileModule(callback + '\nglobalThis.run = handleLogout', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, context)
      await context.run()
      assert.deepEqual(effects.map(([name]) => name), accepted ? ['loading', 'identity', 'fetch', 'storage', 'callback', 'replace', 'refresh'] : [], file)
    }
  }
})