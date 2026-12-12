#!/usr/bin/env node
/**
 * Standing guard: one household, one account.
 *
 *   node --env-file=.env.local scripts/report-duplicate-households.mjs
 *
 * Exits 1 when a household is split across accounts that have not been reviewed.
 * Approved exceptions live in docs/family-merge-decisions-20261212.md and are
 * listed below; anything else must be decided before it is merged.
 */
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const tenant = process.env.NEXT_PUBLIC_TENANT_ID || process.env.CRM_TENANT_ID
if (!url || !key || !tenant) { console.error('Missing Supabase environment.'); process.exit(2) }

/** Reviewed as intentional: one family that legitimately holds two accounts. */
const APPROVED = new Set([
  '46829da7-a5d9-44da-9855-12b0263ba196', // Rachel Smeja: one family, two accounts (owner, 12 Dec)
  '6200a6fc-6bec-457b-9de0-27d2313c5bb8', // Shyrel Gaskey: the other half of that family
])

const db = createClient(url, key, { auth: { persistSession: false } })
const { data: accounts } = await db.from('accounts').select('id,name,created_at').eq('tenant_id', tenant)
const { data: holders } = await db.from('account_holders').select('account_id,person_id').eq('tenant_id', tenant)
const { data: students } = await db.from('students').select('account_id').eq('tenant_id', tenant).not('account_id', 'is', null)

const holdersBy = new Map()
for (const row of holders) holdersBy.set(row.account_id, [...(holdersBy.get(row.account_id) || []), row.person_id])
const studentsBy = new Map()
for (const row of students) studentsBy.set(row.account_id, [...(studentsBy.get(row.account_id) || []), row])

const sameHousehold = (a, b) => {
  const left = new Set(holdersBy.get(a.id) || [])
  const right = new Set(holdersBy.get(b.id) || [])
  if (!left.size || !right.size) return false
  const [small, large] = left.size <= right.size ? [left, right] : [right, left]
  return [...small].every(id => large.has(id))
}

const seen = new Set()
const split = []
for (const account of accounts) {
  if (seen.has(account.id)) continue
  const household = accounts.filter(other => other.id === account.id || sameHousehold(account, other))
  if (household.length < 2) continue
  for (const member of household) seen.add(member.id)
  if (household.every(member => APPROVED.has(member.id))) continue
  if (household.some(member => /demo/i.test(member.name || ''))) continue
  split.push(household)
}

const headless = accounts.filter(account => (studentsBy.get(account.id) || []).length
  && !(holdersBy.get(account.id) || []).length)

console.log(`households split across accounts (unreviewed): ${split.length}`)
for (const household of split) console.log(`  ${household.map(member => `${member.name} [${member.id.slice(0, 8)}] ${(member.created_at || '').slice(0, 10)}`).join('  +  ')}`)
console.log(`accounts with students but no holder: ${headless.length}${headless.length ? ` — ${headless.map(a => a.name).join(', ')}` : ''}`)

if (split.length || headless.length) {
  console.error('\nFAIL: review each household in docs/family-merge-decisions-20261212.md before merging.')
  process.exit(1)
}
console.log('PASS: every household holds one account and every account has a holder.')
