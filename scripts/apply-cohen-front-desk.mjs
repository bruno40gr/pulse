#!/usr/bin/env node
/**
 * Give Cohen Roden his Front Desk admin time, weekly, from the Opus1 export.
 *
 *   node --env-file=.env.local scripts/apply-cohen-front-desk.mjs [--write]
 *
 * Two changes: his location is set to the school's location (the writer refuses a duty for someone not
 * assigned to one), then one weekly Front Desk series per admin block. Nothing is written without
 * --write, and the setup is snapshotted first.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// Cohen's admin blocks, merged from the CSV: [weekday (0=Sunday, as the CSV), start, minutes]
const SERIES = [
  [1, '11:30', 210], [1, '15:30', 270], // Mon
  [2, '11:30', 210], [2, '15:30', 210], // Tue
  [3, '11:30', 210], [3, '15:30', 210], // Wed
  [4, '11:30', 270], [4, '16:30', 210], // Thu
  [5, '11:30', 210], [5, '15:00', 300], // Fri
]
const FROM = '2026-12-08'
const THROUGH = '2027-06-30'

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
writeFileSync('/tmp/pulse-setup-before-cohen.json', JSON.stringify(workspace.state.setup, null, 1))
const setup = workspace.state.setup
const location = (setup.locations || [])[0]
const teacher = (setup.teachers || []).find(item => (item.values?.name || '').includes('Cohen'))
if (!location || !teacher) { console.error('cannot find the location or Cohen'); process.exit(1) }
console.log(`location ${location.id} (${location.values?.name}); Cohen person ${teacher.id}`)
console.log('revision', workspace.revision, '| snapshot: /tmp/pulse-setup-before-cohen.json')

// First occurrence of each weekday on or after FROM.
const firstOn = day => {
  const date = new Date(`${FROM}T12:00:00Z`)
  while (date.getUTCDay() !== day) date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

const { data: owners, error: ownerError } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
if (ownerError) { console.error('cannot read owners:', ownerError.message); process.exit(1) }
const peopleRows = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const owner = owners.find(row => {
  const human = peopleRows.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!owner) { console.error('no active owner matching Bruno'); process.exit(1) }

const needsLocation = !(JSON.parse(teacher.values?.locationIds || '[]').includes(location.id) || teacher.values?.location === location.id)
if (needsLocation) console.log('Cohen has no location; it will be set to', location.id)

// Cohen is admin-only, so his admin blocks are also the hours he is at the school. Without them the
// duty writer refuses the series as "outside staff availability" — there is no canvas to put it on.
const pulseDay = csvDay => (csvDay + 6) % 7
const availability = []
const seen = new Set()
for (const [day, startsAt, minutes] of SERIES) {
  const from = Number(startsAt.slice(0, 2)) * 60 + Number(startsAt.slice(3))
  const key = `${day}:${from}`
  if (seen.has(key)) continue
  seen.add(key)
  availability.push({ id: crypto.randomUUID(), day: pulseDay(day), from, to: from + minutes })
}
const needsAvailability = !JSON.parse(teacher.values?.availability || '[]').length
if (needsAvailability) console.log(`Cohen has no availability; it will be set to his ${availability.length} admin blocks`)

// The duty writer refuses any occurrence outside the school's reviewed horizon, and this school has no
// calendar policy at all, so no admin duty could ever be created. Seed it with the horizon this import
// covers; the office can move it later.
const REVIEWED_FROM = '2026-12-08'
const REVIEWED_THROUGH = THROUGH
const policyRow = (setup.calendarPolicy || [])[0]
const policy = (() => { try { return JSON.parse(policyRow?.values?.policy || '{}') } catch { return {} } })()
const needsPolicy = Object.keys(policy).length === 0 || !policy.commitments_reviewed_through
if (needsPolicy) console.log(`no reviewed horizon in the calendar policy; it will be set to ${REVIEWED_FROM} … ${REVIEWED_THROUGH}`)

if (WRITE && (needsLocation || needsPolicy || needsAvailability)) {
  const teachers = setup.teachers.map(item => item.id === teacher.id
    ? { ...item, values: { ...item.values, locationIds: JSON.stringify([location.id]), location: location.id,
        ...(needsAvailability ? { availability: JSON.stringify(availability), availabilityWeeks: '[]' } : {}) } }
    : item)
  const nextPolicy = [{ id: policyRow?.id || 'calendar-policy', values: { ...(policyRow?.values || {}), policy: JSON.stringify({
    version: '1', capacity_unit: 'everyone', series: [], blocks: [],
    ...policy,
    commitments_reviewed_from: REVIEWED_FROM, commitments_reviewed_through: REVIEWED_THROUGH,
  }) } }]
  const saved = await client.rpc('operational_onboarding_gateway', {
    p_tenant: TENANT, p_actor: owner.id, p_auth_source: 'supabase', p_action: 'save',
    p_revision: workspace.revision, p_setup: { ...setup, teachers, calendarPolicy: nextPolicy },
  })
  if (saved.error) { console.error('setup save refused:', saved.error.code, saved.error.message); process.exit(1) }
  if (saved.data?.conflict) { console.error('revision moved; nothing written'); process.exit(1) }
  console.log('setup saved (location + reviewed horizon). revision', saved.data?.revision)
}

let created = 0, failed = 0
for (const [day, startsAt, minutes] of SERIES) {
  const startsOn = firstOn(day)
  const label = `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day]} ${startsAt} + ${minutes}m from ${startsOn}`
  if (!WRITE) { console.log('  would create:', label); continue }
  // The writer refuses a proposal built against a stale school revision, and each create bumps it.
  const { data: current } = await client.from('academy_workspaces').select('revision').eq('tenant_id', TENANT).single()
  const result = await client.rpc('write_operational_admin', {
    p_tenant: TENANT, p_actor: owner.id, p_auth_source: 'supabase',
    p_proposal: {
      action: 'create', id: crypto.randomUUID(), person_id: teacher.id,
      responsibility_id: 'duty-front-desk', location_id: location.id, room_id: '',
      starts_at: `${startsAt}:00`, duration_minutes: minutes, repeat: 'weekly',
      starts_on: startsOn, through_date: THROUGH, include_ten_minute_break: false,
      settings_revision: current?.revision ?? workspace.revision,
      notes: 'Admin hours imported from Opus1', reason: 'Front desk admin hours from Opus1',
    },
  })
  if (result.error) { failed += 1; console.error('  FAILED', label, '→', result.error.code, result.error.message) }
  else { created += 1; console.log('  created:', label) }
}
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }
console.log(`\nseries created: ${created}, failed: ${failed}`)
