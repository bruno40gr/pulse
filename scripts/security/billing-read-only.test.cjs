/* eslint-disable @typescript-eslint/no-require-imports -- Node transport regression tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { TABLES, billingReadOnlyFetch } = require('./billing-read-only.cjs')
const tenant = '00000000-0000-0000-0000-000000000001'
const origin = 'https://school.supabase.co'
function url(table = 'accounts') {
  return `${origin}/rest/v1/${table}?` + new URLSearchParams({
    select: TABLES[table], tenant_id: `eq.${tenant}`,
    order: TABLES[table].split(',').map(key => `${key}.asc`).join(','), limit: '500', offset: '0',
  })
}
test('restricted billing reads preserve credentials and forbid redirects', async () => {
  const sent = []
  const read = billingReadOnlyFetch({ origin, tenant, fetch: async request => { sent.push(request); return Response.json([]) } })
  for (const table of Object.keys(TABLES)) await read(url(table), { headers: { authorization: 'Bearer test' } })
  assert.equal(sent.length, Object.keys(TABLES).length)
  for (const request of sent) {
    assert.equal(request.redirect, 'error')
    assert.equal(request.cache, 'no-store')
    assert.equal(request.headers.get('authorization'), 'Bearer test')
  }
})
test('mutations, RPCs, other tenants, arbitrary queries and destinations never reach the network', async () => {
  let sent = 0
  const read = billingReadOnlyFetch({ origin, tenant, fetch: async () => { sent++; return Response.json([]) } })
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
    await assert.rejects(read(url(), { method }), /Blocked/)
  }
  for (const target of [
    url().replace('school.supabase.co', 'other.supabase.co'),
    url().replace('/accounts?', '/rpc/contact_billing?'),
    url().replace('/accounts?', '/unknown?'),
    url().replace(`eq.${tenant}`, 'eq.other'),
    url() + '&tenant_id=eq.other', url() + '&or=(id.not.is.null)',
    url().replace('select=id', 'select=*'), url() + '#fragment',
    url().replace('offset=0', 'offset=-1'),
  ]) await assert.rejects(read(target), /Blocked/)
  for (const name of ['prefer', 'x-http-method-override', 'accept-profile', 'content-profile']) {
    await assert.rejects(read(url(), { headers: { [name]: 'test' } }), /Blocked/)
  }
  assert.equal(sent, 0)
})
test('unsafe read-only configuration fails closed', () => {
  for (const target of ['http://school.supabase.co', origin + '/rest/v1', origin + '?x=1']) {
    assert.throws(() => billingReadOnlyFetch({ origin: target, tenant }), /Invalid/)
  }
  assert.throws(() => billingReadOnlyFetch({ origin, tenant: '' }), /Invalid/)
})