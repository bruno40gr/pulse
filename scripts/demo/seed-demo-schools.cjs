/* Seeds the two demo schools into the demo (staging) database only.
 * Usage: node scripts/demo/seed-demo-schools.cjs <path-to-staging.env> [--apply]
 * Without --apply it prints what would be written and touches nothing. */
'use strict'

const fs = require('node:fs')
const { parseEnv } = require('node:util')
const { createClient } = require('@supabase/supabase-js')
const { SCHOOLS, buildDemoSchool } = require('./demo-schools.cjs')

const DEMO_DATABASE = 'xpnygavujqmzkdmcktdm.supabase.co'

async function main() {
  const envPath = process.argv[2]
  const apply = process.argv.includes('--apply')
  if (!envPath) throw new Error('Pass the demo database env file (staging.env)')
  const env = parseEnv(fs.readFileSync(envPath, 'utf8'))
  const host = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname
  if (host !== DEMO_DATABASE) throw new Error(`Refusing non-demo database: ${host}`)
  if (env.CRM_SUPABASE_URL && new URL(env.CRM_SUPABASE_URL).hostname !== DEMO_DATABASE) throw new Error('CRM target must be the demo database')
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  const { data: tenants, error } = await db.from('tenants').select('id,name,is_demo')
  if (error) throw new Error(`Tenant read failed (${error.code})`)
  const planned = []
  for (const [kind, school] of Object.entries(SCHOOLS)) {
    const tenant = tenants.find(item => item.id === school.tenantId)
    if (!tenant) throw new Error(`Demo tenant missing: ${kind}`)
    if (tenant.is_demo !== true) throw new Error(`Refusing non-demo tenant: ${tenant.name}`)
    const built = buildDemoSchool(kind)
    const { data: existing, error: readError } = await db.from('academy_workspaces').select('revision').eq('tenant_id', school.tenantId).maybeSingle()
    if (readError) throw new Error(`Workspace read failed (${readError.code})`)
    const revision = Number(existing?.revision || 0) + 1
    const state = built.state
    planned.push({ kind, tenant, school, revision, state })
    const students = state.snapshot.data.students.length
    const lessons = state.snapshot.data.lessons.length
    console.log(`${kind}: ${school.schoolName} -> tenant ${school.tenantId} (${tenant.name}) revision ${revision}`)
    console.log(`  services ${state.setup.services.length}, teachers ${state.setup.teachers.length}, students ${students}, accounts ${state.snapshot.data.accounts.length}, lessons ${lessons}, invoices ${state.snapshot.data.invoices.length}, makeups ${state.snapshot.makeups.items.length}`)
    console.log(`  groups ${state.setup.groupTypes.map(type => type.values.name).join(', ')} | events ${state.setup.eventTypes.map(type => type.values.name).join(', ')}`)
  }
  if (!apply) {
    console.log('Dry run. Re-run with --apply to write these workspaces.')
    return
  }
  for (const item of planned) {
    const { error: writeError } = await db.from('academy_workspaces').upsert({
      tenant_id: item.school.tenantId,
      revision: item.revision,
      state: item.state,
      updated_at: new Date().toISOString(),
      updated_by: null,
    }, { onConflict: 'tenant_id' })
    if (writeError) throw new Error(`Workspace write failed (${writeError.code})`)
    console.log(`written: ${item.kind} revision ${item.revision}`)
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
