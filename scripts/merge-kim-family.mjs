#!/usr/bin/env node
/**
 * Merge the Kim family: Jayce Kim belongs on the household that Harry K. and Hana Ko hold.
 *
 *   node --env-file=.env.local scripts/merge-kim-family.mjs [--write]
 *
 * Approved by the owner. A merge, not a cleanup: the student moves, the self-holder row goes, and the
 * emptied account is removed only if nothing else still points at it. Every touched row is snapshotted
 * to /tmp first.
 */
import { writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const TENANT = '00000000-0000-0000-0000-000000000001'
const WRITE = process.argv.includes('--write')
const KEEP = '0516c7df-ce5c-475d-9a52-030c821c6e7b' // Harry K. / Hana Ko household
const MERGE = '90574f44-102e-4ac4-8f7d-a3466c6eee11' // Jayce Kim, alone
const JAYCE = 'c1314c29-a20f-4708-8936-4ba40fe8eba1'
const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const students = (await client.from('students').select('*').eq('tenant_id', TENANT).eq('account_id', MERGE)).data || []
const holders = (await client.from('account_holders').select('*').eq('tenant_id', TENANT).eq('account_id', MERGE)).data || []
const account = (await client.from('accounts').select('*').eq('tenant_id', TENANT).eq('id', MERGE)).data?.[0]
const target = (await client.from('accounts').select('*').eq('tenant_id', TENANT).eq('id', KEEP)).data?.[0]
if (!account || !target) { console.error('cannot find both accounts'); process.exit(1) }

console.log(`keeping   ${target.name} (${KEEP})`)
console.log(`merging   ${account.name} (${MERGE})`)
console.log(`students to move: ${students.length}`, students.map(s => s.person_id).join(', '))
console.log(`holder rows to drop: ${holders.length}`, holders.map(h => `${h.person_id} primary=${h.is_primary}`).join(', '))
if (!WRITE) { console.log('\ndry run: nothing written. Re-run with --write.'); process.exit(0) }

writeFileSync('/tmp/kim-merge-snapshot.json', JSON.stringify({ account, target, students, holders }, null, 1))
console.log('snapshot: /tmp/kim-merge-snapshot.json')

for (const student of students) {
  const result = await client.from('students').update({ account_id: KEEP }).eq('tenant_id', TENANT).eq('id', student.id)
  if (result.error) { console.error('  FAILED moving student:', result.error.message); process.exit(1) }
}
console.log(`moved ${students.length} student row(s) into ${target.name}`)

for (const holder of holders) {
  // A student is not their own account holder; the household holds them.
  if (holder.person_id !== JAYCE) continue
  const result = await client.from('account_holders').delete().eq('tenant_id', TENANT).eq('id', holder.id)
  if (result.error) { console.error('  FAILED dropping holder row:', result.error.message); process.exit(1) }
  console.log('dropped Jayce as holder of his own account')
}

const remainingStudents = (await client.from('students').select('id').eq('tenant_id', TENANT).eq('account_id', MERGE)).data || []
const remainingHolders = (await client.from('account_holders').select('id').eq('tenant_id', TENANT).eq('account_id', MERGE)).data || []
if (remainingStudents.length || remainingHolders.length) {
  console.log(`account kept: ${remainingStudents.length} students and ${remainingHolders.length} holders still point at it`)
  process.exit(0)
}
const removed = await client.from('accounts').delete().eq('tenant_id', TENANT).eq('id', MERGE)
if (removed.error) console.error('  account kept — something still references it:', removed.error.message)
else console.log('emptied account removed')

const check = (await client.from('account_holders').select('id').eq('tenant_id', TENANT).eq('account_id', KEEP)).data || []
console.log(`${target.name} now has ${check.length} holders`)
