// Consolidate duplicate people onto one canonical record.
//
// Case: the owner's own family. The Opus export named the payer "Lorena (Test)
// Rudha" and also created a second Lorena Rudha as a student, while the staff
// record (academy email, instructor) is the real person. Three rows, one person.
//
// Nothing is merged by name: the ids are stated here, and every reference is
// counted before anything moves. A reference that would break a unique key is
// reported instead of forced.
//
//   node scripts/migrations/consolidate-duplicate-people.mjs          # counts only
//   node scripts/migrations/consolidate-duplicate-people.mjs --apply  # repoint + remove
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const APPLY = process.argv.includes('--apply')
const env = {}
for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].replace(/^"|"$/g, '')
}
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } })
const TENANT_ID = env.CRM_TENANT_ID || '00000000-0000-0000-0000-000000000001'

const CANONICAL = 'f6e72f5e-ddb4-4773-8ac7-1bed0f8b2f54' // Lorena Rudha, academy email, instructor
const DUPLICATES = [
  { id: '90f6e7d3-8929-476a-8748-e1eaf2c490ff', why: 'import copy, holds the adult-learner student row' },
  { id: '896bb319-f34f-4cd4-b5c9-ade1da4f406a', why: '"(Test)" copy created by the guardian backfill' },
]
const NOAH_FAMILY = 'f5bb2f31-aed0-4ce7-8a24-ad4aa40bfdd3'

// Every column that can point at a person, so nothing is orphaned or silently lost.
const REFERENCES = [
  ['students', 'person_id'], ['account_holders', 'person_id'], ['instructors', 'person_id'],
  ['staff', 'person_id'], ['tenant_memberships', 'person_id'], ['band_memberships', 'person_id'],
  ['band_profiles', 'coach_person_id'], ['lead_intakes', 'person_id'], ['messages', 'contact_id'],
  ['native_enrollment_identities', 'person_id'], ['native_enrollment_identities', 'teacher_person_id'],
  ['operational_admin_assignments', 'person_id'], ['operational_calendar_occurrences', 'teacher_person_id'],
  ['operational_calendar_segments', 'teacher_person_id'], ['operational_lesson_attendance', 'marked_by_person_id'],
  ['operational_lesson_attendance', 'student_person_id'], ['operational_lesson_message_drafts', 'author_person_id'],
  ['operational_lesson_message_drafts', 'student_person_id'], ['operational_lesson_notes', 'author_person_id'],
  ['operational_lesson_notes', 'student_person_id'], ['subscription_reconciliation_rows', 'teacher_person_id'],
  ['enrollments', 'instructor_person_id'],
]

const count = async (table, column, id) => {
  const head = (await supabase.from(table).select('*', { count: 'exact', head: true })
    .eq('tenant_id', TENANT_ID).eq(column, id))
  if (!head.error) return head.count || 0
  // Some tables are person-scoped without a tenant column.
  const scoped = await supabase.from(table).select('*', { count: 'exact', head: true }).eq(column, id)
  if (scoped.error) return 0
  return scoped.count || 0
}
const move = async (table, column, from, to) => {
  const attempt = await supabase.from(table).update({ [column]: to })
    .eq('tenant_id', TENANT_ID).eq(column, from)
  if (!attempt.error) return null
  const retry = await supabase.from(table).update({ [column]: to }).eq(column, from)
  return retry.error ? (retry.error.message || 'update refused') : null
}

let moves = 0, blocked = 0
for (const duplicate of DUPLICATES) {
  console.log(`\n${duplicate.id}  ${duplicate.why}`)
  for (const [table, column] of REFERENCES) {
    const n = await count(table, column, duplicate.id)
    if (!n) continue
    if (!APPLY) { console.log(`  ${table}.${column}: ${n}`); moves += n; continue }
    const failure = await move(table, column, duplicate.id, CANONICAL)
    if (failure) { blocked += n; console.log(`  held ${table}.${column}: ${n} — ${failure}`); continue }
    moves += n
    console.log(`  moved ${table}.${column}: ${n}`)
  }
}

// The canonical record must hold the family the "(Test)" copy was primary on.
const { data: holders } = await supabase.from('account_holders')
  .select('person_id,is_primary').eq('tenant_id', TENANT_ID).eq('account_id', NOAH_FAMILY)
const canonicalHolds = (holders || []).some(holder => holder.person_id === CANONICAL)
const needsPrimary = !(holders || []).some(holder => holder.person_id === CANONICAL && holder.is_primary)
console.log(`\nNoah Wong family: canonical holder ${canonicalHolds ? 'present' : 'missing'}${needsPrimary ? ', primary missing' : ''}`)
if (APPLY && !canonicalHolds) {
  const { error } = await supabase.from('account_holders').insert({
    tenant_id: TENANT_ID, account_id: NOAH_FAMILY, person_id: CANONICAL,
    relationship: 'Account holder', is_primary: (holders || []).length === 0,
  })
  if (error) { blocked += 1; console.log(`  held account holder: ${error.message}`) }
  else { moves += 1; console.log('  linked canonical holder to the Noah Wong family') }
}

if (!APPLY) {
  console.log(`\nDry run: ${moves} references would move. Nothing was written.`)
  process.exit(0)
}

// Remove the duplicates only once nothing points at them.
let removed = 0
for (const duplicate of DUPLICATES) {
  let remaining = 0
  for (const [table, column] of REFERENCES) remaining += await count(table, column, duplicate.id)
  if (remaining) { console.log(`kept ${duplicate.id}: ${remaining} references remain`); continue }
  const { error } = await supabase.from('people').delete().eq('tenant_id', TENANT_ID).eq('id', duplicate.id)
  if (error) { console.log(`kept ${duplicate.id}: ${error.message}`); continue }
  removed += 1
  console.log(`removed ${duplicate.id}`)
}
console.log(`\nmoved ${moves}, removed ${removed}, held ${blocked}`)
