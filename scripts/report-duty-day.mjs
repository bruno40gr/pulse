#!/usr/bin/env node
/**
 * Print one day of admin duty cover, read-only, straight from the school's stored setup.
 *
 *   node --env-file=.env.local scripts/report-duty-day.mjs 2026-12-07
 *
 * This is the same loader the API uses, so what you see here is what /api/academy/admin-duties
 * will return. It writes nothing.
 */
import { createClient } from '@supabase/supabase-js'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const date = process.argv[2]
if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
  console.error('usage: node --env-file=.env.local scripts/report-duty-day.mjs YYYY-MM-DD')
  process.exit(2)
}
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const { createHarness } = require('../scripts/security/synthetic-harness.cjs')
const { loadDutyDay } = createHarness().load('lib/admin-duty-day.ts')
const { data, error } = await client.from('academy_workspaces').select('tenant_id').limit(1)
if (error || !data?.length) { console.error('No school workspace found.'); process.exit(1) }
const day = await loadDutyDay({ client, tenantId: data[0].tenant_id, date })
console.log(`${date} · open ${day.hours ? `${String(Math.floor(day.hours.from / 60)).padStart(2, '0')}:${String(day.hours.from % 60).padStart(2, '0')}–${String(Math.floor(day.hours.to / 60)).padStart(2, '0')}:${String(day.hours.to % 60).padStart(2, '0')}` : 'closed'}`)
for (const duty of day.duties) {
  const window = duty.window ? `${String(Math.floor(duty.window.from / 60)).padStart(2, '0')}:${String(duty.window.from % 60).padStart(2, '0')}–${String(Math.floor(duty.window.to / 60)).padStart(2, '0')}:${String(duty.window.to % 60).padStart(2, '0')}` : 'no hours'
  console.log(`\n${duty.name}  ${window}`)
  for (const verdict of duty.verdicts) console.log(`  ${verdict.free ? '✓' : ' '} ${verdict.name.padEnd(18)} ${verdict.reason}`)
}
const clock = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
console.log('\nPeople: arrival to departure, with the breaks the location requires')
for (const person of day.staff) {
  const arrive = person.windows.length ? clock(Math.min(...person.windows.map(w => w.from))) : '—'
  const leave = person.windows.length ? clock(Math.max(...person.windows.map(w => w.to))) : '—'
  const breaks = person.blocks.filter(block => block.kind === 'break').map(block => `${block.label} ${clock(block.from)}–${clock(block.to)}`)
  console.log(`  ${person.name.padEnd(22)} ${arrive}–${leave}  gaps ${person.gaps.length}  ${breaks.length ? breaks.join(', ') : 'no breaks required'}`)
}
