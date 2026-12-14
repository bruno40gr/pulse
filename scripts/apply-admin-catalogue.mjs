#!/usr/bin/env node
/**
 * Bring the duty catalogue and staff locations in line with the school's own vocabulary.
 *
 *   node --env-file=.env.local scripts/apply-admin-catalogue.mjs [--write]
 *
 *  - "Enrolments" becomes "Enrollments and Follow-ups" (the same job under two names in Opus)
 *  - "Cover break" becomes "Cover Admin Break" (covering Cohen's break is a job of its own)
 *  - "Audition" is added
 *  - every teacher is assigned to the school's location, which the duty writer requires
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const RENAMES = { 'duty-enrolments': 'Enrollments and Follow-ups', 'duty-cover-break': 'Cover Admin Break' }
const ADDITIONS = [{ id: 'duty-audition', values: { name: 'Audition', enabled: 'Yes' } }]

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
writeFileSync('/tmp/pulse-setup-before-catalogue.json', JSON.stringify(workspace.state.setup, null, 1))
const setup = workspace.state.setup
const location = (setup.locations || [])[0]
if (!location) { console.error('no location on the school'); process.exit(1) }

const changes = []
const duties = (setup.adminResponsibilities || []).map(duty => {
  const name = RENAMES[duty.id]
  if (!name || duty.values?.name === name) return duty
  changes.push(`duty ${duty.id}: "${duty.values?.name}" → "${name}"`)
  return { ...duty, values: { ...duty.values, name } }
})
for (const addition of ADDITIONS) {
  if (duties.some(duty => duty.id === addition.id)) continue
  duties.push(addition)
  changes.push(`duty ${addition.id}: added "${addition.values.name}"`)
}

const teachers = (setup.teachers || []).map(teacher => {
  const values = teacher.values || {}
  const assigned = JSON.parse(values.locationIds || '[]').includes(location.id) || values.location === location.id
  if (assigned) return teacher
  changes.push(`${values.name}: location → ${location.id}`)
  return { ...teacher, values: { ...values, locationIds: JSON.stringify([location.id]), location: location.id } }
})

for (const line of changes) console.log(' ', line)
if (!changes.length) { console.log('nothing to change'); process.exit(0) }
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

const { data: owners } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
const people = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const actor = owners.find(row => {
  const human = people.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!actor) { console.error('no active owner matching Bruno'); process.exit(1) }

const saved = await client.rpc('operational_onboarding_gateway', {
  p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase', p_action: 'save',
  p_revision: workspace.revision, p_setup: { ...setup, adminResponsibilities: duties, teachers },
})
if (saved.error) { console.error('save refused:', saved.error.code, saved.error.message); process.exit(1) }
if (saved.data?.conflict) { console.error('revision moved; nothing written'); process.exit(1) }
console.log('saved. revision', saved.data?.revision)
