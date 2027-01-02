/* eslint-disable @typescript-eslint/no-require-imports -- Deterministic polling with fake timers, no browser/network. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const moduleRef = { exports: {} }
const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../lib/conversation-email-refresh.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const pollingModule = { exports: {} }
new vm.Script(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../lib/visible-polling.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText).runInNewContext({ module: pollingModule, exports: pollingModule.exports })
new vm.Script(code).runInNewContext({ module: moduleRef, exports: moduleRef.exports, require: name => { assert.equal(name, './visible-polling'); return pollingModule.exports } })
const { startStoredEmailRefresh } = moduleRef.exports
const settle = () => new Promise(resolve => setImmediate(resolve))
function polling(load, visible = () => true) {
  let tick, cancelled = false, scheduled = 0
  const handle = startStoredEmailRefresh({
    load,
    visible,
    schedule(callback) {
      scheduled += 1
      tick = callback
      return () => { cancelled = true }
    },
  })
  return { refresh: handle.refresh, stop: handle.stop, cancelled: () => cancelled, scheduled: () => scheduled, tick: () => tick?.() }
}

test('stored detail loads once quietly without overlapping requests or a timer', async () => {
  const calls = []
  let finish
  const p = polling(quiet => { calls.push(quiet); return new Promise(resolve => { finish = resolve }) })
  p.refresh(); p.refresh()
  assert.equal(calls.length, 1)
  finish(true); await settle()
  p.refresh()
  assert.deepEqual(calls, [false, true])
  p.stop(); finish(true); await settle(); p.refresh()
  assert.equal(calls.length, 2)
  assert.equal(p.cancelled(), false)
  assert.equal(p.scheduled(), 0)
})

test('legacy detail never polls Gmail after the initial load', async () => {
  let calls = 0
  const p = polling(async () => { calls++; return false })
  await settle(); p.refresh(); await settle()
  assert.equal(calls, 1)
  p.stop()
})

test('email summaries refresh on focus and visibility without a one-minute timer', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../components/inbox/Conversations.tsx'), 'utf8')
  assert.match(source, /if \(cancelled \|\| document.visibilityState === 'hidden'\) return/)
  // A sync that finishes during an open read must still re-read once that read settles.
  assert.match(source, /if \(running\) \{ pending = true; return \}/)
  assert.match(source, /if \(pending && !cancelled\) \{ pending = false; void refresh\(\) \}/)
  assert.match(source, /if \(embedded \|\| !tenantId \|\| !mailboxId \|\| location.view !== 'contacts'\) return/)
  assert.match(source, /if \(stored \|\| Date.now\(\) - lastRefresh >= 300000\) void refresh\(\)/)
  assert.doesNotMatch(source, /setInterval/)
  assert.match(source, /document.addEventListener\('visibilitychange', refreshWhenVisible\)/)
  assert.match(source, /window.addEventListener\('focus', refreshWhenVisible\)/)
})

test('hidden documents pause reads and resume when visible', async () => {
  let visible = false, calls = 0
  const p = polling(async () => { calls++; return true }, () => visible)
  await settle(); p.refresh(); assert.equal(calls, 0)
  visible = true; p.refresh(); await settle(); assert.equal(calls, 1)
  visible = false; p.refresh(); assert.equal(calls, 1)
  p.stop()
})

test('a temporary stored read error preserves refresh and retries on the next action', async () => {
  let calls = 0
  const p = polling(async () => { calls++; if (calls === 2) throw Error('temporary'); return true })
  await settle(); p.refresh(); await settle(); p.refresh(); await settle()
  assert.equal(calls, 3)
  p.stop()
})

test('history freshness feedback distinguishes stale updates from import progress and reconnect', () => {
  const loaded = { exports: {} }
  const output = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../lib/conversation-email-status.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  new vm.Script(output).runInNewContext({ module: loaded, exports: loaded.exports })
  const status = loaded.exports.conversationEmailStatus
  assert.equal(status('complete'), '')
  assert.equal(status(''), '')
  assert.match(status('stale'), /updates are behind/)
  assert.match(status('pending'), /Importing/)
  assert.match(status('reconnect'), /Reconnect/)
  assert.match(status('delayed'), /delayed/)
})