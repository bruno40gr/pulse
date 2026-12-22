/* eslint-disable @typescript-eslint/no-require-imports -- Offline verification of the audit script. */
const { test } = require('node:test')
const assert = require('node:assert/strict')

test('account readiness uses paginated tenant-scoped GETs, reports gaps, and never outputs private rows', async () => {
  const { accountDataReadiness } = await import('../verify-account-data-readiness.mjs')
  const calls = []
  const report = await accountDataReadiness({ url: 'https://isolated.invalid', key: 'secret',
    tenant: '00000000-0000-0000-0000-000000000001', fetcher: async (url, options) => {
      calls.push(String(url))
      assert.equal(options.method, 'GET')
      assert.equal(options.redirect, 'error')
      assert.equal(url.searchParams.get('tenant_id'), 'eq.00000000-0000-0000-0000-000000000001')
      assert.ok(!url.pathname.includes('/rpc/'))
      const table = url.pathname.split('/').pop()
      if (table === 'contact_charges') return Response.json({ code: 'PGRST205', message: 'private details' }, { status: 404 })
      if (table === 'accounts') return Response.json(url.searchParams.get('offset') === '0'
        ? Array.from({ length: 500 }, (_, i) => ({ id: `private-account-${i}` })) : [{ id: 'last' }])
      if (table === 'students') return Response.json([{ id: 'student', account_id: 'missing', person_id: null }])
      if (table === 'contact_cash_allocations') assert.equal(url.searchParams.get('order'), 'account_id,receipt_id,charge_id')
      return Response.json([])
    } })
  assert.equal(report.tables.accounts.count, 501)
  assert.equal(report.tables.contact_charges.available, false)
  assert.equal(report.relationships['students.account_id'].unmatched, 1)
  assert.equal(report.relationships['students.person_id'].missing, 1)
  assert.equal(report.financialHistoryVerified, false)
  assert.ok(calls.some(url => url.includes('offset=500')))
  for (const privateValue of ['private-account', 'private details', 'secret', 'student"']) assert.ok(!JSON.stringify(report).includes(privateValue))
})

test('missing explicit tenant prevents all database requests', async () => {
  const { accountDataReadiness } = await import('../verify-account-data-readiness.mjs')
  await assert.rejects(accountDataReadiness({ fetcher: () => assert.fail('must not fetch') }), /explicit tenant/)
})