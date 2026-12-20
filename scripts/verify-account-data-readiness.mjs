import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Only REST table reads; never RPCs, auth changes, schema changes or writes. */
export async function accountDataReadiness({ url, key, tenant, fetcher = fetch }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenant || '')) {
    throw new Error('An explicit tenant UUID is required.')
  }
  const tables = {
    accounts: 'id', people: 'id', students: 'id,account_id,person_id',
    account_holders: 'id,account_id,person_id', enrollments: 'id,student_id',
    funding_cases: 'id,student_id', funding_invoices: 'id',
    contact_charges: 'id,account_id,student_id', contact_cash_receipts: 'id,account_id',
    contact_cash_allocations: 'account_id,receipt_id,charge_id',
  }
  const rows = {}
  const report = { tables: {}, relationships: {}, financialHistoryVerified: false }
  await Promise.all(Object.entries(tables).map(async ([table, select]) => {
    const records = []
    for (let offset = 0; ; offset += 500) {
      const endpoint = new URL(`/rest/v1/${table}`, url)
      const order = select.split(',').includes('id') ? 'id' : 'account_id,receipt_id,charge_id'
      endpoint.search = new URLSearchParams({ select, tenant_id: `eq.${tenant}`, order, limit: '500', offset: String(offset) }).toString()
      let response
      try {
        response = await fetcher(endpoint, { method: 'GET', redirect: 'error', headers: {
          apikey: key, Authorization: `Bearer ${key}`, 'Cache-Control': 'no-cache',
        } })
      } catch {
        report.tables[table] = { available: false, reason: 'connection_failed' }
        return
      }
      const data = await response.json()
      if (!response.ok || !Array.isArray(data)) {
        // Codes only: database messages can contain private values.
        report.tables[table] = { available: false, status: response.status, code: typeof data?.code === 'string' ? data.code : 'invalid_response' }
        return
      }
      records.push(...data)
      if (data.length < 500) break
    }
    rows[table] = records
    report.tables[table] = { available: true, count: records.length }
  }))
  for (const [source, field, target] of [
    ['students', 'account_id', 'accounts'], ['students', 'person_id', 'people'],
    ['account_holders', 'account_id', 'accounts'], ['account_holders', 'person_id', 'people'],
    ['enrollments', 'student_id', 'students'], ['funding_cases', 'student_id', 'students'],
    ['contact_charges', 'account_id', 'accounts'], ['contact_charges', 'student_id', 'students'],
  ]) {
    if (!rows[source] || !rows[target]) continue
    const ids = new Set(rows[target].map(row => row.id))
    report.relationships[`${source}.${field}`] = {
      missing: rows[source].filter(row => !row[field]).length,
      unmatched: rows[source].filter(row => row[field] && !ids.has(row[field])).length,
    }
  }
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const environment = {}
  try {
    for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
      if (match) environment[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
    }
  } catch { /* The calling environment may provide credentials. */ }
  Object.assign(environment, process.env)
  if (!environment.NEXT_PUBLIC_SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase URL and service credentials are required. No requests made.')
  }
  const report = await accountDataReadiness({ url: environment.NEXT_PUBLIC_SUPABASE_URL,
    key: environment.SUPABASE_SERVICE_ROLE_KEY, tenant: process.argv[2] })
  console.log(JSON.stringify(report, null, 2))
}