import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { readNativeInstructors } from '@/lib/school-native-instructors'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

import { staffAliasGroups } from '@/beta-source/lib/staff-avatars'

const GROUPS = staffAliasGroups()
const tidy = (value: string) => value.toLowerCase().replace(/-/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
/** Two names are the same person only when the roster groups say so, or they read identically. */
function canonical(value: string) {
  const words = tidy(value)
  for (const group of GROUPS) for (const alias of group) {
    const aliasWords = tidy(alias)
    if (aliasWords.length && aliasWords.every(word => words.includes(word))) return tidy(group[0]).join(' ')
  }
  return words.join(' ')
}
function plausible(teacherName: string, personName: string) {
  const a = canonical(teacherName), b = canonical(personName)
  return Boolean(a) && a === b
}

/** Read-only preview of teacher → staff mapping. Writes nothing. */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  if (access.context?.roleKey !== 'owner') return reply({ error: 'Staff mapping requires the account owner.' }, 403)
  const { data, error } = await supabaseAdmin.rpc('operational_onboarding_gateway', {
    p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource, p_action: 'read',
  })
  if (error || !data || !data.setup) return reply({ error: 'Saved school settings are unavailable.' }, 503)
  let instructors
  try { instructors = readNativeInstructors(data.instructors) } catch (cause) {
    return reply({ error: cause instanceof Error ? cause.message : 'Staff identities require review.' }, 422)
  }
  const teachers = Array.isArray((data.setup as Record<string, SetupRecord[]>).teachers) ? (data.setup as Record<string, SetupRecord[]>).teachers : []
  const linked: unknown[] = [], wouldLink: unknown[] = [], needsYou: unknown[] = []
  for (const record of teachers) {
    const name = (record.values?.name || '').trim()
    const person = instructors.find(item => item.id.toLowerCase() === record.id.toLowerCase())
    if (person) { linked.push({ teacher: name, person: person.name, personId: person.id }); continue }
    const matches = instructors.filter(item => plausible(name, item.name))
    if (matches.length === 1) wouldLink.push({ teacher: name, person: matches[0].name, personId: matches[0].id, rule: 'name' })
    else needsYou.push({ teacher: name, teacherId: record.id, reason: matches.length ? 'more than one possible person' : 'no matching person', candidates: matches.map(item => item.name) })
  }
  return reply({ alreadyLinked: linked, wouldLink, needsYou, totals: { teachers: teachers.length, staff: instructors.length } })
}
