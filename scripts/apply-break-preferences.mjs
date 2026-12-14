#!/usr/bin/env node
/**
 * Record what each teacher asked for, from the school's break rulebook:
 *
 *   4 or more hours  = ONE 10-minute break
 *   5 or more hours  = ONE lunch break + ONE 10-minute break
 *   more than 6 hours = ONE lunch break + TWO 10-minute breaks
 *   lunch waived     = still needed past six hours
 *   10-min breaks waived = none at all
 *
 * Every teacher takes their breaks unless they have said otherwise. Two people is not a policy: the
 * preference lives on the teacher's own record and the duty board reads it there.
 *
 *   node --env-file=.env.local scripts/apply-break-preferences.mjs [--write]
 */
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const take = 'no'
const waive = 'yes'
// The rulebook, by the name each person is known by at the school, and the first name on their record
// where the two differ.
const BOOK = [
  ['Alex', waive, waive], // waives both
  ['Alyssa', take, waive], // takes 10-minute breaks, waives lunches
  ['Cohen', waive, take],
  ['Collin', take, waive],
  ['Drew', take, take],
  ['Isaias', take, take],
  ['Jake', take, take, 'Jacob'],
  ['Jess', take, take, 'Jessica'],
  ['Josh', waive, waive],
  ['Mae', waive, take],
  ['Marshall', waive, take],
  ['Noah', waive, waive],
  ['Scott', waive, waive],
  ['Vanessa', take, waive],
  ['Vitto', waive, take],
]

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
const setup = workspace.state.setup

const { data: owners } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
const people = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const actor = owners.find(row => {
  const human = people.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!actor) { console.error('no active owner matching Bruno'); process.exit(1) }

const teachers = setup.teachers || []
const changes = []
const unmatched = []
for (const [name, waivesRests, waivesMeals, recordName = name] of BOOK) {
  const matches = teachers.filter(teacher => (teacher.values?.name || '').toLowerCase().split(/\s+/)[0] === recordName.toLowerCase())
  if (matches.length !== 1) { unmatched.push(`${name} (${matches.length} records)`); continue }
  const teacher = matches[0]
  const values = teacher.values || {}
  if (values.waivesRestBreaks === waivesRests && values.waivesMealBreaks === waivesMeals) continue
  teacher.values = { ...values, waivesRestBreaks: waivesRests, waivesMealBreaks: waivesMeals }
  changes.push(`${values.name}: ${waivesRests === waive ? 'waives' : 'takes'} 10-minute breaks, ${waivesMeals === waive ? 'waives' : 'takes'} lunches`)
}
for (const line of changes) console.log(' ', line)
if (unmatched.length) console.log('not matched to exactly one teacher record:', unmatched.join(', '))
if (!changes.length) { console.log('nothing to change'); process.exit(0) }
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

writeFileSync('/tmp/pulse-setup-before-break-preferences.json', JSON.stringify(setup, null, 1))
const saved = await client.rpc('operational_onboarding_gateway', {
  p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase', p_action: 'save',
  p_revision: workspace.revision, p_setup: { ...setup, teachers },
})
if (saved.error) { console.error('save refused:', saved.error.code, saved.error.message); process.exit(1) }
if (saved.data?.conflict) { console.error('revision moved; nothing written'); process.exit(1) }
console.log('saved. revision', saved.data?.revision)
