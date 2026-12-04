// Dry-run report for the guardians the Opus import never linked.
//
// Every account manager named in the staged Opus rows is classified against the
// database using the same rule as ensure_family_guardian: email first when present,
// else an exact normalised full name. Nothing is fuzzy-matched and nothing is
// written unless --apply is passed.
//
//   node scripts/migrations/ensure-family-guardians.mjs            # counts only
//   node scripts/migrations/ensure-family-guardians.mjs --sql      # also write the calls
//   node scripts/migrations/ensure-family-guardians.mjs --apply    # run the function
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const APPLY = process.argv.includes('--apply')
const WRITE_SQL = process.argv.includes('--sql') || APPLY

const env = {}
for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].replace(/^"|"$/g, '')
}
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } })
const TENANT_ID = env.CRM_TENANT_ID || '00000000-0000-0000-0000-000000000001'

const text = value => (typeof value === 'string' ? value.trim() : '')
// Mirrors public.person_name_key in SQL exactly: letters and digits only.
const nameKey = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const emailKey = value => text(value).toLowerCase()

async function readAll(table, columns, order = ['id']) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    let query = supabase.from(table).select(columns).eq('tenant_id', TENANT_ID)
    for (const column of order) query = query.order(column, { ascending: true })
    const { data, error } = await query.range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

const [people, students, accounts, holders, importRows] = await Promise.all([
  readAll('people', 'id,first_name,last_name,email'),
  readAll('students', 'id,person_id,account_id,is_minor'),
  readAll('accounts', 'id,name'),
  readAll('account_holders', 'account_id,person_id,is_primary'),
  readAll('opus_import_rows', 'source_client_id,target_student_id,target_person_id,source_values', ['created_at']),
])

const accountName = new Map(accounts.map(account => [account.id, account.name]))
const peopleByEmail = new Map()
const peopleByName = new Map()
for (const person of people) {
  const email = emailKey(person.email)
  if (email && email !== '-') peopleByEmail.set(email, [...(peopleByEmail.get(email) || []), person])
  const key = nameKey(`${person.first_name} ${person.last_name}`)
  if (key) peopleByName.set(key, [...(peopleByName.get(key) || []), person])
}
const accountByStudent = new Map(students.map(student => [student.id, student.account_id]))
const accountByPerson = new Map(students.filter(s => s.account_id).map(s => [s.person_id, s.account_id]))
const linked = new Set(holders.map(holder => `${holder.account_id}:${holder.person_id}`))
const accountHasHolder = new Set(holders.map(holder => holder.account_id))
// A learner may hold only their own account, and only as an adult. Payer emails in
// the export can carry a student's address, or a relative's, which would otherwise
// install a child as another family's account holder.
const learnerAccount = new Map(students
  .filter(student => student.account_id)
  .map(student => [student.person_id, { accountId: student.account_id, isMinor: student.is_minor === true }]))
// Repaired by hand on 2026-12-04: Noel Delgado is the primary holder and Catalina
// was removed as a minor. The export must never re-add her.
const HELD_ACCOUNTS = new Set(['04c23e6a-963e-4443-a794-b34e1076bcb6'])

// account -> managers named by the export, per slot.
const byAccount = new Map()
for (const row of importRows) {
  const values = row.source_values || {}
  const accountId = accountByStudent.get(text(row.target_student_id)) || accountByPerson.get(text(row.target_person_id))
  if (!accountId) continue
  const entries = byAccount.get(accountId) || new Map()
  // Subscription rows name the payer; attendance rows name up to two managers.
  // The payer is the adult the family is billed to, so it counts as slot 0.
  const slots = [
    { slot: 0, name: text(values['Payer Name']), email: text(values['Payer Email']) },
    { slot: 1, name: text(values['AccountManager 1 name']), email: text(values['AccountManager 1 email']) },
    { slot: 2, name: text(values['AccountManager 2 name']), email: text(values['AccountManager 2 email']) },
  ]
  for (const { slot, name, email } of slots) {
    if (!name && !email) continue
    entries.set(`${emailKey(email) || nameKey(name)}`, { name, email, slot })
  }
  byAccount.set(accountId, entries)
}

const plan = []
const counts = { link: 0, create: 0, skip: 0, review: 0 }
for (const [accountId, entries] of byAccount) {
  for (const entry of entries.values()) {
    const email = emailKey(entry.email)
    const matches = email && email !== '-'
      ? peopleByEmail.get(email) || []
      : peopleByName.get(nameKey(entry.name)) || []
    const matchedBy = email && email !== '-' ? 'email' : 'name'
    if (HELD_ACCOUNTS.has(accountId)) {
      counts.review += 1
      plan.push({ accountId, outcome: 'review', reason: 'account repaired by hand', ...entry })
    } else if (matches.length > 1) {
      counts.review += 1
      plan.push({ accountId, outcome: 'review', reason: `${matches.length} people match`, ...entry })
    } else if (matches.length === 1 && learnerAccount.has(matches[0].id)
      && (learnerAccount.get(matches[0].id).accountId !== accountId || learnerAccount.get(matches[0].id).isMinor)) {
      counts.review += 1
      plan.push({ accountId, outcome: 'review', reason: 'matched person is a learner who cannot hold this account', ...entry })
    } else if (matches.length === 1) {
      const alreadyLinked = linked.has(`${accountId}:${matches[0].id}`)
      counts[alreadyLinked ? 'skip' : 'link'] += 1
      plan.push({ accountId, outcome: alreadyLinked ? 'skip' : 'link', personId: matches[0].id,
        personName: `${matches[0].first_name} ${matches[0].last_name}`.trim(), matchedBy, ...entry })
    } else {
      counts.create += 1
      // An email that matches nobody wins over a name, so report when the name is
      // already taken: these create a second person with the same name.
      const sameName = peopleByName.get(nameKey(entry.name)) || []
      plan.push({ accountId, outcome: 'create', matchedBy: null,
        sameNameAs: sameName.length ? `${sameName[0].first_name} ${sameName[0].last_name}`.trim() : null, ...entry })
    }
  }
}

console.log(`accounts named by the export: ${byAccount.size} of ${accounts.length}`)
console.log(`accounts with a holder now:    ${accountHasHolder.size}`)
console.log(`managers to link (person exists): ${counts.link}`)
console.log(`managers to create (no person):   ${counts.create}`)
console.log(`managers already linked (skip):   ${counts.skip}`)
console.log(`managers needing a human (review):${counts.review}`)
const sameName = plan.filter(entry => entry.outcome === 'create' && entry.sameNameAs)
console.log(`  of the creates, ${sameName.length} already have a person with that name (different email)`)
console.log('\nsamples:')
for (const entry of plan.filter(item => item.outcome === 'create').slice(0, 5)) {
  console.log(`  create  ${entry.name || entry.email}  -> ${accountName.get(entry.accountId) || entry.accountId}`)
}
for (const entry of plan.filter(item => item.outcome === 'link').slice(0, 5)) {
  console.log(`  link    ${entry.personName} (${entry.matchedBy})  -> ${accountName.get(entry.accountId) || entry.accountId}`)
}
for (const entry of plan.filter(item => item.outcome === 'review').slice(0, 5)) {
  console.log(`  review  ${entry.name || entry.email}  ${entry.reason}`)
}
// Near names are printed so you can judge them. They are never linked automatically.
const nearList = []
for (const entry of plan.filter(item => item.outcome === 'create')) {
  const key = nameKey(entry.name)
  const near = [...peopleByName.keys()].filter(candidate => candidate !== key && withinOneEdit(candidate, key))
  if (near.length) nearList.push(`${entry.name} ~ ${near[0]}`)
}
for (const entry of sameName.slice(0, 6)) console.log(`  = ${entry.name} (existing person: ${entry.sameNameAs})`)
console.log(`\nnear names that stay separate (judge these yourself): ${nearList.length}`)
for (const line of nearList.slice(0, 6)) console.log(`  ~ ${line}`)

// Report-only: a name one edit away from an existing person. Never used to link --
// "Steve Romero" and "Stevie Romero" are different people until a human says not.
function withinOneEdit(left, right) {
  if (left.split(' ').length !== right.split(' ').length) return false
  if (Math.abs(left.length - right.length) > 1) return false
  let i = 0, j = 0, edits = 0
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { i += 1; j += 1; continue }
    edits += 1
    if (edits > 1) return false
    if (left.length > right.length) i += 1
    else if (left.length < right.length) j += 1
    else { i += 1; j += 1 }
  }
  return edits + (left.length - i) + (right.length - j) <= 1
}

const sqlQuote = value => `'${String(value).replace(/'/g, "''")}'`
const calls = plan.filter(entry => entry.outcome !== 'review').map(entry => {
  const name = entry.name || entry.personName || ''
  const email = entry.email && entry.email !== '-' ? sqlQuote(entry.email) : 'null'
  return `select public.ensure_family_guardian(${sqlQuote(TENANT_ID)}, ${sqlQuote(entry.accountId)}, ${sqlQuote(name)}, 'Account holder', ${entry.slot}, ${email});`
})

if (WRITE_SQL) {
  mkdirSync('supabase/data-fixes', { recursive: true })
  const header = [
    '-- Generated by scripts/migrations/ensure-family-guardians.mjs',
    `-- ${counts.link} links, ${counts.create} creates, ${counts.skip} skips, ${counts.review} held for review.`,
    '-- Every call is idempotent: ensure_family_guardian only creates what is missing',
    '-- and links, it never updates, repoints or deletes. Names are matched exactly.',
    '-- Do not run this file with an email argument until',
    '-- 202612041000_fix_ensure_family_guardian_email.sql is applied: the function has a',
    '-- local variable named "email" that collides with people.email.',
    '',
  ].join('\n')
  writeFileSync('supabase/data-fixes/20261204_ensure_family_guardians.sql', `${header}${calls.join('\n')}\n`)
  console.log(`\nwrote ${calls.length} calls to supabase/data-fixes/20261204_ensure_family_guardians.sql`)
}

if (!APPLY) {
  console.log('\nDry run. Nothing was written to the database.')
  process.exit(0)
}

// ensure_family_guardian cannot accept an email: its plpgsql variable named `email`
// collides with people.email, so every call that passes one fails with
// "column reference email is ambiguous". Creation works without it, so the address
// is written afterwards and only into a blank field.
const accountHasHolderNow = new Set(accountHasHolder)
let createdCount = 0, linkedCount = 0, patchedCount = 0, failed = 0
const fillEmail = async (entry, personId) => {
  const email = entry.email && entry.email !== '-' ? entry.email.trim() : null
  if (!email || !personId || entry.matchedBy === 'email') return
  const { data, error } = await supabase.from('people')
    .update({ email }).eq('id', personId).is('email', null).select('id')
  if (error) { failed += 1; console.error(`email failed ${entry.name}: ${error.message}`); return }
  if (data?.length) patchedCount += 1
}
for (const entry of plan) {
  if (entry.outcome === 'review') continue
  if (entry.outcome === 'skip') { await fillEmail(entry, entry.personId); continue }
  if (entry.outcome === 'link') {
    // The person already exists; only the account membership is missing.
    const { error } = await supabase.from('account_holders').insert({
      tenant_id: TENANT_ID, account_id: entry.accountId, person_id: entry.personId,
      relationship: 'Account holder', is_primary: !accountHasHolderNow.has(entry.accountId),
    })
    if (error) { failed += 1; console.error(`failed ${entry.name}: ${error.message}`); continue }
    accountHasHolderNow.add(entry.accountId)
    linkedCount += 1
    continue
  }
  const { data, error } = await supabase.rpc('ensure_family_guardian', {
    p_tenant: TENANT_ID, p_account: entry.accountId,
    p_name: entry.name || entry.personName || '', p_relationship: 'Account holder',
    p_slot: entry.slot, p_email: null, p_source: 'opus-manager',
  })
  if (error) { failed += 1; console.error(`failed ${entry.name || entry.email}: ${error.message}`); continue }
  if (data?.created) createdCount += 1
  if (data?.linked) linkedCount += 1
  if (data?.person_id) accountHasHolderNow.add(entry.accountId)
  await fillEmail(entry, data?.person_id)
}
console.log(`\ncreated ${createdCount}, linked ${linkedCount}, emails ${patchedCount}, failed ${failed}`)
