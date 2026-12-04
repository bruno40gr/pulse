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
  const pageSize = Math.min(Math.max(Number(params.get('page_size')) || 25, 1), 100)
  const query = (params.get('query') || '').trim().slice(0, 120)
  const sort = params.get('sort') === 'name_desc' ? 'name_desc' as const : 'name' as const
  const status = (params.get('status') || '').trim().slice(0, 40)
  try {
    const [peopleResult, studentsResult, accountsResult, holdersResult, linksResult] = await Promise.all([
      supabaseAdmin.from('people').select('id,tenant_id,first_name,last_name,email,phone,custom_fields').eq('tenant_id', tenantId),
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
        account_holders: accountHolders.flatMap(holder => holder.person_id
          ? [{ person_id: String(holder.person_id), account_id: String(holder.account_id), name: nameById.get(String(holder.person_id)) || null }]
          : []),
      }
    })
    const result = buildFamilyPage(rows, page, pageSize, { query, sort, status })
    return NextResponse.json({ ...result, contacts: await pageContacts(result.groups, rows, students, nameById, tenantId) }, { headers })
  } catch {
    return NextResponse.json({ error: 'Contacts could not be loaded.' }, { status: 503, headers })
  }
}

/** Enrollments for the page's people only; they never travel with the full roster. */
async function pageContacts(groups: { memberIds: string[] }[], rows: ThinPerson[], students: Row[],
  nameById: Map<string, string>, tenantId: string) {
  const pageIds = [...new Set(groups.flatMap(group => group.memberIds))]
  const contacts = rows.filter(row => pageIds.includes(row.id))
  const studentIds = students.filter(student => pageIds.includes(String(student.person_id))).map(student => String(student.id))
  const enrollments: Row[] = []
  if (studentIds.length) {
    const { data, error } = await supabaseAdmin.from('enrollments')
      .select('id,student_id,instrument,service_type,plan_name,session_name,instructor_person_id')
      .eq('tenant_id', tenantId).in('student_id', studentIds)
    if (error) throw error
    enrollments.push(...((data || []) as Row[]))
  }
  const studentPerson = new Map(students.map(student => [String(student.id), String(student.person_id)]))
  return contacts.map(contact => ({
    ...contact,
    profile_enrollments: enrollments.filter(enrollment => studentPerson.get(String(enrollment.student_id)) === contact.id)
      .map(enrollment => ({
        id: String(enrollment.id), instrument: enrollment.instrument ?? null, service_type: enrollment.service_type ?? null,
        plan_name: enrollment.plan_name ?? null, session_name: enrollment.session_name ?? null,
        instructor_person_id: enrollment.instructor_person_id ?? null,
        instructor: enrollment.instructor_person_id ? nameById.get(String(enrollment.instructor_person_id)) ?? null : null,
      })),
  }))
}

