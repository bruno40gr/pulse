// Dry-run report for the families whose adult was never created.
//
// A family account is "headless" when nothing is in account_holders for it. The CSV
// roster import created accounts from its account-holder columns but never attached
// the adult, so those families show a name and a child with nobody on the account.
//
// Every account is classified here using the same rule as ensure_family_guardian:
// exact email first when the account records one, else an exact normalised full name.
// Nothing is fuzzy-matched and nothing is written unless --apply is passed.
//
//   node scripts/migrations/repair-headless-family-holders.mjs          # counts only
//   node scripts/migrations/repair-headless-family-holders.mjs --sql    # write the calls
//   node scripts/migrations/repair-headless-family-holders.mjs --apply  # run the function
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const APPLY = process.argv.includes('--apply')
const WRITE_SQL = process.argv.includes('--sql') || APPLY
const OUT = 'supabase/data-fixes/20261204_headless_family_holders.sql'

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
const fullName = person => `${person.first_name || ''} ${person.last_name || ''}`.trim()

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

const [accounts, people, students, holders] = await Promise.all([
  readAll('accounts', 'id,name,email,phone,created_at'),
  readAll('people', 'id,first_name,last_name,email,phone'),
  readAll('students', 'id,person_id,account_id,is_minor'),
  readAll('account_holders', 'account_id,person_id,is_primary'),
])

const peopleByEmail = new Map()
const peopleByName = new Map()
for (const person of people) {
  const email = emailKey(person.email)
  if (email && email !== '-') peopleByEmail.set(email, [...(peopleByEmail.get(email) || []), person])
  const key = nameKey(fullName(person))
  if (key) peopleByName.set(key, [...(peopleByName.get(key) || []), person])
}
const peopleById = new Map(people.map(person => [person.id, person]))
const accountHasHolder = new Set(holders.map(holder => holder.account_id))
// A learner may hold only their own account, and only as an adult: the same guard the
// Opus backfill needed, because a student is a person with a matching name too.
const learnerAccount = new Map(students
  .filter(student => student.account_id)
  .map(student => [student.person_id, { accountId: student.account_id, isMinor: student.is_minor === true }]))
const studentsByAccount = new Map()
for (const student of students) {
  if (!student.account_id) continue
  studentsByAccount.set(student.account_id, [...(studentsByAccount.get(student.account_id) || []), student])
}


const plan = []
const counts = { link: 0, create: 0, skip: 0, review: 0 }
const headless = accounts.filter(account => !accountHasHolder.has(account.id))

for (const account of headless) {
  const members = studentsByAccount.get(account.id) || []
  const name = text(account.name)
  const email = emailKey(account.email)
  const base = { accountId: account.id, name, email: text(account.email), members: members.length }
  const review = reason => {
    counts.review += 1
    plan.push({ ...base, outcome: 'review', reason })
  }

  if (!members.length) { review('no students on the account'); continue }
  if (!name && !email) { review('the account names nobody'); continue }
  // Import debris: "(account)" is not a person. "(2nd Card)" is the one bracket that is
  // legitimate — Opus needs a second card per family for different lessons — so it stays.
  if (/[()]/.test(name) && !/\(2nd Card\)/i.test(name)) { review('the name carries import debris'); continue }
  // The account is one of its own students, so the adult is that student.
  const studentNames = new Set(members.map(member => nameKey(fullName(peopleById.get(member.person_id) || {}))))
  if (studentNames.has(nameKey(name))) { review('the account is named after its own student'); continue }

  const matches = email ? peopleByEmail.get(email) || [] : peopleByName.get(nameKey(name)) || []
  const matchedBy = email ? 'email' : 'name'
  if (matches.length > 1) { review(`${matches.length} people match`); continue }
  if (matches.length === 1) {
    const learner = learnerAccount.get(matches[0].id)
    if (learner && (learner.accountId !== account.id || learner.isMinor)) {
      review('matched person is a learner who cannot hold this account')
      continue
    }
    counts.link += 1
    plan.push({ ...base, outcome: 'link', personId: matches[0].id, personName: fullName(matches[0]), matchedBy })
    continue
  }
  counts.create += 1
  // A name already on file under a different email creates a second person; report it.
  const sameName = peopleByName.get(nameKey(name)) || []
  plan.push({ ...base, outcome: 'create', matchedBy: null,
    sameNameAs: sameName.length ? fullName(sameName[0]) : null })
}


console.log(`accounts total:                    ${accounts.length}`)
console.log(`accounts with a holder:            ${accounts.length - headless.length}`)
console.log(`accounts with no holder:           ${headless.length}`)
console.log(`  adults to link (person exists):  ${counts.link}`)
console.log(`  adults to create (no person):    ${counts.create}`)
console.log(`  left for a human (review):       ${counts.review}`)
console.log('\nsamples:')
for (const entry of plan.filter(item => item.outcome === 'create').slice(0, 6)) {
  console.log(`  create  ${entry.name}${entry.email ? ` <${entry.email}>` : ''}  students on the account: ${entry.members}`)
}
for (const entry of plan.filter(item => item.outcome === 'link').slice(0, 6)) {
  console.log(`  link    ${entry.personName} (${entry.matchedBy})`)
}
for (const entry of plan.filter(item => item.outcome === 'review').slice(0, 8)) {
  console.log(`  review  ${entry.name || entry.email || entry.accountId}  ${entry.reason}`)
}
const byReason = new Map()
for (const entry of plan.filter(item => item.outcome === 'review')) byReason.set(entry.reason, (byReason.get(entry.reason) || 0) + 1)
console.log('\nheld for a human, by reason:')
for (const [reason, count] of [...byReason].sort((left, right) => right[1] - left[1])) {
  console.log(`  ${String(count).padStart(3)}  ${reason}`)
}
const sameName = plan.filter(entry => entry.outcome === 'create' && entry.sameNameAs)
console.log(`\ncreates naming a person already on file under a different email: ${sameName.length}`)
for (const entry of sameName.slice(0, 6)) console.log(`  = ${entry.name} (existing person: ${entry.sameNameAs})`)

// An address that shares nothing with the name on the account is worth a look before
// it becomes a person: it may be a relative's address, or the wrong family's.
const nameTokens = entry => new Set(nameKey(entry.name).split(' ').filter(Boolean))
const mismatched = plan.filter(entry => {
  if (entry.outcome !== 'create' || !entry.email) return false
  const local = emailKey(entry.email).split('@')[0].replace(/[^a-z0-9]/g, '')
  return ![...nameTokens(entry)].some(token => token.length > 2 && local.includes(token))
})
console.log(`\ncreates whose email does not resemble the name: ${mismatched.length}`)
for (const entry of mismatched.slice(0, 8)) console.log(`  ? ${entry.name} <${entry.email}>  students: ${entry.members}`)

const sqlQuote = value => `'${String(value).replace(/'/g, "''")}'`
const calls = plan
  .filter(entry => entry.outcome === 'link' || entry.outcome === 'create')
  .map(entry => {
    const email = entry.email ? sqlQuote(entry.email) : 'null'
    // Slot 0 is the adult the family is billed to; the first holder becomes primary.
    return `select public.ensure_family_guardian(${sqlQuote(TENANT_ID)}, ${sqlQuote(entry.accountId)}, ${sqlQuote(entry.name || entry.email)}, 'Account holder', 0, ${email}, 'family-repair');`
  })

if (WRITE_SQL) {
  mkdirSync('supabase/data-fixes', { recursive: true })
  const header = [
    '-- Generated by scripts/migrations/repair-headless-family-holders.mjs',
    `-- ${counts.link} links, ${counts.create} creates, ${counts.review} held for review.`,
    '-- Every call is idempotent: ensure_family_guardian only creates what is missing and',
    '-- links it. It never updates, repoints or deletes a person, and the',
    '-- account_holder_must_be_adult trigger refuses a learner.',
    '-- The adult is matched by the email the account records, else by exact name.',
    '',
  ].join('\n')
  writeFileSync(OUT, `${header}${calls.join('\n')}\n`)
  console.log(`\nwrote ${calls.length} calls to ${OUT}`)
}

if (!APPLY) {
  console.log('\nDry run. Nothing was written to the database.')
  process.exit(0)
}

let linked = 0
for (const entry of plan.filter(item => item.outcome === 'link' || item.outcome === 'create')) {
  const { error } = await supabase.rpc('ensure_family_guardian', {
    p_tenant: TENANT_ID, p_account: entry.accountId, p_name: entry.name || entry.email,
    p_relationship: 'Account holder', p_slot: 0, p_email: entry.email || null, p_source: 'family-repair',
  })
  if (error) { console.error(`failed for ${entry.name || entry.email}: ${error.message}`); continue }
  linked += 1
}
console.log(`\nLinked ${linked} adults.`)
