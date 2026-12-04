// Read-only: which family accounts have no adult on them?
//
// A family account is "headless" when nothing is in account_holders for it. The CSV
// roster import (app/api/contacts/route.ts) was the only path that created an account
// without writing a holder, so these are mostly its output: the file named an adult in
// its account-holder columns, the account was created from those columns, and the adult
// was never created or linked.
//
//   node scripts/diagnostics/headless-family-accounts.mjs [--limit 12]
//
// Prints account name, whether an email is recorded, the students on it, and whether a
// person with that name even exists. Writes nothing.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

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
const LIMIT = Number((process.argv.find(arg => arg.startsWith('--limit')) || '').split('=')[1]) || 12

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

const nameKey = value => (typeof value === 'string' ? value : '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const fullName = person => `${person.first_name || ''} ${person.last_name || ''}`.trim()

const [accounts, holders, students, people] = await Promise.all([
  readAll('accounts', 'id,name,email,phone,created_at'),
  readAll('account_holders', 'account_id,person_id'),
  readAll('students', 'id,person_id,account_id'),
  readAll('people', 'id,first_name,last_name,email'),
])

const held = new Set(holders.map(holder => holder.account_id))
const personById = new Map(people.map(person => [person.id, person]))
const peopleByName = new Map()
for (const person of people) {
  const key = nameKey(fullName(person))
  if (key) peopleByName.set(key, [...(peopleByName.get(key) || []), person])
}
const studentsByAccount = new Map()
for (const student of students) {
  if (!student.account_id) continue
  studentsByAccount.set(student.account_id, [...(studentsByAccount.get(student.account_id) || []), student])
}

const headless = accounts.filter(account => !held.has(account.id))
const withStudents = headless.filter(account => studentsByAccount.has(account.id))
const withEmail = headless.filter(account => (account.email || '').trim())

console.log(`accounts total:              ${accounts.length}`)
console.log(`accounts with a holder:      ${accounts.length - headless.length}`)
console.log(`accounts with no holder:     ${headless.length}`)
console.log(`  with students on them:     ${withStudents.length}`)
console.log(`  with an email recorded:    ${withEmail.length}`)
console.log('')

// Three different situations hide behind "no holder", and they need different treatment.
const selfPay = []
const adultOnFile = []
const adultMissing = []
for (const account of withStudents) {
  const kids = studentsByAccount.get(account.id) || []
  const kidNames = new Set(kids.map(student => nameKey(fullName(personById.get(student.person_id) || {}))))
  const matches = peopleByName.get(nameKey(account.name)) || []
  if (kidNames.has(nameKey(account.name))) selfPay.push({ account, matches })
  else if (matches.length === 1) adultOnFile.push({ account, matches })
  else adultMissing.push({ account, matches })
}
console.log(`the account is one of its own students:   ${selfPay.length}  (a single-person family named after the student)`)
console.log(`the named adult exists, just not linked:  ${adultOnFile.length}  (a link, no new person)`)
console.log(`the named adult was never created:        ${adultMissing.length}  (the parent is missing entirely)`)
console.log('')

for (const account of withStudents.slice(0, LIMIT)) {
  const kids = (studentsByAccount.get(account.id) || []).map(student => fullName(personById.get(student.person_id) || {}) || '(unnamed)')
  const matches = peopleByName.get(nameKey(account.name)) || []
  const adult = matches.length === 0
    ? 'no person with that name'
    : matches.length === 1
      ? `person exists: ${fullName(matches[0])}${matches[0].email ? '' : ', no email'}`
      : `${matches.length} people share that name`
  console.log(`- ${account.name || '(no name)'}${account.email ? '' : '  [no email]'}`)
  console.log(`    created ${(account.created_at || '').slice(0, 10) || '—'}   students: ${kids.join(', ')}`)
  console.log(`    adult: ${adult}`)
}
console.log(`\nNothing was written.`)
