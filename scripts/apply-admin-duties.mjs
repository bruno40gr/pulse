#!/usr/bin/env node
/**
 * Put every staff member's allocated admin time on the admin duty calendar, from the Opus1 export.
 *
 *   node --env-file=.env.local scripts/apply-admin-duties.mjs [--write]
 *
 * Weekly blocks become weekly series; a dated block on or after today becomes a one-off. Cohen is
 * skipped because his series were created separately.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const TODAY = '2026-12-08'
const THROUGH = '2027-06-30'
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

/** Which duty a note describes. Order matters: covering a break is checked before the generic rules. */
const RULES = [
  [/cover.*break/i, 'duty-cover-break'],
  [/audition/i, 'duty-audition'],
  [/opening/i, 'duty-opening'],
  [/closing/i, 'duty-closing'],
  [/events?/i, 'duty-events'],
  [/gear|set up|tear down|prep/i, 'duty-gear-prep'],
  [/marketing/i, 'duty-marketing'],
  [/billing/i, 'duty-billing'],
  [/enrol|follow.?up/i, 'duty-enrolments'],
  [/meet|meeting/i, 'duty-meetings'],
]
const dutyFor = note => (RULES.find(([pattern]) => pattern.test(note)) || [null, 'duty-front-desk'])[1]

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
writeFileSync('/tmp/pulse-setup-before-duties.json', JSON.stringify(workspace.state.setup, null, 1))
const setup = workspace.state.setup
const location = (setup.locations || [])[0]
const duties = setup.adminResponsibilities || []
const teachers = setup.teachers || []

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
const firstOn = (day, from) => {
  const date = new Date(`${from}T12:00:00Z`)
  while (date.getUTCDay() !== day) date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}
const clock = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`

const people = JSON.parse(readFileSync('/tmp/opus-hours.json', 'utf8'))
const plan = []
// Opus lists the same admin hour several times, sometimes under different notes, and sometimes nested
// inside a larger block. Merging per person per day gives one series per real stretch of admin time;
// the most specific note decides the duty.
const specificity = note => RULES.findIndex(([pattern]) => pattern.test(note))
for (const person of people) {
  if (/cohen/i.test(person.name)) continue // his series already exist
  const teacher = match(person.name)
  if (!teacher) continue
  const byDay = new Map()
  for (const item of person.admin.filter(entry => entry.weekly)) {
    for (const day of item.days) {
      if (!byDay.has(day)) byDay.set(day, [])
      byDay.get(day).push({ from: item.from, to: item.to, note: item.note })
    }
  }
  for (const [day, list] of byDay) {
    const merged = []
    for (const item of [...list].sort((a, b) => a.from - b.from || a.to - b.to)) {
      const previous = merged.at(-1)
      if (previous && item.from <= previous.to) {
        previous.to = Math.max(previous.to, item.to)
        if (specificity(item.note) !== -1 && (specificity(previous.note) === -1 || specificity(item.note) < specificity(previous.note))) previous.note = item.note
      } else merged.push({ ...item })
    }
    for (const item of merged) {
      plan.push({ kind: 'weekly', teacher, dutyId: dutyFor(item.note), startsOn: firstOn(day, TODAY), startsAt: item.from, minutes: item.to - item.from, note: item.note })
    }
  }
  // A dated block is only worth its own duty when no weekly series already covers that slot.
  for (const item of person.admin.filter(entry => !entry.weekly && entry.date >= TODAY)) {
    const day = new Date(`${item.date}T12:00:00Z`).getUTCDay()
    const covered = (byDay.get(day) || []).some(weekly => weekly.from < item.to && item.from < weekly.to)
    if (covered) continue
    plan.push({ kind: 'once', teacher, dutyId: dutyFor(item.note), startsOn: item.date, startsAt: item.from, minutes: item.to - item.from, note: item.note })
  }
}

const nameOf = id => duties.find(duty => duty.id === id)?.values?.name || id
console.log(`${plan.length} duty blocks\n`)
for (const item of plan) {
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${item.startsOn}T12:00:00Z`).getUTCDay()]
  console.log(`  ${(item.teacher.values?.name || '').padEnd(22)} ${nameOf(item.dutyId).padEnd(28)} ${day} ${clock(item.startsAt).slice(0, 5)} +${item.minutes}m from ${item.startsOn} [${item.kind}]`)
}
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

const { data: owners } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
const peopleRows = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const actor = owners.find(row => {
  const human = peopleRows.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!actor) { console.error('no active owner matching Bruno'); process.exit(1) }

let created = 0, failed = 0
for (const item of plan) {
  const { data: current } = await client.from('academy_workspaces').select('revision').eq('tenant_id', TENANT).single()
  const result = await client.rpc('write_operational_admin', {
    p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase',
    p_proposal: {
      action: 'create', id: crypto.randomUUID(), person_id: item.teacher.id,
      responsibility_id: item.dutyId, location_id: location.id, room_id: '',
      starts_at: clock(item.startsAt), duration_minutes: item.minutes,
      repeat: item.kind, starts_on: item.startsOn,
      through_date: item.kind === 'weekly' ? THROUGH : item.startsOn,
      include_ten_minute_break: false,
      settings_revision: current?.revision ?? workspace.revision,
      notes: item.note.slice(0, 200), reason: 'Allocated admin time imported from Opus1',
    },
  })
  if (result.error) { failed += 1; console.error('  FAILED', item.teacher.values?.name, item.dutyId, item.startsOn, '→', result.error.code, result.error.message) }
  else created += 1
}
console.log(`\ncreated ${created}, failed ${failed}`)
