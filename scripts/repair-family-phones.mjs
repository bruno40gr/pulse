#!/usr/bin/env node
/**
 * Family phone repair — dry run by default.
 *
 *   node --env-file=.env.local scripts/repair-family-phones.mjs
 *   node --env-file=.env.local scripts/repair-family-phones.mjs --write
 *   node --env-file=.env.local scripts/repair-family-phones.mjs --write --clear=<personId>
 *
 * Two rules from AGENTS.md:
 *   R2  the family row owns the household number, so an account without a phone
 *       takes its verified primary holder's number. Nulls only: a stored value is
 *       never overwritten (R3).
 *   R3  a manual value wins. A duplicate attribution is only cleared when the
 *       person is named explicitly with --clear, never inferred from a surname.
 */
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const tenant = process.env.NEXT_PUBLIC_TENANT_ID || process.env.CRM_TENANT_ID
if (!url || !key || !tenant) { console.error('Missing Supabase environment.'); process.exit(2) }

const write = process.argv.includes('--write')
const clearIds = process.argv.filter(arg => arg.startsWith('--clear=')).flatMap(arg => arg.slice('--clear='.length).split(',')).filter(Boolean)
const db = createClient(url, key, { auth: { persistSession: false } })

const { data: accounts, error: accountError } = await db.from('accounts').select('id,name,phone').eq('tenant_id', tenant)
if (accountError) throw accountError
const { data: holders, error: holderError } = await db.from('account_holders').select('account_id,person_id,is_primary').eq('tenant_id', tenant)
if (holderError) throw holderError
const { data: people, error: peopleError } = await db.from('people').select('id,first_name,last_name,phone').eq('tenant_id', tenant)
if (peopleError) throw peopleError

const normalize = value => {
  const text = (value || '').trim()
  if (!text) return ''
  const digits = text.replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return /^[1-9]\d{10,14}$/.test(digits) ? `+${digits}` : ''
}
const personById = new Map(people.map(person => [person.id, person]))
const label = person => person ? `${person.first_name || ''} ${person.last_name || ''}`.trim() : 'unknown'
const primaryByAccount = new Map()
for (const holder of holders.filter(row => row.is_primary)) primaryByAccount.set(holder.account_id, holder.person_id)

const accountFills = []
for (const account of accounts) {
  if (account.phone) continue
  const primary = personById.get(primaryByAccount.get(account.id))
  const phone = normalize(primary?.phone)
  if (!phone) continue
  accountFills.push({ account, phone, holder: label(primary) })
}

console.log(`accounts without a phone that can take the primary holder's number: ${accountFills.length}`)
for (const item of accountFills.slice(0, 12)) console.log(`  ${item.account.name} → ${item.phone} (${item.holder})`)
if (accountFills.length > 12) console.log(`  …and ${accountFills.length - 12} more`)

const clears = clearIds.map(id => personById.get(id)).filter(Boolean)
console.log(`\nnumbers to clear (named explicitly): ${clears.length}`)
for (const person of clears) console.log(`  ${label(person)} currently ${person.phone || 'no number'}`)

if (!write) {
  console.log('\nDry run. Re-run with --write to apply.')
  process.exit(0)
}

let filled = 0
for (const item of accountFills) {
  const { error } = await db.from('accounts').update({ phone: item.phone }).eq('tenant_id', tenant).eq('id', item.account.id).is('phone', null)
  if (error) { console.error(`  failed ${item.account.name}: ${error.message}`); continue }
  filled += 1
}
let cleared = 0
for (const person of clears) {
  const { error } = await db.from('people').update({ phone: null }).eq('tenant_id', tenant).eq('id', person.id)
  if (error) { console.error(`  failed to clear ${label(person)}: ${error.message}`); continue }
  cleared += 1
}
console.log(`\naccounts filled: ${filled}; numbers cleared: ${cleared}`)
