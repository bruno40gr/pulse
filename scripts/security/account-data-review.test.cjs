/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the real fetch boundary offline. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')

function setup(env) {
  const calls = []
  const exports = {}
  const source = fs.readFileSync(path.resolve(__dirname, '../../lib/account-data-review.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
  vm.runInNewContext(outputText, { exports, process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://isolated.invalid', ...env } }, Request, Response, URL,
    fetch: async (...args) => { calls.push(args); return new Response('{}') } })
  return { ...exports, calls }
}

test('read-only review blocks writes, RPC GETs, storage, auth mutations and external sends before fetch', async () => {
  for (const env of [{ ACCOUNT_DATA_REVIEW_READ_ONLY: '1' }, { NEXT_PUBLIC_ACCOUNT_DATA_REVIEW_READ_ONLY: '1' }]) {
    const review = setup(env)
    for (const [method, pathname] of [
      ['POST', '/rest/v1/accounts'], ['PATCH', '/rest/v1/accounts'], ['DELETE', '/rest/v1/accounts'],
      ['PUT', '/storage/v1/object/file'], ['GET', '/rest/v1/rpc/contact_billing'],
      ['POST', '/auth/v1/token'], ['POST', '/messages'], ['GET', '/storage/v1/object/file'],
    ]) assert.equal((await review.accountDataReviewFetch('https://isolated.invalid' + pathname, { method })).status, 403)
    assert.equal(review.calls.length, 0)
    assert.equal((await review.accountDataReviewFetch('https://external.invalid/rest/v1/accounts')).status, 403)
    for (const pathname of ['/rest/v1/accounts?select=id', '/auth/v1/user']) {
      assert.equal((await review.accountDataReviewFetch('https://isolated.invalid' + pathname)).status, 200)
    }
    assert.equal(review.calls.length, 2)
  }
})

test('production defaults remain unchanged when review is off', async () => {
  const review = setup({})
  assert.equal((await review.accountDataReviewFetch('https://isolated.invalid/rest/v1/rpc/example', { method: 'POST' })).status, 200)
  assert.equal(review.calls.length, 1)
})

test('middleware review guard precedes every existing bypass and uses a strict API read allowlist', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../middleware.ts'), 'utf8')
  assert.ok(source.indexOf('if (accountDataReviewEnabled()') < source.indexOf("pathname === '/api/imports/opus'"))
  assert.ok(source.includes("!['GET', 'HEAD'].includes(request.method)"))
  assert.ok(source.includes("'/api/contacts', '/api/contacts/family', '/api/contacts/billing', '/api/funding/cases'"))
  for (const file of ['admin', 'client', 'server']) {
    assert.ok(fs.readFileSync(path.resolve(__dirname, `../../lib/supabase/${file}.ts`), 'utf8').includes('fetch: accountDataReviewFetch'))
  }
})

test('actual middleware blocks side-effect routes before authentication, imports or webhook bypasses', async () => {
  const { createHarness } = require('./synthetic-harness.cjs')
  const h = createHarness()
  h.setScenario({ env: { ACCOUNT_DATA_REVIEW_READ_ONLY: '1' } })
  for (const [method, pathname] of [
    ['POST', '/api/contacts/billing'], ['PATCH', '/api/contacts/accounts/example/profile'],
    ['POST', '/api/twilio/webhook'], ['POST', '/api/imports/opus'], ['POST', '/api/event-rsvps/public'],
    ['GET', '/api/internal/gmail-sync'], ['GET', '/auth/callback'], ['GET', '/api/arbitrary.json'],
  ]) {
    const url = new URL('https://isolated.invalid' + pathname)
    const request = new Request(url, { method })
    request.nextUrl = url
    assert.equal((await h.load('middleware.ts').middleware(request)).status, 403)
  }
  assert.equal(h.getWrites().length, 0)
})