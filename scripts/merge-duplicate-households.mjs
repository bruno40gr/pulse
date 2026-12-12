#!/usr/bin/env node
/**
 * Collapse duplicate household containers — dry run by default.
 *
 *   node --env-file=.env.local scripts/merge-duplicate-households.mjs
 *   node --env-file=.env.local scripts/merge-duplicate-households.mjs --write
 *
 * A household that ended up with two accounts shows as two families naming the
 * same adults, twice. ODE-80 records merging as an owner decision, so nothing is
 * written without --write. Keeper = most students, then oldest; students and their
 * links move, duplicate holder rows go, an emptied container is deleted. Accounts
 * naming different adults are never merged.
 */
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const tenant = process.env.NEXT_PUBLIC_TENANT_ID || process.env.CRM_TENANT_ID
if (!url || !key || !tenant) { console.error('Missing Supabase environment.'); process.exit(2) }
const write = process.argv.includes('--write')
const pairs = process.argv.filter(arg => arg.startsWith('--pair=')).map(arg => arg.slice('--pair='.length).split(':'))
if (write && !pairs.length) {
  console.error('Refusing to merge by inference. Pass --pair=<keepId>:<dropId> for each reviewed pair (ODE-80 decision list).')
  process.exit(2)
}
const db = createClient(url, key, { auth: { persistSession: false } })

const { data: accounts, error: accountError } = await db.from('accounts').select('id,name,phone,created_at').eq('tenant_id', tenant)
if (accountError) throw accountError
const { data: holders, error: holderError } = await db.from('account_holders').select('account_id,person_id,is_primary').eq('tenant_id', tenant)
if (holderError) throw holderError
const { data: students, error: studentError } = await db.from('students').select('id,account_id,client_status').eq('tenant_id', tenant).not('account_id', 'is', null)
if (studentError) throw studentError
const studentIds = students.map(row => row.id)
const { data: links, error: linkError } = studentIds.length
  ? await db.from('student_accounts').select('student_id,account_id,relationship').in('student_id', studentIds)
  : { data: [], error: null }
if (linkError && !['PGRST205', '42P01'].includes(linkError.code)) throw linkError

const { data: people } = await db.from('people').select('id,first_name,last_name').eq('tenant_id', tenant)
const personName = new Map((people || []).map(row => [row.id, `${row.first_name || ''} ${row.last_name || ''}`.trim()]))
const primaryName = new Map()
for (const row of holders) if (row.is_primary) primaryName.set(row.account_id, personName.get(row.person_id) || '')
const holdersBy = new Map()
for (const row of holders) holdersBy.set(row.account_id, [...(holdersBy.get(row.account_id) || []), row])
const studentsBy = new Map()
for (const row of students) studentsBy.set(row.account_id, [...(studentsBy.get(row.account_id) || []), row])
const linksBy = new Map()
for (const row of links || []) linksBy.set(row.account_id, [...(linksBy.get(row.account_id) || []), row])

/** Every adult named by one account is also named by the other. */
const sameHousehold = (a, b) => {
  const left = new Set((holdersBy.get(a.id) || []).map(row => row.person_id))
  const right = new Set((holdersBy.get(b.id) || []).map(row => row.person_id))
  if (!left.size || !right.size) return false
  const [small, large] = left.size <= right.size ? [left, right] : [right, left]
  return [...small].every(id => large.has(id))
}

const seen = new Set()
const plans = []
for (const account of accounts) {
  if (seen.has(account.id)) continue
  const household = accounts.filter(other => other.id === account.id || sameHousehold(account, other))
  if (household.length < 2) continue
  for (const member of household) seen.add(member.id)
  // A demo container is never merged into a real household (or the reverse).
  if (household.some(member => /demo/i.test(member.name || ''))) { console.log(`skip (demo involved): ${household.map(m => m.name).join(' + ')}`); continue }
  const namedForHolder = account => (primaryName.get(account.id) || '').toLowerCase() === (account.name || '').toLowerCase()
  const ranked = [...household].sort((a, b) =>
    Number(namedForHolder(b)) - Number(namedForHolder(a))
    || (studentsBy.get(b.id)?.length || 0) - (studentsBy.get(a.id)?.length || 0)
    || String(a.created_at).localeCompare(String(b.created_at)))
  const [keeper, ...drops] = ranked
  plans.push({ keeper, drops })
}

console.log(`households with more than one account: ${plans.length}`)
for (const plan of plans) {
  console.log(`\n== keep ${plan.keeper.name} (${plan.keeper.id.slice(0, 8)}, ${plan.keeper.phone || 'no number'})`)
  for (const drop of plan.drops) {
    const moving = studentsBy.get(drop.id) || []
    const extra = (holdersBy.get(drop.id) || []).filter(row => !(holdersBy.get(plan.keeper.id) || []).some(keep => keep.person_id === row.person_id))
    console.log(`   drop ${drop.name} (${drop.id.slice(0, 8)}): ${moving.length} student(s) move, ${extra.length} new holder(s), ${(linksBy.get(drop.id) || []).length} link(s)`)
    for (const student of moving) console.log(`     student ${student.id.slice(0, 8)} (${student.client_status})`)
  }
}

if (!write) { console.log('\nDry run. Nothing written. Re-run with --write to apply.'); process.exit(0) }
let merged = 0
for (const [keepId, dropId] of pairs) {
  // The reviewed pair is the authority; the candidate list is only a suggestion.
  const keeper = accounts.find(account => account.id === keepId)
  const drop = accounts.find(account => account.id === dropId)
  if (!keeper || !drop) { console.error(`   unknown pair ${keepId}:${dropId}`); continue }
  try {
    const keptHolders = new Set((holdersBy.get(keeper.id) || []).map(row => row.person_id))
    for (const student of studentsBy.get(drop.id) || []) {
      const { error } = await db.from('students').update({ account_id: keeper.id }).eq('tenant_id', tenant).eq('id', student.id)
      if (error) throw error
    }
    for (const link of linksBy.get(drop.id) || []) {
      const { error } = await db.from('student_accounts').update({ account_id: keeper.id }).eq('student_id', link.student_id).eq('account_id', drop.id)
      if (error) throw error
    }
    for (const holder of holdersBy.get(drop.id) || []) {
      const query = db.from('account_holders')
      const { error } = keptHolders.has(holder.person_id)
        ? await query.delete().eq('tenant_id', tenant).eq('account_id', drop.id).eq('person_id', holder.person_id)
        : await query.update({ account_id: keeper.id, is_primary: false }).eq('tenant_id', tenant).eq('account_id', drop.id).eq('person_id', holder.person_id)
      if (error) throw error
    }
    const [{ count: remainingStudents }, { count: remainingHolders }] = await Promise.all([
      db.from('students').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant).eq('account_id', drop.id),
      db.from('account_holders').select('account_id', { count: 'exact', head: true }).eq('tenant_id', tenant).eq('account_id', drop.id),
    ])
    if (remainingStudents === 0 && remainingHolders === 0) {
      const { error } = await db.from('accounts').delete().eq('tenant_id', tenant).eq('id', drop.id)
      if (error) throw error
      console.log(`   merged ${drop.name} into ${keeper.name}; container deleted`)
    } else {
      console.log(`   merged ${drop.name} into ${keeper.name}; container kept (still referenced)`)
    }
    merged += 1
  } catch (cause) {
    console.error(`   failed ${drop.name} -> ${keeper.name}: ${cause.message}`)
  }
}
console.log(`\nhouseholds merged: ${merged} of ${pairs.length}`)
