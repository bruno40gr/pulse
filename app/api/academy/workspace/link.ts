import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { staffAliasGroups } from '@/beta-source/lib/staff-avatars'
import { readNativeInstructors } from '@/lib/school-native-instructors'
import { validAcademyWorkspace } from '@/beta-source/lib/academy-workspace-storage'

const GROUPS = staffAliasGroups()
const tidy = (value: string) => value.toLowerCase().replace(/-/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
/** The roster's own name groups decide identity; nothing is inferred beyond them. */
function canonical(value: string) {
  const words = tidy(value)
  for (const group of GROUPS) for (const alias of group) {
    const aliasWords = tidy(alias)
    if (aliasWords.length && aliasWords.every(word => words.includes(word))) return tidy(group[0]).join(' ')
  }
  return words.join(' ')
}

/**
 * Give a configured teacher the staff person's identity so hours and admin time can attach.
 * Only an exact single match, only when nothing references the record, and never a duplicate.
 */
export async function linkConfiguredTeachers(access: { tenantId: string; context: { membershipId: string; authSource: string } | null }, state: Record<string, any>) {
  const teachers: any[] = Array.isArray(state?.setup?.teachers) ? state.setup.teachers : []
  if (!teachers.length || !access.context) return state
  const referenced = new Set<string>([
    ...(state?.snapshot?.data?.lessons || []).map((item: any) => item?.teacherId),
    ...(state?.snapshot?.data?.students || []).flatMap((student: any) => (student?.enrollments || []).map((item: any) => item?.teacherId)),
  ].filter(Boolean) as string[])
  if (!teachers.some(item => !referenced.has(item.id))) return state
  const { data, error } = await supabaseAdmin.rpc('operational_onboarding_gateway', {
    p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource, p_action: 'read',
  })
  if (error || !data?.instructors) return state
  let staff: { id: string; name: string }[]
  try { staff = readNativeInstructors(data.instructors) } catch { return state }
  const used = new Set(teachers.map(item => String(item.id).toLowerCase()))
  const linked = teachers.map(item => {
    if (referenced.has(item.id) || staff.some(person => person.id === String(item.id).toLowerCase())) return item
    const matches = staff.filter(person => canonical(person.name) === canonical(String(item.values?.name || '')))
    if (matches.length !== 1 || used.has(matches[0].id.toLowerCase())) return item
    used.delete(String(item.id).toLowerCase())
    used.add(matches[0].id.toLowerCase())
    return { ...item, id: matches[0].id }
  })
  return { ...state, setup: { ...state.setup, teachers: linked } }
}
