#!/usr/bin/env node
/**
 * Admin time is work, so it belongs inside the person's availability. Opus recorded it as
 * "unavailable" blocks, which is why the duty writer refuses them as "outside staff availability".
 *
 *   node --env-file=.env.local scripts/apply-admin-availability.mjs [--write]
 *
 * This widens each teacher's availability to include the admin blocks they are already committed to.
 * It never narrows anything.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
writeFileSync('/tmp/pulse-setup-before-availability.json', JSON.stringify(workspace.state.setup, null, 1))
const setup = workspace.state.setup
const teachers = setup.teachers || []
const people = JSON.parse(readFileSync('/tmp/opus-hours.json', 'utf8'))

const tokens = name => name.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean)
const match = name => {
  const [first] = tokens(name)
  const last = tokens(name).at(-1)
  return teachers.find(t => (t.values?.name || '').trim().toLowerCase() === name.toLowerCase())
    || teachers.find(t => { const p = tokens(t.values?.name || ''); return p[0] === first && p.at(-1) === last })
    || teachers.find(t => { const p = tokens(t.values?.name || ''); return p[0]?.[0] === first[0] && p.at(-1) === last })
    || teachers.filter(t => tokens(t.values?.name || '').at(-1) === last)[0]
}
const pulseDay = csvDay => (csvDay + 6) % 7
const mergeBlocks = blocks => {
  const byDay = new Map()
  for (const block of blocks) {
    if (!byDay.has(block.day)) byDay.set(block.day, [])
    byDay.get(block.day).push({ from: block.from, to: block.to })
  }
  const out = []
  for (const [day, list] of byDay) {
    for (const item of [...list].sort((a, b) => a.from - b.from).reduce((acc, cur) => {
      const previous = acc.at(-1)
      if (previous && cur.from <= previous.to) previous.to = Math.max(previous.to, cur.to)
      else acc.push({ ...cur })
      return acc
    }, [])) out.push({ id: crypto.randomUUID(), day, from: item.from, to: item.to })
  }
  return out.sort((a, b) => a.day - b.day || a.from - b.from)
}

const changes = []
const nextTeachers = teachers.map(teacher => {
  const person = people.find(item => match(item.name)?.id === teacher.id)
  if (!person) return teacher
  const existing = JSON.parse(teacher.values?.availability || '[]')
  const admin = person.admin.filter(item => item.weekly).flatMap(item => item.days.map(day => ({ day: pulseDay(day), from: item.from, to: item.to })))
  const merged = mergeBlocks([...existing, ...admin])
  if (JSON.stringify(merged.map(({ day, from, to }) => ({ day, from, to }))) === JSON.stringify(existing.map(({ day, from, to }) => ({ day, from, to })))) return teacher
  const before = existing.reduce((sum, item) => sum + (item.to - item.from), 0) / 60
  const after = merged.reduce((sum, item) => sum + (item.to - item.from), 0) / 60
  changes.push(`${teacher.values?.name}: ${before.toFixed(1)}h → ${after.toFixed(1)}h per week (admin time added)`)
  return { ...teacher, values: { ...teacher.values, availability: JSON.stringify(merged), availabilityWeeks: '[]' } }
})

for (const line of changes) console.log(' ', line)
if (!changes.length) { console.log('nothing to widen'); process.exit(0) }
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

const { data: owners } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
const peopleRows = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const actor = owners.find(row => {
  const human = peopleRows.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!actor) { console.error('no active owner matching Bruno'); process.exit(1) }

const saved = await client.rpc('operational_onboarding_gateway', {
  p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase', p_action: 'save',
  p_revision: workspace.revision, p_setup: { ...setup, teachers: nextTeachers },
})
if (saved.error) { console.error('save refused:', saved.error.code, saved.error.message); process.exit(1) }
if (saved.data?.conflict) { console.error('revision moved; nothing written'); process.exit(1) }
console.log('saved. revision', saved.data?.revision)
