#!/usr/bin/env node
/**
 * Record the commitments review the admin duty writer demands: one entry per calendar series, with its
 * service and the fact that a session needs both a student and an instructor in the room.
 *
 *   node --env-file=.env.local scripts/apply-commitments-review.mjs [--write]
 *
 * Requires migration 202612080003 (operational_series_review), because the series table is sealed.
 * The review is a governance statement, so it prints exactly what it will assert before writing.
 */
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const { data: workspace, error } = await client.from('academy_workspaces').select('state,revision').eq('tenant_id', TENANT).single()
if (error) { console.error('cannot read the school:', error.message); process.exit(1) }
const setup = workspace.state.setup
const serviceIds = new Set((setup.services || []).map(item => item.id))

const { data: owners } = await client.from('tenant_memberships').select('id,person_id,roles!inner(key)').eq('tenant_id', TENANT).eq('status', 'active').eq('roles.key', 'owner')
const people = await client.from('people').select('id,first_name,last_name').eq('tenant_id', TENANT)
const actor = owners.find(row => {
  const human = people.data?.find(item => item.id === row.person_id)
  return `${human?.first_name || ''} ${human?.last_name || ''}`.toLowerCase().includes('bruno')
})
if (!actor) { console.error('no active owner matching Bruno'); process.exit(1) }

const seriesRead = await client.rpc('operational_series_review', { p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase' })
if (seriesRead.error) {
  console.error('cannot read the series:', seriesRead.error.code, seriesRead.error.message)
  console.error('apply supabase/migrations/202612080003_series_review_read.sql first')
  process.exit(1)
}
const series = Array.isArray(seriesRead.data) ? seriesRead.data : []
console.log(`series: ${series.length}`)

// The service is not a column on the series; it is recorded in the evidence the series was provisioned
// from, which is how each one was created. Series created from an imported enrollment carry no proposal
// at all, so their service is read from the enrollment they belong to instead.
const enrollmentIds = [...new Set(series.map(item => item.enrollment_id).filter(Boolean))]
const { data: enrollmentRows } = enrollmentIds.length
  ? await client.from('enrollments').select('id,custom_fields,instrument').in('id', enrollmentIds)
  : { data: [] }
const enrollmentService = new Map((enrollmentRows || []).map(row => [row.id, row.custom_fields?.service_id || null]))
const serviceOf = item => item.source_evidence?.proposal?.service_id || enrollmentService.get(item.enrollment_id) || null
const withoutService = series.filter(item => !serviceOf(item))
console.log(`series with no service recorded: ${withoutService.length}`)
for (const item of withoutService) console.log('  ', item.id, item.starts_on, '→', item.source_evidence?.kind || 'no evidence')
const unknown = series.filter(item => serviceOf(item) && !serviceIds.has(serviceOf(item)))
console.log(`series whose service is not in the school's catalogue: ${unknown.length}`)
for (const item of unknown.slice(0, 5)) console.log('  ', item.id, '→', serviceOf(item))

const review = series
  .filter(item => serviceOf(item) && serviceIds.has(serviceOf(item)))
  .map(item => ({
    series_id: item.id,
    service_id: serviceOf(item),
    // A session needs the student and the instructor in the room; the proposal records it when known.
    required_people: Math.max(2, Number(item.source_evidence?.proposal?.required_people) || 2),
  }))
console.log(`review entries: ${review.length} (each asserts a student plus an instructor in the room)`)

const policyRow = (setup.calendarPolicy || [])[0]
const policy = (() => { try { return JSON.parse(policyRow?.values?.policy || '{}') } catch { return {} } })()
console.log(`horizon already recorded: ${policy.commitments_reviewed_from || '—'} … ${policy.commitments_reviewed_through || '—'}`)

if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

writeFileSync('/tmp/pulse-setup-before-review.json', JSON.stringify(setup, null, 1))
const nextPolicy = [{ id: policyRow?.id || 'calendar-policy', values: { ...(policyRow?.values || {}), policy: JSON.stringify({ ...policy, series: review }) } }]
const saved = await client.rpc('operational_onboarding_gateway', {
  p_tenant: TENANT, p_actor: actor.id, p_auth_source: 'supabase', p_action: 'save',
  p_revision: workspace.revision, p_setup: { ...setup, calendarPolicy: nextPolicy },
})
if (saved.error) { console.error('save refused:', saved.error.code, saved.error.message); process.exit(1) }
if (saved.data?.conflict) { console.error('revision moved; nothing written'); process.exit(1) }
console.log('review recorded. revision', saved.data?.revision)
