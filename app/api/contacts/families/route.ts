import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { buildFamilyPage, type ThinPerson } from '@/lib/contact-family-page'

const headers = { 'Cache-Control': 'private, no-store' }

type Row = Record<string, unknown>

/**
 * One page of Contact families from thin rows. Enrollments are read only for the
 * people on the page, so the list no longer scales with the school's enrollments.
 * Grouping and one-row-per-person rules are shared with the table itself.
 */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsRead, allowDemo: true })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  const tenantId = access.tenantId
  const params = new URL(request.url).searchParams
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const pageSize = Math.min(Math.max(Number(params.get('page_size')) || 25, 1), 250)
  const query = (params.get('query') || '').trim().slice(0, 120)
  const sort = params.get('sort') === 'name_desc' ? 'name_desc' as const : 'name' as const
  const status = (params.get('status') || '').trim().slice(0, 40)
  // Filter values come from the table's own drawer; anything else is ignored.
  let filters: Record<string, string> = {}
  try {
    const parsed = JSON.parse(params.get('filters') || '{}') as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      filters = Object.fromEntries(Object.entries(parsed as Record<string, unknown>)
        .filter(([key, value]) => typeof value === 'string' && value.trim() && key.length <= 60 && value.length <= 200)
        .slice(0, 20) as [string, string][])
    }
  } catch { filters = {} }
  try {
    const [peopleResult, studentsResult, accountsResult, holdersResult, linksResult] = await Promise.all([
      supabaseAdmin.from('people').select('id,tenant_id,first_name,last_name,email,phone,custom_fields,date_of_birth').eq('tenant_id', tenantId),
      supabaseAdmin.from('students').select('id,person_id,account_id,client_status').eq('tenant_id', tenantId),
      supabaseAdmin.from('accounts').select('id,name').eq('tenant_id', tenantId),
      supabaseAdmin.from('account_holders').select('account_id,person_id,is_primary,relationship').eq('tenant_id', tenantId),
      supabaseAdmin.from('family_account_links').select('family_account_id,member_account_id').eq('tenant_id', tenantId),
    ])
    for (const result of [peopleResult, studentsResult, accountsResult, holdersResult, linksResult]) if (result.error) throw result.error
    const people = (peopleResult.data || []) as Row[]
    const students = (studentsResult.data || []) as Row[]
    const accounts = (accountsResult.data || []) as Row[]
    const holders = (holdersResult.data || []) as Row[]
    const nameById = new Map(people.map(person => [String(person.id), `${person.first_name || ''} ${person.last_name || ''}`.trim()]))
    const studentByPerson = new Map(students.map(student => [String(student.person_id), student]))
    const holdersByAccount = new Map<string, Row[]>()
    for (const holder of holders) {
      const accountId = String(holder.account_id)
      holdersByAccount.set(accountId, [...(holdersByAccount.get(accountId) || []), holder])
    }
    // Thin enrollments power the programme/instructor filters; funding marks the
    // students whose case is open. Neither adds anything to the response payload.
    const studentIds = students.map(student => String(student.id))
    const enrollmentsResult = studentIds.length
      ? await supabaseAdmin.from('enrollments')
        .select('id,student_id,instrument,service_type,plan_name,session_name,instructor_person_id')
        .eq('tenant_id', tenantId).in('student_id', studentIds)
      : { data: [], error: null }
    if (enrollmentsResult.error) throw enrollmentsResult.error
    const enrollments = (enrollmentsResult.data || []) as Row[]
    const studentPerson = new Map(students.map(student => [String(student.id), String(student.person_id)]))
    const enrollmentsByPerson = new Map<string, Row[]>()
    for (const enrollment of enrollments) {
      const personId = studentPerson.get(String(enrollment.student_id))
      if (personId) enrollmentsByPerson.set(personId, [...(enrollmentsByPerson.get(personId) || []), enrollment])
    }
    const fundingResult = await supabaseAdmin.from('funding_cases')
      .select('student:students(person_id)').eq('tenant_id', tenantId).is('archived_at', null)
    const fundedIds = new Set<string>()
    for (const funding of (fundingResult.data || []) as Array<{ student: unknown }>) {
      const list = Array.isArray(funding.student) ? funding.student : funding.student ? [funding.student] : []
      for (const student of list as Array<{ person_id?: string | null }>) if (student?.person_id) fundedIds.add(student.person_id)
    }
    const rows: ThinPerson[] = people.map(person => {
      const student = studentByPerson.get(String(person.id))
      const accountId = student?.account_id ? String(student.account_id) : null
      const accountHolders = accountId ? (holdersByAccount.get(accountId) || []) : []
      const primary = accountHolders.find(holder => holder.is_primary === true)
      const accountName = accountId ? String(accounts.find(account => String(account.id) === accountId)?.name || '') : ''
      return {
        id: String(person.id), tenant_id: String(person.tenant_id),
        first_name: String(person.first_name || ''), last_name: String(person.last_name || ''),
        email: typeof person.email === 'string' ? person.email : null,
        phone: typeof person.phone === 'string' ? person.phone : null,
        custom_fields: (person.custom_fields && typeof person.custom_fields === 'object') ? person.custom_fields as Record<string, unknown> : {},
        account_id: accountId,
        is_student: student ? true : undefined,
        student_id: student ? String(student.id) : null,
        account_holder_person_id: primary?.person_id ? String(primary.person_id) : null,
        account_holder_name: accountName || null,
        client_status: student?.client_status ? String(student.client_status) : null,
        date_of_birth: typeof person.date_of_birth === 'string' ? person.date_of_birth : null,
        funded: fundedIds.has(String(person.id)),
        profile_enrollments: (enrollmentsByPerson.get(String(person.id)) || []).map(enrollment => ({
          id: String(enrollment.id),
          instructor: enrollment.instructor_person_id ? nameById.get(String(enrollment.instructor_person_id)) || null : null,
          service_type: enrollment.service_type ? String(enrollment.service_type) : null,
          instrument: enrollment.instrument ? String(enrollment.instrument) : null,
          session_name: enrollment.session_name ? String(enrollment.session_name) : null,
          plan_name: enrollment.plan_name ? String(enrollment.plan_name) : null,
          instructor_person_id: enrollment.instructor_person_id ? String(enrollment.instructor_person_id) : null,
        })),
        account_holders: accountHolders.flatMap(holder => holder.person_id
          ? [{ person_id: String(holder.person_id), account_id: String(holder.account_id), name: nameById.get(String(holder.person_id)) || null }]
          : []),
      }
    })
    const result = buildFamilyPage(rows, page, pageSize, { query, sort, status, filters })
    return NextResponse.json({ ...result, contacts: pageRows(result.groups, rows) }, { headers })
  } catch {
    return NextResponse.json({ error: 'Contacts could not be loaded.' }, { status: 503, headers })
  }
}

/** The page's people, already carrying their thin enrollments. */
function pageRows(groups: { memberIds: string[] }[], rows: ThinPerson[]) {
  const pageIds = new Set(groups.flatMap(group => group.memberIds))
  return rows.filter(row => pageIds.has(row.id))
}

