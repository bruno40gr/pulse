/* eslint-disable @typescript-eslint/no-require-imports -- Deterministic browser timer harness. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function harness() {
  let now = 0, next = 0
  const timers = new Map(), listeners = { window: new Map(), document: new Map() }
  const target = name => ({
    addEventListener: (type, fn) => listeners[name].set(type, fn),
    removeEventListener: type => listeners[name].delete(type),
  })
  const window = { ...target('window'), setTimeout: (fn, ms) => { const id = ++next; timers.set(id, { at: now + ms, fn }); return id }, clearTimeout: id => timers.delete(id) }
  const document = { ...target('document'), visibilityState: 'visible' }
  const loaded = { exports: {} }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../lib/visible-polling.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { module: loaded, exports: loaded.exports, window, document, Date: { now: () => now }, AbortController })
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
  return {
    start: loaded.exports.startVisiblePolling, timers, listeners, settle,
    async advance(ms) {
      const end = now + ms
      while (true) {
        const entry = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!entry) break
        now = entry[1].at; timers.delete(entry[0]); entry[1].fn(); await settle()
      }
      now = end; await settle()
    },
    async visibility(value) { document.visibilityState = value; listeners.document.get('visibilitychange')?.(); await settle() },
    async focus() { listeners.window.get('focus')?.(); await settle() },
  }
}

test('badges load once and refresh on focus or visibility, not on a timer', async () => {
  const h = harness(); let calls = 0
  const p = h.start(async () => { calls++ }); await h.settle()
  assert.equal(calls, 1)
  await h.advance(600_000); assert.equal(calls, 1, 'An idle dashboard installs no recurring timer')
  await h.focus(); assert.equal(calls, 2)
  await h.visibility('hidden'); await h.advance(600_000); assert.equal(calls, 2)
  await h.visibility('visible'); assert.equal(calls, 3)
  p.stop(); assert.equal(h.timers.size, 0)
})
test('hidden tabs make no requests and resume once when visible; focus is throttled', async () => {
  const h = harness(); let calls = 0
  const p = h.start(async () => { calls++ }); await h.settle()
  await h.focus(); await h.focus(); assert.equal(calls, 1)
  await h.visibility('hidden'); await h.advance(600_000); assert.equal(calls, 1)
  p.refresh(); await h.settle(); assert.equal(calls, 1)
  await h.visibility('visible'); assert.equal(calls, 2)
  await h.focus(); assert.equal(calls, 2)
  p.stop(); assert.equal(h.listeners.window.size + h.listeners.document.size, 0)
})
test('actions during a request coalesce into one non-overlapping refresh', async () => {
  const h = harness(); let calls = 0, finish
  const p = h.start(() => { calls++; return new Promise(resolve => { finish = resolve }) })
  p.refresh(); p.refresh(); p.refresh(); await h.advance(5000); assert.equal(calls, 1)
  finish(); await h.settle(); assert.equal(calls, 2)
  finish(); await h.settle(); assert.equal(calls, 2)
  p.refresh(); assert.equal(calls, 3)
  p.stop(); finish(); await h.settle(); assert.equal(h.timers.size, 0)
})
test('timeouts abort requests; recovery waits for focus or an action instead of a tight loop', async () => {
  const h = harness(); let signal, calls = 0
  const p = h.start(s => { signal = s; calls++; return new Promise((resolve, reject) => s.addEventListener('abort', () => reject(new Error('aborted')))) })
  await h.advance(10_000); assert.equal(signal.aborted, true); assert.equal(calls, 1)
  await h.advance(60_000); assert.equal(calls, 1, 'A failed request does not retry on a timer')
  await h.focus(); assert.equal(calls, 2)
  p.stop(); await h.settle(); assert.equal(h.timers.size, 0)
})
test('sidebar retains event-driven badges and does not install five-second timers', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../app/dashboard/layout.tsx'), 'utf8')
  assert.equal((source.match(/startVisiblePolling\(async signal/g) || []).length, 2)
  assert.doesNotMatch(source, /setInterval\(loadCount, 5000\)/)
  assert.match(source, /window.addEventListener\(LEAD_COUNT_EVENT, handleCountChange\)/)
  assert.doesNotMatch(source, /window.addEventListener\('focus', handleCountChange\)/)
  assert.match(source, /window.addEventListener\(CONVERSATION_COUNT_EVENT, handleCountChange\)/)
  assert.match(source, /setConversationCount\(\(current\) => Math.max\(0, current \+ delta\)\)/)
})

test('notifications reuse visible single-flight polling for timer and action refreshes', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../components/notifications/NotificationBell.tsx'), 'utf8')
  assert.match(source, /startVisiblePolling\(load\)/)
  assert.match(source, /\{ signal, cache: 'no-store' \}/)
  assert.match(source, /signal.aborted/)
  assert.match(source, /poller.stop\(\)/)
  assert.doesNotMatch(source, /setInterval|await load\(\)|void load\(\)/)
  // Open, dismiss, mark-read, and explicit retry all reuse the same poller.
  assert.equal((source.match(/pollerRef.current\?\.refresh\(\)/g) || []).length, 4)
})

test('Leads only loads the requested tab, retaining cache and manual refresh behavior', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../components/leads/LeadsView.tsx'), 'utf8')
  assert.doesNotMatch(source, /prefetchedTabsRef|prefetchParams|prefetchCacheGeneration/)
  assert.match(source, /if \(cacheIsFresh && !options.force\) return/)
  assert.match(source, /params.set\('intake_type', requestedTab\)/)
  assert.match(source, /params.set\('include_counts', '0'\)/)
  assert.match(source, /summary_only: '1'/)
  assert.match(source, /\[tenantId, statusFilter, summaryRevision, request\]/)
  assert.match(source, /request\(`\/api\/leads\?\$\{params\}`/)
  assert.match(source, /leadListCacheRef.current.clear\(\)/)
})