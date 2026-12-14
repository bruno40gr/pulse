#!/usr/bin/env node
/**
 * Repair the families the client export never carried: promote a lead's phone onto the person once they
 * become a client, and fill the two numbers that only the older client export held.
 *
 *   node --env-file=.env.local scripts/repair-missing-phones.mjs [--write]
 *
 * Blanks only; never overwrites a number that already exists.
 */
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// Numbers that only the 25 Sept client export held.
const FROM_CLIENT_EXPORT = { 'Savanah Hansen': '+19163000604', 'Matteus Ramos': '+19256993911' }

const normalise = raw => {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

const people = (await client.from('people').select('id,first_name,last_name,email,phone').eq('tenant_id', TENANT)).data || []
const leads = (await client.from('crm_contacts').select('id,full_name,email,phone,contact_kind,lifecycle_stage').eq('tenant_id', TENANT)).data || []
const byEmail = new Map(people.filter(p => p.email).map(p => [String(p.email).toLowerCase(), p]))

const changes = []
// 1. A lead that became a client: the person exists, the number stayed behind in the lead.
for (const lead of leads) {
  const person = lead.email ? byEmail.get(String(lead.email).toLowerCase()) : null
  if (!person || person.phone) continue
  const phone = normalise(lead.phone)
  if (!phone) continue
  changes.push({ person, phone, why: `lead ${lead.lifecycle_stage || 'lead'} carried ${lead.phone}` })
}
// 2. The two the client export held but the transaction source did not.
for (const person of people) {
  if (person.phone) continue
  const name = `${person.first_name} ${person.last_name}`.trim()
  const phone = FROM_CLIENT_EXPORT[name]
  if (phone) changes.push({ person, phone, why: '25 Sept client export' })
}

const unique = [...new Map(changes.map(item => [item.person.id, item])).values()]
console.log(`numbers to add: ${unique.length}`)
for (const item of unique) console.log(`  ${item.person.first_name} ${item.person.last_name} → ${item.phone}   (${item.why})`)
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

let saved = 0
for (const item of unique) {
  const result = await client.from('people').update({ phone: item.phone }).eq('tenant_id', TENANT).eq('id', item.person.id)
  if (result.error) console.error('  FAILED', item.person.first_name, result.error.message)
  else saved += 1
}
console.log(`\nupdated ${saved} of ${unique.length}`)
