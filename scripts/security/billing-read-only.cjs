const TABLES = Object.freeze({
  accounts: 'id',
  account_holders: 'account_id,person_id,is_primary',
  students: 'id,person_id,account_id',
  enrollments: 'id,student_id,status',
  contact_charges: 'account_id,id,student_id,cents,credit,issued_at',
  contact_cash_receipts: 'account_id,id,cents,scope_student',
  contact_cash_allocations: 'account_id,receipt_id,charge_id,cents',
})

/** Deliberately cannot call RPCs, Auth, views, providers or arbitrary URLs.
 * This boundary is for this diagnostic only; it does not protect the app. */
function billingReadOnlyFetch({ origin, tenant, fetch: send = globalThis.fetch }) {
  const base = new URL(origin)
  if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash || base.username || base.password
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenant)) {
    throw Error('Invalid read-only target')
  }
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const table = url.pathname.slice('/rest/v1/'.length)
    const keys = [...url.searchParams.keys()]
    if (url.origin !== base.origin || request.method !== 'GET' || url.username || url.password || url.hash
      || !url.pathname.startsWith('/rest/v1/') || !Object.hasOwn(TABLES, table)
      || keys.some(key => !['select', 'tenant_id', 'order', 'limit', 'offset'].includes(key))
      || keys.some(key => url.searchParams.getAll(key).length !== 1)
      || url.searchParams.get('select') !== TABLES[table]
      || url.searchParams.get('tenant_id') !== `eq.${tenant}`
      || url.searchParams.get('order') !== TABLES[table].split(',').map(key => `${key}.asc`).join(',')
      || url.searchParams.get('limit') !== '500'
      || !/^(0|[1-9]\d*)$/.test(url.searchParams.get('offset') || '')
      || request.headers.has('prefer') || request.headers.has('x-http-method-override')
      || request.headers.has('accept-profile') || request.headers.has('content-profile')) {
      throw Error('Blocked by billing read-only transport')
    }
    return send(new Request(request, { redirect: 'error', cache: 'no-store' }))
  }
}
module.exports = { TABLES, billingReadOnlyFetch }