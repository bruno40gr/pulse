#!/usr/bin/env node
/**
 * Fill missing phone numbers from an Opus1 people export, matched exactly and never by guessing.
 *
 *   node --env-file=.env.local scripts/import-opus-phones.mjs <export.csv> [--write]
 *
 * Match order, strongest first: Opus external id → email → exact first+last name (only when unique).
 * Anything ambiguous is reported and left alone. Numbers are normalised to +1XXXXXXXXXX; anything that
 * does not parse is reported, not written.
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const path = process.argv[2]
const WRITE = process.argv.includes('--write')
if (!path) { console.error('usage: node scripts/import-opus-phones.mjs <export.csv> [--write]'); process.exit(2) }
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

/** +1XXXXXXXXXX, or null when the digits do not make a North American number. */
const normalise = raw => {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

const pick = (row, names) => names.map(name => row[name]).find(value => value && value.trim()) || ''
const csv = parseCsv(readFileSync(path, 'utf8'))
const { data: people, error } = await client.from('people').select('id,first_name,last_name,email,phone,custom_fields').eq('tenant_id', TENANT)
if (error) { console.error('cannot read people:', error.message); process.exit(1) }

const byExternal = new Map()
const byEmail = new Map()
const byName = new Map()
for (const person of people) {
  const external = person.custom_fields?.external_id
  if (external) byExternal.set(String(external), person)
  if (person.email) byEmail.set(String(person.email).toLowerCase(), person)
  const key = `${String(person.first_name || '').trim().toLowerCase()} ${String(person.last_name || '').trim().toLowerCase()}`
  byName.set(key, [...(byName.get(key) || []), person])
}

const updates = [], ambiguous = [], unparsed = [], unmatched = [], missing = []
/** Each row carries the client and up to two account managers, each with their own id and phone. */
const candidates = row => {
  const out = [{ external: pick(row, ['Id', 'External id', 'External ID', 'ID', 'id']),
    name: `${pick(row, ['First Name', 'First name'])} ${pick(row, ['Last Name', 'Last name'])}`.trim(),
    email: pick(row, ['Email', 'Email address']),
    rawPhone: pick(row, ['Primary Phone', 'Phone 1', 'Phone 2', 'Phone', 'Phone number', 'Mobile', 'Cell']) }]
  for (const n of [1, 2, 3]) {
    const external = row[`AccountManager ${n} id`]
    const rawPhone = row[`AccountManager ${n} phone 1`] || row[`AccountManager ${n} phone 2`]
    if (!external || !rawPhone) continue
    out.push({ external, name: row[`AccountManager ${n} name`] || '', email: row[`AccountManager ${n} email`] || '', rawPhone })
  }
  return out
}

for (const row of csv) {
  for (const candidate of candidates(row)) {
    const match = (candidate.external && byExternal.get(candidate.external))
      || (candidate.email && byEmail.get(candidate.email.toLowerCase()))
      || (byName.get(candidate.name.toLowerCase())?.length === 1 ? byName.get(candidate.name.toLowerCase())[0] : null)
    if (!match) { unmatched.push(candidate.name); continue }
    if (match.phone) continue
    if (!candidate.rawPhone) continue
    const phone = normalise(candidate.rawPhone)
    if (!phone) { unparsed.push(`${candidate.name}: "${candidate.rawPhone}"`); continue }
    updates.push({ person: match, phone, name: candidate.name, raw: candidate.rawPhone })
  }
}

const unique = [...new Map(updates.map(item => [item.person.id, item])).values()]
console.log(`rows in export: ${csv.length}`)
console.log(`phone numbers to add: ${unique.length} (${updates.length} matches, ${updates.length - unique.length} duplicate rows)`)
for (const item of unique.slice(0, 10)) console.log(`  ${item.name}: ${item.raw} → ${item.phone}`)
if (unique.length > 10) console.log(`  …and ${unique.length - 10} more`)
if (process.env.PHONE_FOCUS) {
  const focus = updates.filter(item => item.name.toLowerCase().includes(process.env.PHONE_FOCUS.toLowerCase()))
  console.log(`\nfocus "${process.env.PHONE_FOCUS}":`, focus.length ? [...new Set(focus.map(item => `${item.name} → ${item.phone}`))].join(', ') : 'not found')
}
if (unparsed.length) console.log(`could not parse (not written): ${unparsed.length}\n  ${unparsed.slice(0, 8).join('\n  ')}`)
if (ambiguous.length) console.log(`ambiguous: ${ambiguous.length}`)
if (unmatched.length) console.log(`no matching person in Pulse: ${unmatched.length}\n  ${unmatched.slice(0, 8).join(', ')}`)
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

let saved = 0
for (const item of unique) {
  const result = await client.from('people').update({ phone: item.phone }).eq('tenant_id', TENANT).eq('id', item.person.id)
  if (result.error) console.error('  FAILED', item.name, result.error.message)
  else saved += 1
}
console.log(`\nupdated ${saved} of ${unique.length}`)
