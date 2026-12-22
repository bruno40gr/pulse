import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { buildFamilyPage, type ThinPerson } from '@/lib/contact-family-page'
import { contactSubscriptions, type SubscriptionTeacher } from '@/lib/contact-subscriptions'
import { contactRelationshipBadges } from '@/lib/contact-relationship'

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
  const hasPermission = (permission: string) => access.context?.roleKey === 'owner' || Boolean(access.context?.permissions.has(permission))
  const canReadNotes = !access.context || hasPermission(PERMISSIONS.notesRead) || hasPermission(PERMISSIONS.notesManage)
  const params = new URL(request.url).searchParams
  const page = Math.max(Number(params.get('page')) || 1, 1)
  // Match the table's default: a request without a page size must not show a quarter page.
  const pageSize = Math.min(Math.max(Number(params.get('page_size')) || 100, 1), 250)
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
    // Bulk reads page through every row: PostgREST stops at 1000, and a missing
    // page would silently drop families from the list.
    // None of these reads needs another's answer, so they travel together. They used
    // to be four, then three in series, which is a second and third round trip spent
    // waiting on nothing.
    const [people, students, accounts, holders, instructors, enrollments, funding] = await Promise.all([
      readAll('people', 'id,tenant_id,first_name,last_name,email,phone,custom_fields,date_of_birth', tenantId, ['last_name', 'first_name', 'id']),
      readAll('students', 'id,person_id,account_id,client_status', tenantId, ['id']),
      readAll('accounts', 'id,name,email,phone', tenantId, ['id']),
      readAll('account_holders', 'account_id,person_id,is_primary,relationship', tenantId, ['account_id', 'person_id']),
      // Teachers are contacts too: without their instructor id the row cannot show
      // the Instructor badge, which is how staff are told apart from families.
      readAll('instructors', 'id,person_id', tenantId, ['id']),
      // Thin enrollments power the programme/instructor filters, and a filter decides
      // which families match, so this read stays tenant-wide until the page is
      // resolved in the database rather than after it.
      readAll('enrollments', 'id,student_id,status,instrument,service_type,plan_name,session_name,instructor_person_id,lesson_day,lesson_time,custom_fields', tenantId, ['id']),
      // An archived funding case is not funding. The flat endpoint has always excluded
      // them, so the two views disagreed: a family read as funded here and not there.
      readAll('funding_cases', 'student:students(person_id)', tenantId, ['id'], { liveOnly: true }),
    ])
    const nameById = new Map(people.map(person => [String(person.id), `${person.first_name || ''} ${person.last_name || ''}`.trim()]))
    // A co-holder who is a real person still needs a row with somewhere to reach them.
    const personById = new Map(people.map(person => [String(person.id), person]))
    const teachers = new Map<string, SubscriptionTeacher>(people.map(p => [String(p.id), {
      id: String(p.id), first_name: String(p.first_name || ''), last_name: String(p.last_name || ''),
      custom_fields: p.custom_fields as Record<string, unknown> | null,
    }]))
    const studentByPerson = new Map(students.map(student => [String(student.person_id), student]))
    const holdersByAccount = new Map<string, Row[]>()
    for (const holder of holders) {
      const accountId = String(holder.account_id)
      holdersByAccount.set(accountId, [...(holdersByAccount.get(accountId) || []), holder])
    }
    const instructorByPerson = new Map(instructors.map(instructor => [String(instructor.person_id), String(instructor.id)]))
    const studentPerson = new Map(students.map(student => [String(student.id), String(student.person_id)]))
    const enrollmentsByPerson = new Map<string, Row[]>()
    for (const enrollment of enrollments) {
      const personId = studentPerson.get(String(enrollment.student_id))
      if (personId) enrollmentsByPerson.set(personId, [...(enrollmentsByPerson.get(personId) || []), enrollment])
    }
    const fundedIds = new Set<string>()
    for (const case_ of funding) {
      const list = Array.isArray(case_.student) ? case_.student : case_.student ? [case_.student] : []
      for (const student of list as Array<{ person_id?: string | null }>) if (student?.person_id) fundedIds.add(student.person_id)
    }
    const profilePlans = (plans: Parameters<typeof contactSubscriptions>[0], history = false) =>
      contactSubscriptions(plans, teachers, history).map(plan => ({ ...plan,
        appointment_class_name: plan.appointment_class_name == null ? null : String(plan.appointment_class_name),
      }))
    const rows: ThinPerson[] = people.map(person => {
      const student = studentByPerson.get(String(person.id))
      const accountId = student?.account_id ? String(student.account_id) : null
      const accountHolders = accountId ? (holdersByAccount.get(accountId) || []) : []
      const primary = accountHolders.find(holder => holder.is_primary === true)
      const account = accountId ? accounts.find(candidate => String(candidate.id) === accountId) : undefined
      const accountName = accountId ? String(account?.name || '') : ''
      // The family row shows the account's email and phone, so a search has to read them
      // too — otherwise the values on screen cannot be found by typing them.
      const accountEmail = accountId && typeof account?.email === 'string' ? account.email : null
      const accountPhone = accountId ? String(account?.phone || '') || null : null
      const personEnrollments = enrollmentsByPerson.get(String(person.id)) || []
      const plans = personEnrollments.filter(e => e.student_id === student?.id).map(e => ({
        id: String(e.id), status: String(e.status || ''), instrument: String(e.instrument || '') || null,
        plan_name: String(e.plan_name || '') || null, session_name: String(e.session_name || '') || null,
        service_type: String(e.service_type || '') || null, instructor_person_id: String(e.instructor_person_id || '') || null,
        lesson_day: String(e.lesson_day || '') || null, lesson_time: String(e.lesson_time || '') || null,
        custom_fields: e.custom_fields as Record<string, unknown> | null,
      }))
      return {
        id: String(person.id), tenant_id: String(person.tenant_id),
        first_name: String(person.first_name || ''), last_name: String(person.last_name || ''),
        email: typeof person.email === 'string' ? person.email : null,
        phone: typeof person.phone === 'string' ? person.phone : null,
        custom_fields: (person.custom_fields && typeof person.custom_fields === 'object') ? person.custom_fields as Record<string, unknown> : {},
        account_id: accountId,
        is_student: student ? true : undefined,
        staff_id: instructorByPerson.get(String(person.id)) ?? null,
        student_id: student ? String(student.id) : null,
        // Enrolled / Disenrolled / À la carte / Service client come from the same
        // recorded enrollments the flat endpoint reads, so both views agree.
        relationship_badges: contactRelationshipBadges({ enrollments: personEnrollments.map(enrollment => ({
          status: enrollment.status ? String(enrollment.status) : null,
          plan_name: enrollment.plan_name ? String(enrollment.plan_name) : null,
          session_name: enrollment.session_name ? String(enrollment.session_name) : null,
          service_type: enrollment.service_type ? String(enrollment.service_type) : null,
          instrument: enrollment.instrument ? String(enrollment.instrument) : null,
        })) }),
        account_holder_person_id: primary?.person_id ? String(primary.person_id) : null,
        account_holder_name: accountName || null,
        account_holder_email: accountEmail,
        account_holder_phone: accountPhone,
        // Sent only when the account really has holder rows. An explicit empty list
        // means "these are the holders, there are none" (lib/family-account.ts), which
        // hides the adult a legacy account still names — so a family whose holder was
        // never created showed only its student. Omitting the key lets the table fall
        // back to the saved account summary, exactly as the flat endpoint does.
        ...(accountHolders.length ? { account_holders: accountHolders.flatMap(holder => holder.person_id
          ? [{ person_id: String(holder.person_id), account_id: String(holder.account_id),
            name: nameById.get(String(holder.person_id)) || null,
            email: personById.get(String(holder.person_id))?.email || null,
            phone: personById.get(String(holder.person_id))?.phone || null,
            is_primary: holder.is_primary === true }]
          : []) } : {}),
        client_status: student?.client_status ? String(student.client_status) : null,
        date_of_birth: typeof person.date_of_birth === 'string' ? person.date_of_birth : null,
        funded: fundedIds.has(String(person.id)),
        profile_enrollments: profilePlans(plans),
        profile_ended_enrollments: profilePlans(plans, true),
      }
    })
    const result = buildFamilyPage(rows, page, pageSize, { query, sort, status, filters })
    return NextResponse.json({ ...result, contacts: pageRows(result.groups, rows) }, { headers: {
      ...headers,
      // The table gates every edit affordance on these, so this route must answer them
      // exactly as the flat endpoint does or the panel opens read-only.
      'X-Contacts-Can-Edit': String(hasPermission(PERMISSIONS.contactsManage)),
      'X-Contacts-Can-Read-Notes': String(canReadNotes),
      'X-Contacts-Can-Edit-Notes': String(hasPermission(PERMISSIONS.notesManage)),
    } })
  } catch (error) {
    console.error('[contacts.families]', error)
    return NextResponse.json({ error: 'Contacts could not be loaded.' }, { status: 503, headers })
  }
}

/** Every row for the tenant, read in 1000-row pages in a stable order. */
async function readAll(table: string, columns: string, tenantId: string, order: string[], options: { liveOnly?: boolean } = {}) {
  const rows: Row[] = []
  for (let offset = 0; ; offset += 1000) {
    let query = supabaseAdmin.from(table).select(columns).eq('tenant_id', tenantId)
    for (const column of order) query = query.order(column, { ascending: true })
    if (options.liveOnly) query = query.is('archived_at', null)
    const { data, error } = await query.range(offset, offset + 999)
    if (error) throw error
    const page = (data || []) as unknown as Row[]
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

/** The page's people, already carrying their thin enrollments. */
function pageRows(groups: { memberIds: string[] }[], rows: ThinPerson[]) {
  const pageIds = new Set(groups.flatMap(group => group.memberIds))
  return rows.filter(row => pageIds.has(row.id))
}

