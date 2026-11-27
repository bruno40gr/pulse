/* eslint-disable @typescript-eslint/no-require-imports -- Offline hook event contracts, no router mutation. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const vm = require('node:vm')
const path = require('node:path')

function harness(dirty, sections = false, supported = true) {
  const listeners = new Map()
  const target = prefix => ({ addEventListener: (name, fn) => listeners.set(prefix + name, fn), removeEventListener: name => listeners.delete(prefix + name) })
  let prompts = 0, cleanup
  const window = { ...target('window:'), location: { href: 'https://example.test/setup?section=services' }, confirm: () => { prompts++; return false }, ...(supported ? { navigation: target('navigation:') } : {}) }
  const loaded = { exports: {} }
  const source = fs.readFileSync(path.resolve(__dirname, '../../lib/use-school-navigation-guard.ts'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module: loaded, exports: loaded.exports, URL, window, document: target('document:'),
    require: name => { assert.equal(name, 'react'); return { useRef: current => ({ current }), useEffect: effect => { cleanup = effect() } } },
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