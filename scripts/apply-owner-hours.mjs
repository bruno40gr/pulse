#!/usr/bin/env node
/**
 * Give Bruno and Lorena the same footing as every other teacher record: a location, and for Bruno the
 * band hours he actually works. Nothing here is a special case — a location is required before anyone
 * can be given a duty or a lesson, and availability is the canvas a booking needs.
 *
 *   node --env-file=.env.local scripts/apply-owner-hours.mjs [--write]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// Bruno and Lorena: Monday–Friday 2 pm–9 pm, Saturday 9 am–3 pm, always available.
const WEEK = [
  ...[0, 1, 2, 3, 4].map(day => ({ day, from: 14 * 60, to: 21 * 60 })), // Mon–Fri (Pulse day 0 = Monday)
  { day: 5, from: 9 * 60, to: 15 * 60 }, // Sat
]
const TARGETS = /bruno|lorena/i

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
writeFileSync('/tmp/pulse-setup-before-owners.json', JSON.stringify(workspace.state.setup, null, 1))
const setup = workspace.state.setup
const location = (setup.locations || [])[0]
if (!location) { console.error('no location on the school'); process.exit(1) }

const { data: owners } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
const people = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const actor = owners.find(row => {
  const human = people.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!actor) { console.error('no active owner matching Bruno'); process.exit(1) }

const changes = []
const teachers = (setup.teachers || []).map(teacher => {
  const name = teacher.values?.name || ''
  const values = { ...teacher.values }
  let touched = false
  if (TARGETS.test(name)) {
    const hasLocation = JSON.parse(values.locationIds || '[]').includes(location.id) || values.location === location.id
    if (!hasLocation) { values.locationIds = JSON.stringify([location.id]); values.location = location.id; touched = true; changes.push(`${name}: location → ${location.id}`) }
    const current = JSON.parse(values.availability || '[]')
    if (current.length !== WEEK.length) {
      values.availability = JSON.stringify(WEEK.map(item => ({ id: crypto.randomUUID(), ...item })))
      values.availabilityWeeks = '[]'
      touched = true
      changes.push(`${name}: availability → Mon–Fri 14:00–21:00, Sat 09:00–15:00`)
    }
  }
  return touched ? { ...teacher, values } : teacher
})

for (const line of changes) console.log(' ', line)
if (!changes.length) { console.log('nothing to change'); process.exit(0) }
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

const saved = await client.rpc('operational_onboarding_gateway', {
  p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase', p_action: 'save',
  p_revision: workspace.revision, p_setup: { ...setup, teachers },
})
if (saved.error) { console.error('save refused:', saved.error.code, saved.error.message); process.exit(1) }
if (saved.data?.conflict) { console.error('revision moved; nothing written'); process.exit(1) }
console.log('saved. revision', saved.data?.revision)
