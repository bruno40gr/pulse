#!/usr/bin/env node
/**
 * Fill missing phone numbers from Opus1 transaction reports, which record the payer on every payment.
 *
 *   node --env-file=.env.local scripts/import-payer-phones.mjs <transactions.csv> [...] [--write]
 *
 * Why this source: the clients report only lists current clients, so a family that converted after that
 * export is invisible — which is exactly how the Sanperio family lost its number. Transactions carry the
 * payer's id, name, email and phone on every invoice, so a paying family cannot be missed.
 *
 * Matches on Opus id (custom_fields.external_id) first, then email. Blanks only; never overwrites.
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const args = process.argv.slice(2)
const WRITE = args.includes('--write')
const files = args.filter(arg => !arg.startsWith('--'))
if (!files.length) { console.error('usage: node scripts/import-payer-phones.mjs <transactions.csv> [...] [--write]'); process.exit(2) }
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
  return body.map(cells => Object.fromEntries(header.map((name, index) => [name.replace(/^\uFEFF/, '').trim(), (cells[index] || '').trim()])))
}
const normalise = raw => {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

const { data: people, error } = await client.from('people').select('id,first_name,last_name,email,phone,custom_fields').eq('tenant_id', TENANT)
if (error) { console.error('cannot read people:', error.message); process.exit(1) }
const byExternal = new Map()
const byEmail = new Map()
for (const person of people) {
  if (person.custom_fields?.external_id) byExternal.set(String(person.custom_fields.external_id), person)
  if (person.email) byEmail.set(String(person.email).toLowerCase(), person)
}

const payers = new Map()
for (const file of files) {
  for (const row of parseCsv(readFileSync(file, 'utf8'))) {
    const phone = normalise(row['Payer Phone'])
    const id = row['Payer ID']
    const email = (row['Payer Email'] || '').toLowerCase()
    if (!phone || (!id && !email)) continue
    payers.set(`${id}|${email}`, { id, email, phone, name: row['Payer Name'] || '' })
  }
}
console.log(`distinct payers with a phone: ${payers.size}`)

const updates = [], unparsed = [], unmatched = []
for (const payer of payers.values()) {
  const match = (payer.id && byExternal.get(payer.id)) || (payer.email && byEmail.get(payer.email)) || null
  if (!match) { unmatched.push(payer.name); continue }
  if (match.phone) continue
  updates.push({ person: match, phone: payer.phone, name: payer.name })
}
const unique = [...new Map(updates.map(item => [item.person.id, item])).values()]
console.log(`phone numbers to add: ${unique.length} (${updates.length} matches, ${updates.length - unique.length} duplicates)`)
for (const item of unique.slice(0, 12)) console.log(`  ${item.name}: → ${item.phone}`)
if (unique.length > 12) console.log(`  …and ${unique.length - 12} more`)
if (unparsed.length) console.log(`unparsed: ${unparsed.length}`)
if (unmatched.length) console.log(`payers with no person in Pulse: ${unmatched.length}`)

if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }
let saved = 0
for (const item of unique) {
  const result = await client.from('people').update({ phone: item.phone }).eq('tenant_id', TENANT).eq('id', item.person.id)
  if (result.error) console.error('  FAILED', item.name, result.error.message)
  else saved += 1
}
console.log(`\nupdated ${saved} of ${unique.length}`)
