#!/usr/bin/env node
/** Print every pair of admin duties that claims the same minutes for the same person. */
import { createClient } from '@supabase/supabase-js'
const TENANT = '00000000-0000-0000-0000-000000000001'
const OWNER = process.env.ADMIN_OWNER_MEMBERSHIP || '9c9208c4-cefa-4f85-8d0a-0f04e2cfbd26'
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const read = await client.rpc('operational_admin_gateway', { p_tenant: TENANT, p_actor: OWNER, p_auth_source: 'supabase', p_action: 'read' })
if (read.error) { console.error('cannot read duties:', read.error.message); process.exit(1) }
const { data } = await client.from('academy_workspaces').select('state').eq('tenant_id', TENANT).single()
const nameOf = new Map((data.state.setup.teachers || []).map(t => [t.id, t.values?.name]))
const minutes = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
const assignments = read.data.assignments || []
const byPerson = new Map()
for (const item of assignments) {
  if (!byPerson.has(item.person_id)) byPerson.set(item.person_id, [])
  byPerson.get(item.person_id).push({ ...item, from: minutes(item.starts_at), to: minutes(item.starts_at) + item.duration_minutes })
}
const c = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
let found = 0
for (const [person, list] of byPerson) {
  const dates = new Set(list.flatMap(item => (item.occurrences || []).filter(o => o.status === 'confirmed').map(o => o.date)))
  for (const date of [...dates].sort()) {
    const active = list.filter(item => (item.occurrences || []).some(o => o.date === date && o.status === 'confirmed'))
    for (let i = 0; i < active.length; i += 1) for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i], b = active[j]
      if (a.from < b.to && b.from < a.to) {
        found += 1
        console.log(`${nameOf.get(person) || person}: ${date} ${c(Math.max(a.from, b.from))}–${c(Math.min(a.to, b.to))} — "${a.responsibility_name}" ${c(a.from)}–${c(a.to)} overlaps "${b.responsibility_name}" ${c(b.from)}–${c(b.to)}`)
      }
    }
  }
}
console.log(found ? `\n${found} overlapping pairs` : '\nno overlaps')
