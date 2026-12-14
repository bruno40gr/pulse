#!/usr/bin/env node
/**
 * Write the Opus1 weekly availability into Pulse, through the school's own save gateway.
 *
 *   node --env-file=.env.local scripts/apply-opus-hours.mjs            # dry run: shows what would change
 *   node --env-file=.env.local scripts/apply-opus-hours.mjs --write    # applies it
 *
 * The gateway requires an owner actor, so this identifies as the owner named by OPUS_OWNER (default
 * Bruno). It replaces the whole `setup` object, so the current one is snapshotted to /tmp first and the
 * write is refused if the revision moved underneath us.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const tokens = name => name.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean)
const { data: workspace, error: readError } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (readError) { console.error('cannot read the school:', readError.message); process.exit(1) }
writeFileSync('/tmp/pulse-setup-before-opus.json', JSON.stringify(workspace.state.setup, null, 1))
console.log('snapshot: /tmp/pulse-setup-before-opus.json (revision', workspace.revision, ')')

const teachers = workspace.state.setup.teachers || []
const match = name => {
  const [first, , , ...rest] = tokens(name)
  const last = rest.length ? rest.at(-1) : tokens(name).at(-1)
  return teachers.find(t => (t.values?.name || '').trim().toLowerCase() === name.toLowerCase())
    || teachers.find(t => { const p = tokens(t.values?.name || ''); return p[0] === first && p.at(-1) === last })
    || teachers.find(t => { const p = tokens(t.values?.name || ''); return p[0]?.[0] === first[0] && p.at(-1) === last })
    || teachers.filter(t => tokens(t.values?.name || '').at(-1) === last)[0]
}

/** Pulse stores Monday as day 0; the CSV lists Sunday as 0. */
const pulseDay = csvDay => (csvDay + 6) % 7
const blocksFor = list => {
  const byDay = new Map()
  for (const item of list) for (const day of item.days) {
    if (!byDay.has(day)) byDay.set(day, [])
    byDay.get(day).push({ from: item.from, to: item.to })
  }
  const out = []
  for (const [day, intervals] of byDay) {
    const merged = [...intervals].sort((a, b) => a.from - b.from).reduce((acc, cur) => {
      const prev = acc.at(-1)
      if (prev && cur.from <= prev.to) prev.to = Math.max(prev.to, cur.to)
      else acc.push({ ...cur })
      return acc
    }, [])
    for (const item of merged) out.push({ id: crypto.randomUUID(), day: pulseDay(day), from: item.from, to: item.to })
  }
  return out.sort((a, b) => a.day - b.day || a.from - b.from)
}

const people = JSON.parse(readFileSync('/tmp/opus-hours.json', 'utf8'))
const nextTeachers = teachers.map(teacher => ({ ...teacher, values: { ...teacher.values } }))
const summary = []
for (const person of people) {
  const teacher = match(person.name)
  if (!teacher) { summary.push(`${person.name}: no Pulse teacher record, skipped`); continue }
  const weekly = blocksFor(person.available.filter(item => item.weekly))
  const overrides = person.available.filter(item => !item.weekly && item.date && item.from !== null)
    .map(item => ({ date: item.date, blocks: [{ id: crypto.randomUUID(), day: 0, from: item.from, to: item.to }] }))
  const target = nextTeachers.find(item => item.id === teacher.id)
  if (!weekly.length) { summary.push(`${person.name}: no weekly availability in the CSV, left alone`); continue }
  target.values.availability = JSON.stringify(weekly)
  target.values.availabilityWeeks = '[]'
  target.values.availabilityOverrides = JSON.stringify(overrides)
  summary.push(`${person.name} → ${teacher.values?.name}: ${weekly.length} blocks/week, ${overrides.length} dated`)
}
for (const line of summary) console.log(' ', line)

if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write to apply.'); process.exit(0) }

const { data: owners, error: ownerError } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
if (ownerError) { console.error('cannot read owners:', ownerError.message); process.exit(1) }
const ownerName = process.env.OPUS_OWNER || 'Bruno'
const peopleRows = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const owner = owners.find(row => {
  const human = peopleRows.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes(ownerName.toLowerCase())
})
if (!owner) { console.error(`no active owner matching "${ownerName}"`); process.exit(1) }
console.log(`saving as owner ${ownerName} (membership ${owner.id})`)

const result = await client.rpc('operational_onboarding_gateway', {
  p_tenant: TENANT, p_actor: owner.id, p_auth_source: 'supabase', p_action: 'save',
  p_revision: workspace.revision, p_setup: { ...workspace.state.setup, teachers: nextTeachers },
})
if (result.error) { console.error('save refused:', result.error.code, result.error.message); process.exit(1) }
if (result.data?.conflict) { console.error('revision moved; nothing written. Re-run.', result.data); process.exit(1) }
console.log('saved. new revision:', result.data?.revision)
