// Run from any directory. Outputs aggregate counts only; never writes financial data.
// This does not enable read-only mode in the integrated application.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import transport from '../security/billing-read-only.cjs'

const env = {}
for (const line of readFileSync(fileURLToPath(new URL('../../.env.local', import.meta.url)), 'utf8').split('\n')) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (match) env[match[1]] = match[2].replace(/^"|"$/g, '')
}
const origin = env.NEXT_PUBLIC_SUPABASE_URL
const tenant = env.CRM_TENANT_ID
const key = env.SUPABASE_SERVICE_ROLE_KEY
if (!origin || !tenant || !key) throw Error('Explicit URL, tenant and service credential required')
const read = transport.billingReadOnlyFetch({ origin, tenant })
const results = {}
for (const [table, select] of Object.entries(transport.TABLES)) {
  const rows = []
  for (let offset = 0; ; ) {
    const query = new URLSearchParams({ select, tenant_id: `eq.${tenant}`,
      order: select.split(',').map(column => `${column}.asc`).join(','), limit: '500', offset: String(offset) })
    const response = await read(`${origin}/rest/v1/${table}?${query}`, {
      headers: { apikey: key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      results[table] = { unavailable: true, status: response.status, code: error.code || 'unknown' }
      break
    }
    const page = await response.json()
    if (!Array.isArray(page)) throw Error('Unexpected read response')
    rows.push(...page)
    // Continue through short pages too: the server can impose a smaller cap.
    if (!page.length) { results[table] = { rows }; break }
    offset += page.length
  }
}
const summary = Object.fromEntries(Object.entries(results).map(([table, result]) => [table,
  result.unavailable ? result : { count: result.rows.length }]))
if (results.accounts.rows && results.account_holders.rows && results.students.rows && results.enrollments.rows) {
  const accounts = new Set(results.accounts.rows.map(row => row.id))
  const students = new Set(results.students.rows.map(row => row.id))
  const holders = new Map()
  for (const row of results.account_holders.rows) holders.set(row.account_id, (holders.get(row.account_id) || 0) + 1)
  summary.relationships = {
    accountsWithMultipleHolders: [...holders.values()].filter(count => count > 1).length,
    accountsWithoutExplicitHolder: [...accounts].filter(id => !holders.has(id)).length,
    studentsWithoutAccount: results.students.rows.filter(row => !row.account_id).length,
    studentsWithMissingAccount: results.students.rows.filter(row => row.account_id && !accounts.has(row.account_id)).length,
    enrollmentsWithMissingStudent: results.enrollments.rows.filter(row => !students.has(row.student_id)).length,
  }
}
console.log(JSON.stringify({ target: new URL(origin).hostname, tenant, readOnlyTransport: true,
  integratedAppProtected: false, consistentSnapshot: false, summary,
  financialTotals: 'Unavailable until imported-finance reconciliation is verified',
}, null, 2))