#!/usr/bin/env node
/**
 * Every family that cannot be phoned, and every number the Opus export holds for them.
 *
 *   node --env-file=.env.local scripts/report-missing-phones.mjs <clients.csv>
 *
 * Read-only. A family counts as reachable when the account has a phone or any holder does.
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const path = process.argv[2]
if (!path) { console.error('usage: node scripts/report-missing-phones.mjs <clients.csv>'); process.exit(2) }
const TENANT = '00000000-0000-0000-0000-000000000001'
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1 }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(field); field = '' }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (char !== '\r') field += char
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const [header, ...body] = rows.filter(item => item.some(cell => cell.trim() !== ''))
  return body.map(cells => Object.fromEntries(header.map((name, index) => [name.trim(), (cells[index] || '').trim()])))
}
const digits = value => String(value || '').replace(/\D/g, '')

const csv = parseCsv(readFileSync(path, 'utf8'))
const [accounts, students, holders, people] = await Promise.all([
  client.from('accounts').select('id,name,phone').eq('tenant_id', TENANT),
  client.from('students').select('person_id,account_id').eq('tenant_id', TENANT),
  client.from('account_holders').select('account_id,person_id,is_primary').eq('tenant_id', TENANT),
  client.from('people').select('id,first_name,last_name,phone').eq('tenant_id', TENANT),
])
const A = accounts.data || [], S = students.data || [], H = holders.data || [], P = people.data || []
const personById = new Map(P.map(item => [item.id, item]))

// Every phone the export holds, per surname, from both client and account-manager columns.
const bySurname = new Map()
for (const row of csv) {
  const add = (name, phone) => {
    const surname = String(name || '').trim().split(/\s+/).at(-1)?.toLowerCase()
    if (!surname || !digits(phone)) return
    if (!bySurname.has(surname)) bySurname.set(surname, new Set())
    bySurname.get(surname).add(digits(phone))
  }
  add(row['Full Name'], row['Primary Phone'] || row['Phone 1'])
  for (const n of [1, 2]) add(row[`AccountManager ${n} name`], row[`AccountManager ${n} phone 1`] || row[`AccountManager ${n} phone 2`])
}

const unreachable = A.filter(account => {
  const holders = H.filter(item => item.account_id === account.id)
  const reachable = (account.phone && digits(account.phone)) || holders.some(item => digits(personById.get(item.person_id)?.phone))
  return !reachable
})

console.log(`families with no phone anywhere: ${unreachable.length} of ${A.length}\n`)
let recoverable = 0
for (const account of unreachable) {
  const surname = String(account.name || '').replace(/\s*\(account\)\s*$/i, '').trim().split(/\s+/).at(-1)?.toLowerCase()
  const found = [...(bySurname.get(surname) || [])]
  const kids = S.filter(item => item.account_id === account.id).length
  if (found.length) recoverable += 1
  console.log(`${account.name.padEnd(28)} students ${String(kids).padEnd(3)} ${found.length ? `export has: ${found.join(', ')}` : 'export has nothing'}`)
}
console.log(`\nrecoverable from the export: ${recoverable}; nothing in the export: ${unreachable.length - recoverable}`)
console.log(`\npeople with no phone: ${P.filter(item => !item.phone).length} of ${P.length}`)
const studentsNoPhone = P.filter(item => !item.phone && S.some(s => s.person_id === item.id))
console.log(`of those, students (routed to their holder): ${studentsNoPhone.length}`)
