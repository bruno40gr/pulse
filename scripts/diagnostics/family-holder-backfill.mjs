// Audits the account-manager links the Opus import left behind, and repairs them.
//
// The Opus export carries up to two account managers per client ("AccountManager 1/2"),
// but the importer only ever wrote a single *payer* holder row. Most family accounts
// therefore have no holder, so families cannot be grouped or addressed.
//
//   node scripts/diagnostics/family-holder-backfill.mjs            # dry run (default)
//   node scripts/diagnostics/family-holder-backfill.mjs --apply    # writes links
//
// Only links managers who already exist as people (matched by email, else by a
// unique full name). Ambiguous names are reported, never guessed.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const APPLY = process.argv.includes('--apply')

let envFile = ''
try { envFile = readFileSync('.env.local', 'utf8') } catch {
  console.error('No .env.local in this directory. Run this from the repository root.')
  process.exit(1)
}
const env = {}
for (const line of envFile.split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].replace(/^"|"$/g, '')
}
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('.env.local is missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  process.exit(1)
}
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } })
const TENANT_ID = env.CRM_TENANT_ID || '00000000-0000-0000-0000-000000000001'


/** Levenshtein distance capped at 1, used only to report near-name matches. */
function withinOneEdit(left, right) {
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

const text = value => (typeof value === 'string' ? value.trim() : '')
const normName = value => text(value).toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9 ]/g, '')
const normEmail = value => text(value).toLowerCase()
const isPlaceholder = value => !value || value === '-' || value === '—'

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

const [people, students, holders, importRows] = await Promise.all([
  readAll('people', 'id,first_name,last_name,email,custom_fields'),
  readAll('students', 'id,person_id,account_id'),
  readAll('account_holders', 'account_id,person_id,is_primary'),
  readAll('opus_import_rows', 'source_client_id,target_student_id,target_person_id,source_values', ['created_at']),
])

const peopleByEmail = new Map()
const peopleByName = new Map()
for (const person of people) {
  const email = normEmail(person.email)
  if (email && !isPlaceholder(email)) peopleByEmail.set(email, [...(peopleByEmail.get(email) || []), person])
  const name = normName(`${person.first_name} ${person.last_name}`)
  if (name) peopleByName.set(name, [...(peopleByName.get(name) || []), person])
}

// A client (student) belongs to the account on their student record. The import
// recorded the student it produced for each source client, which is more reliable
// than the external id (most people never received one).
const accountByStudentId = new Map(students.map(student => [student.id, student.account_id]))
const accountByPersonId = new Map(students.filter(student => student.account_id)
  .map(student => [student.person_id, student.account_id]))
const personById = new Map(people.map(person => [person.id, person]))
const accountBySourceClientId = new Map()
for (const row of importRows) {
  const sourceId = text(row.source_client_id)
  if (!sourceId) continue
  const accountId = accountByStudentId.get(text(row.target_student_id))
    || accountByPersonId.get(text(row.target_person_id))
    || accountByPersonId.get(personById.get(text(row.target_person_id))?.id)
    || (() => {
      const source = text(personById.get(text(row.target_person_id))?.custom_fields?.external_id)
      return source === sourceId ? accountByPersonId.get(text(row.target_person_id)) : null
    })()
  if (accountId) accountBySourceClientId.set(sourceId, accountId)
}

// Which managers does the export name for each family account?
const managersByAccount = new Map()
for (const row of importRows) {
  const values = row.source_values || {}
  const accountId = accountBySourceClientId.get(text(values['Client Id']))
  if (!accountId) continue
  const list = managersByAccount.get(accountId) || []
  for (const slot of ['1', '2']) {
    const name = text(values[`AccountManager ${slot} name`])
    const email = text(values[`AccountManager ${slot} email`])
    if (!name && !email) continue
    list.push({ name, email })
  }
  managersByAccount.set(accountId, list)
}

const existingLinks = new Set(holders.map(holder => `${holder.account_id}:${holder.person_id}`))
const accountsWithHolder = new Set(holders.map(holder => holder.account_id))
console.log(`people=${people.length} accounts with a holder=${accountsWithHolder.size}`)
console.log(`accounts the export names managers for=${managersByAccount.size}`)

const planned = []
const unmatched = []
const ambiguous = []
const probable = []
for (const [accountId, entries] of managersByAccount) {
  const seen = new Set()
  const unique = [...new Map(entries.map(entry =>
    [entry.email ? `e:${normEmail(entry.email)}` : `n:${normName(entry.name)}`, entry])).values()]
  for (const entry of unique) {
    const email = isPlaceholder(entry.email) ? '' : normEmail(entry.email)
    const byEmail = email ? peopleByEmail.get(email) || [] : []
    const byName = entry.name ? peopleByName.get(normName(entry.name)) || [] : []
    const candidates = byEmail.length ? byEmail : byName
    if (candidates.length === 1) {
      const person = candidates[0]
      if (existingLinks.has(`${accountId}:${person.id}`) || seen.has(person.id)) continue
      seen.add(person.id)
      planned.push({ accountId, personId: person.id,
        name: `${person.first_name} ${person.last_name}`.trim(), matchedBy: byEmail.length ? 'email' : 'name' })
    } else if (candidates.length > 1) {
      ambiguous.push({ accountId, name: entry.name || entry.email, matches: candidates.length })
    } else {
      // Before calling a manager missing, look for a near-identical name: imports
      // misspell parents as often as they invent them.
      const wanted = normName(entry.name)
      const near = wanted ? people.filter(person => withinOneEdit(normName(`${person.first_name} ${person.last_name}`), wanted)) : []
      if (near.length === 1) probable.push({ accountId, personId: near[0].id, name: `${near[0].first_name} ${near[0].last_name}`.trim(), source: entry.name })
      else unmatched.push({ accountId, name: entry.name || entry.email, email })
    }
  }
}

console.log(`holder links to add=${planned.length} across ${new Set(planned.map(entry => entry.accountId)).size} accounts`)
console.log(`managers with no person record=${unmatched.length} (import these people first)`)
console.log(`manager names matching several people=${ambiguous.length}`)
console.log(`near-identical names, not linked automatically=${probable.length}`)
for (const entry of planned.slice(0, 8)) console.log(`  + ${entry.name} -> manager (matched by ${entry.matchedBy})`)
for (const entry of unmatched.slice(0, 8)) console.log(`  ? ${entry.name || entry.email} has no person record`)
for (const entry of ambiguous.slice(0, 5)) console.log(`  ! ${entry.name} matches ${entry.matches} people`)
for (const entry of probable.slice(0, 8)) console.log(`  ~ ${entry.source} looks like ${entry.name}`)

if (!APPLY) {
  console.log('\nDry run. Re-run with --apply to write these links.')
  process.exit(0)
}

const primaryTaken = new Set(holders.map(holder => holder.account_id))
let created = 0
for (const entry of planned) {
  const { error } = await supabase.from('account_holders').insert({
    tenant_id: TENANT_ID,
    account_id: entry.accountId,
    person_id: entry.personId,
    relationship: 'Account manager',
    is_primary: !primaryTaken.has(entry.accountId),
  })
  if (error) { console.error(`failed for ${entry.name}: ${error.message}`); continue }
  primaryTaken.add(entry.accountId)
  created += 1
}
console.log(`\nCreated ${created} holder links.`)
