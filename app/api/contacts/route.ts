/* eslint-disable @typescript-eslint/no-explicit-any -- TODO(contacts): joined Supabase rows are
   untyped here and the account relation is inferred as both object and array; typing these
   callbacks properly needs a verified row contract, tracked separately from this UI work. */
import { PERMISSIONS } from '@/lib/permissions'
import { sharedFollowUpsEnabled } from '@/lib/shared-follow-up'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { parseCSV, type FieldMapping, type ParsedContact } from '@/lib/csv-parser'
import { resolveInstructor, type ResolvedInstructor } from '@/lib/instructors'
import { enrichDemoContact } from '@/lib/demo-contact-enrichment'
import { getImportProfile, saveImportProfile, classifyStatus } from '@/lib/import-profile'
import { isNonStudentBooking } from '@/lib/contact-kind'
import { contactSubscriptions, currentStudentEnrollments } from '@/lib/contact-subscriptions'
import { currentSubscriptionTeacher } from '@/lib/current-subscription-teacher'
import { readSubscriptionSource } from '@/lib/subscription-source'
import { familyAccountId } from '@/lib/family-account'
import { isLegacyStudentBillingAccount } from '@/lib/legacy-billing-account'
import { holderDisplayPersonId } from '@/lib/holder-display-identity'
import { readFamilyAccountLinks, readDisplayFamilyAccountLinks, readFamilyAccountNames } from '@/lib/family-account-server'
import { contactRelationshipBadges, mergeRelationshipBadges } from '@/lib/contact-relationship'
import { UUID_PATTERN } from '@/lib/band-creation-draft'

type DedupPerson = {
  id: string
  phone: string | null
  email: string | null
  first_name: string | null
  last_name: string | null
  custom_fields: Record<string, unknown> | null
}

type DedupAccount = {
  id: string
  name: string | null
  email: string | null
  phone: string | null
}

type AttendanceEntry = { session_date: string; status: string }

// Merge a new attendance series into an existing one, deduping by session date
// (newer import wins) and returning date-descending order.
function mergeAttendanceEntries(existing: unknown, incoming: AttendanceEntry[]): AttendanceEntry[] {
  const byDate = new Map<string, string>()
  if (Array.isArray(existing)) {
    for (const item of existing) {
      if (item && typeof item === 'object') {
        const rec = item as { session_date?: unknown; status?: unknown }
        if (typeof rec.session_date === 'string' && typeof rec.status === 'string') {
          byDate.set(rec.session_date, rec.status)
        }
      }
    }
  }
  for (const r of incoming) byDate.set(r.session_date, r.status)
  return [...byDate.entries()]
    .map(([session_date, status]) => ({ session_date, status }))
    .sort((a, b) => (a.session_date < b.session_date ? 1 : -1))
}

function normalizePhoneForDedup(value: string | null | undefined): string | null {
  if (!value) return null
  const digits = value.replace(/\D/g, '')
  if (digits.length === 10) return digits
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1)
  if (digits.length >= 7) return digits
  return null
}

function normalizeEmailForDedup(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim().toLowerCase()
  if (!trimmed || trimmed === '-' || trimmed === '—' || trimmed === 'n/a' || trimmed === 'none' || trimmed === 'null') return null
  return trimmed
}

function nameKey(first: string | null | undefined, last: string | null | undefined): string {
  return `${first ?? ''} ${last ?? ''}`.trim().toLowerCase()
}

function accountNameKey(name: string | null | undefined): string {
  if (!name) return ''
  return name.replace(/\s*\(account\)\s*$/i, '').trim().toLowerCase()
}

// Merge multiple session rows for the same student into a single contact,
// keeping the most recent attended date and the union of tags/fields.
function mergeContactRows(rows: ParsedContact[]): ParsedContact {
  const first = rows[0]

  function firstNonBlank<T>(get: (r: ParsedContact) => T | null | undefined): T | null {
    for (const r of rows) {
      const v = get(r)
      if (v !== null && v !== undefined && v !== '') return v as T
    }
    return null
  }

  let lastAttended: string | null = null
  for (const r of rows) {
    if (r.last_attended && (!lastAttended || r.last_attended > lastAttended)) {
      lastAttended = r.last_attended
    }
  }

  const tagSet = new Set<string>()
  for (const r of rows) for (const t of r.tags || []) tagSet.add(t)

  return {
    first_name: firstNonBlank((r) => r.first_name) || first.first_name,
    last_name: firstNonBlank((r) => r.last_name) || first.last_name,
    email: firstNonBlank((r) => (r.email && r.email !== '-' ? r.email : null)),
    phone: firstNonBlank((r) => r.phone),
    account_holder_name: firstNonBlank((r) => r.account_holder_name),
    account_holder_email: firstNonBlank((r) => r.account_holder_email),
    account_holder_phone: firstNonBlank((r) => r.account_holder_phone),
    external_id: firstNonBlank((r) => r.external_id),
    date_of_birth: firstNonBlank((r) => r.date_of_birth),
    instructor: firstNonBlank((r) => r.instructor),
    last_attended: lastAttended,
    session_date: firstNonBlank((r) => r.session_date),
    attendance_status: undefined,
    tags: tagSet.size > 0 ? [...tagSet] : undefined,
    instrument: firstNonBlank((r) => r.instrument),
    service_type: firstNonBlank((r) => r.service_type),
    program: firstNonBlank((r) => r.program),
    plan_name: firstNonBlank((r) => r.plan_name),
    session_name: firstNonBlank((r) => r.session_name),
    band_name: firstNonBlank((r) => r.band_name),
    lesson_day: firstNonBlank((r) => r.lesson_day),
    lesson_time: firstNonBlank((r) => r.lesson_time),
    client_status: firstNonBlank((r) => r.client_status),
  }
}

export async function GET(request: Request) {
  const startedAt = Date.now()
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsRead, allowDemo: true })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const tenantId = access.tenantId
  const hasPermission = (permission: string) => access.context?.roleKey === 'owner' || Boolean(access.context?.permissions.has(permission))
  const canReadNotes = !access.context || hasPermission(PERMISSIONS.notesRead) || hasPermission(PERMISSIONS.notesManage)

  try {
    // Independent reads start after authorization; rows do not depend on profile,
    // funding or staff lookups. Keep the same response and request count.
    const importProfilePromise = getImportProfile(tenantId)
    const fundingPromise = Promise.resolve(supabaseAdmin.from('funding_cases')
      .select('student:students ( person_id )').eq('tenant_id', tenantId).is('archived_at', null))
    const instructorsPromise = Promise.resolve(supabaseAdmin.from('instructors')
      .select('id, person_id').eq('tenant_id', tenantId))
    // Actual schema: people → students → enrollments (instructor_person_id → people)
    // Note history is per contact: the list never ships it. A targeted refresh may
    // ask for the people that actually changed.
    const requestedIds = (new URL(request.url).searchParams.get('ids') || '').split(',')
      .map(value => value.trim()).filter(value => UUID_PATTERN.test(value)).slice(0, 200)
    const data: any[] = []
    for (let offset = 0; ; offset += 1000) {
      let query = supabaseAdmin
        .from('people')
        .select(`
          id, tenant_id, first_name, last_name, phone, email,
          date_of_birth, opted_out, custom_fields, created_at, updated_at,
          students (
            id, client_status, last_attended, message_routing, is_minor, account_id,
            accounts ( id, name, phone, email, created_at ),
            enrollments (
              id, status, instrument, service_type, lesson_day, lesson_time,
              plan_name, session_name, custom_fields, instructor_person_id
            )
          )
        `)
        .eq('tenant_id', tenantId)
      if (requestedIds.length) query = query.in('id', requestedIds)
      const { data: rows, error } = await query.order('last_name', { ascending: true })
        .order('id').range(offset, offset + 999)

      if (error) throw error
      data.push(...(rows || []))
      if ((rows || []).length < 1000) break
    }

    // Bulk-resolve which contacts already have an active funded-student case so the
    // contacts table can render a Funded badge without a request per row. A missing or
    // unmigrated funding schema simply means nobody is marked as funded.
    const fundedPersonIds = new Set<string>()
    const [importProfile, { data: fundedRows, error: fundedError }, { data: allInstructorRows }] = await Promise.all([
      importProfilePromise, fundingPromise, instructorsPromise,
    ])
    if (fundedError) {
      console.warn('Funding membership lookup unavailable; omitting Funded badges:', fundedError.message)
    } else {
      for (const row of (fundedRows || []) as Array<{ student: { person_id: string | null } | { person_id: string | null }[] | null }>) {
        const students = Array.isArray(row.student) ? row.student : row.student ? [row.student] : []
        for (const student of students) if (student?.person_id) fundedPersonIds.add(student.person_id)
      }
    }

    // Verification fixtures are operational test data, not user-facing contacts.
    // Keep them out of the product even if a local verification process is interrupted
    // before its cleanup block can run.
    const visiblePeople = (data || []).filter(person =>
      person.custom_fields?.verification_fixture !== 'account-claim'
    )
    const linkedAccounts = new Map<string, Array<{ account_id: string; relationship: string | null; is_primary: boolean; accounts: { id: string; name: string; phone: string | null; email: string | null } }>>()
    const studentIds = visiblePeople.flatMap((person: any) => (person.students || []).map((student: any) => student.id))
    const familyRevisions = new Map<string, number>()
    for (let offset = 0; offset < studentIds.length; offset += 100) {
      const result = await supabaseAdmin.from('students').select('id,family_revision').eq('tenant_id', tenantId).in('id', studentIds.slice(offset, offset + 100))
      if (result.error) {
        if (['42703', 'PGRST204'].includes(result.error.code)) break
        throw result.error
      }
      for (const row of result.data || []) familyRevisions.set(row.id, row.family_revision)
    }
    for (let offset = 0; offset < studentIds.length; offset += 100) {
      const result = await supabaseAdmin.from('student_accounts')
        .select('student_id,account_id,relationship,is_primary,accounts!inner(id,tenant_id,name,phone,email)')
        .in('student_id', studentIds.slice(offset, offset + 100)).eq('accounts.tenant_id', tenantId)
      if (result.error) {
        if (['42P01', 'PGRST200', 'PGRST205'].includes(result.error.code)) break
        throw result.error
      }
      for (const row of (result.data || []) as any[]) {
        if (row.accounts?.tenant_id !== tenantId) continue
        const links = linkedAccounts.get(row.student_id) || []
        links.push(row); linkedAccounts.set(row.student_id, links)
      }
    }

    // Every visible person, so resolved account holders can be attached to their account.
    const contactPersonById = new Map(visiblePeople.map((person: { id: string }) => [person.id, person]))

    // Optional explicit holder/person relationships. Never reconcile identities by
    // name, email or phone. Older installations may not expose this relation.
    const holderPeopleByAccount = new Map<string, Set<string>>()
    const primaryHolderIds = new Set<string>()
    const accountIds = [...new Set(visiblePeople.flatMap((person: any) =>
      (person.students || []).flatMap((student: any) => student.account_id ? [student.account_id as string] : [])
    ))]
    for (let offset = 0; offset < accountIds.length; offset += 100) {
      const { data: holders, error: holderError } = await supabaseAdmin.from('account_holders')
        .select('tenant_id, account_id, person_id, is_primary')
        .eq('tenant_id', tenantId).in('account_id', accountIds.slice(offset, offset + 100))
      if (holderError) {
        holderPeopleByAccount.clear()
        console.warn('Explicit account-holder identities unavailable; retaining account summaries.')
        break
      }
      for (const holder of holders || []) {
        if (holder.tenant_id !== tenantId || !holder.person_id) continue
        if (holder.is_primary) primaryHolderIds.add(`${holder.account_id}:${holder.person_id}`)
        const ids = holderPeopleByAccount.get(holder.account_id) || new Set<string>()
        ids.add(holder.person_id)
        holderPeopleByAccount.set(holder.account_id, ids)
      }
    }

    // Collect instructor person ids to resolve names + instructor records
    const instructorPersonIds = new Set<string>()
    for (const person of visiblePeople) {
      for (const enrollment of person.students?.[0]?.enrollments ?? []) {
        if (enrollment.instructor_person_id) instructorPersonIds.add(enrollment.instructor_person_id)
      }
    }

    // Resolve instructor people (name) and instructors table (id)
    const personIdList = [...instructorPersonIds]
    let instructorPeople: any[] = []
    const instructorRecords = allInstructorRows || []

    if (personIdList.length > 0) {
      const { data: peopleData } = await supabaseAdmin
        .from('people')
        .select('id, first_name, last_name, phone, email, custom_fields')
        .eq('tenant_id', tenantId)
        .in('id', personIdList)
      instructorPeople = peopleData || []

    }

    const personById = new Map(instructorPeople.map(p => [p.id, p]))
    const instructorIdByPersonId = new Map(instructorRecords.map(i => [i.person_id, i.id]))

    // Identify all instructors (staff) for this tenant so they can be surfaced as editable contacts.
    const instructorIdByAllPersonIds = new Map((allInstructorRows || []).map((i: any) => [i.person_id, i.id]))

    // Flatten the joined data to match the contacts shape
    const reminderAccounts = await readFamilyAccountLinks(tenantId)
    const familyAccounts = await readDisplayFamilyAccountLinks(tenantId)
    const familyNames = await readFamilyAccountNames(tenantId, familyAccounts.links)
    const flattened = visiblePeople.map((person: any) => {
      const student = person.students?.[0] ?? {}
      const account = student.accounts ?? {}
      const enrollment = currentStudentEnrollments(student.enrollments)[0] ?? {}
      const enrollmentFields = enrollment.custom_fields ?? {}
      const nonStudentBooking = !currentStudentEnrollments(student.enrollments).length && isNonStudentBooking(student.enrollments?.[0])
      const staffId = instructorIdByAllPersonIds.get(person.id) ?? null
      const isInstructor = !!staffId
      const isActive = (person.custom_fields?.staff_status ?? 'active') !== 'sunset'

      // Prefer explicit account_holders rows so each holder keeps a person id the
      // contacts table can select and message. Fall back to the account summary when
      // that relation is unavailable (older installs).
      const holderPeople = [...(holderPeopleByAccount.get(student.account_id) || [])]
        .map(holderId => contactPersonById.get(holderId))
        .filter(Boolean) as Array<{ id: string; first_name: string; last_name: string; phone: string | null; email: string | null }>
      const billingOnlySummary = isLegacyStudentBillingAccount(tenantId, student.account_id, person.custom_fields?.external_id)
      const accountHolders: Array<{ person_id?: string; account_id?: string; name: string | null; phone: string | null; email: string | null; relationship: string | null; is_primary: boolean }> = holderPeople.length
        ? holderPeople.map(holder => ({ person_id: holder.id, name: `${holder.first_name} ${holder.last_name}`.trim(), phone: holder.phone, email: holder.email, relationship: null, is_primary: primaryHolderIds.has(`${student.account_id}:${holder.id}`) }))
        : account.name && !billingOnlySummary
          ? [{ account_id: student.account_id, name: account.name, phone: account.phone, email: account.email, relationship: null, is_primary: true }]
          : []
      accountHolders.sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
      if (account.name && !billingOnlySummary && !accountHolders.some(holder => holder.is_primary)) {
        accountHolders.unshift({ account_id: student.account_id, name: account.name, phone: account.phone, email: account.email, relationship: null, is_primary: true })
      }
      for (const link of linkedAccounts.get(student.id) || []) {
        if (link.account_id === student.account_id) continue
        accountHolders.push({ account_id: link.account_id, name: link.accounts.name, phone: link.accounts.phone, email: link.accounts.email,
          relationship: link.relationship, is_primary: link.is_primary })
      }

      // Resolve instructor from instructor_person_id (actual schema)
      const instructorPersonId = enrollment.instructor_person_id ?? null
      const instructorPerson = instructorPersonId ? personById.get(instructorPersonId) : null
      const instructorRecordId = instructorPersonId ? instructorIdByPersonId.get(instructorPersonId) : null

      const currentTeacherName = currentSubscriptionTeacher(instructorPerson)
      const instructorInfo = instructorPersonId && currentTeacherName
        ? {
            staff_id: instructorRecordId ?? instructorPersonId,
            person_id: instructorPersonId,
            name: currentTeacherName,
            phone: instructorPerson?.phone ?? null,
            email: instructorPerson?.email ?? null,
          }
        : null

      return enrichDemoContact({
        id: person.id,
        family_account_id: student.account_id ? familyAccountId(student.account_id, familyAccounts.links) : null,
        reminder_account_id: student.account_id ? familyAccountId(student.account_id, reminderAccounts.links) : null,
        family_linked_account_ids: (linkedAccounts.get(student.id) || []).map(link => familyAccountId(link.account_id, familyAccounts.links)),
        relationship_badges: mergeRelationshipBadges((person.students ?? []).map((record: any) =>
          contactRelationshipBadges({ enrollments: record.enrollments ?? [] }))),
        student_id: nonStudentBooking ? null : (student.id ?? null),
        profile_enrollments: contactSubscriptions(student.enrollments, personById),
        profile_ended_enrollments: contactSubscriptions(student.enrollments, personById, true),
        is_student: !nonStudentBooking && Boolean(student.id),
        account_holder_person_id: holderPeopleByAccount.get(student.account_id)?.size === 1
          ? [...holderPeopleByAccount.get(student.account_id)!][0] : null,
        tenant_id: person.tenant_id,
        first_name: person.first_name,
        last_name: person.last_name,
        phone: person.phone,
        email: person.email,
        date_of_birth: person.date_of_birth,
        opted_out: person.opted_out,
        client_status: student.client_status || 'active',
        status_class: classifyStatus(student.client_status || 'active', importProfile),
        last_attended: student.last_attended,
        message_routing: nonStudentBooking ? 'student' : (student.message_routing || 'student'),
        is_minor: nonStudentBooking ? false : (student.is_minor ?? false),
        account_id: student.account_id,
        linked_account_ids: (linkedAccounts.get(student.id) || []).map(link => link.account_id),
        family_revision: familyRevisions.get(student.id) ?? 0,
        family_links: (linkedAccounts.get(student.id) || []).map(link => ({ account_id: link.account_id, relationship: link.relationship, is_primary: link.is_primary })),
        staff_id: staffId,
        is_active: isActive,
        funded: fundedPersonIds.has(person.id),
        account_holder_name: nonStudentBooking ? null : account.name,
        account_holder_phone: nonStudentBooking ? null : account.phone,
        account_holder_email: nonStudentBooking ? null : account.email,
        family_name: nonStudentBooking ? null : billingOnlySummary
          ? accountHolders.find(holder => holder.is_primary)?.name || accountHolders[0]?.name || 'Family'
          : familyNames.get(familyAccountId(student.account_id || '', familyAccounts.links)) || account.name,
        account_member_since: nonStudentBooking ? null : account.created_at ?? null,
        account_holders: nonStudentBooking ? [] : accountHolders.map(holder => ({ ...holder,
          display_person_id: holderDisplayPersonId(tenantId, holder.account_id || student.account_id, visiblePeople),
        })),
        instructor: instructorInfo,
        notes_history: canReadNotes ? person.notes_history || [] : [],
        student_notes_history: canReadNotes ? person.student_notes_history || [] : [],
        custom_fields: {
          ...person.custom_fields,
          ...enrollmentFields,
          contact_kind: isInstructor ? 'instructor' : (nonStudentBooking ? 'booking' : 'student'),
          instrument: enrollment.instrument || person.custom_fields?.instrument,
          service_type: enrollment.service_type || person.custom_fields?.service_type,
          lesson_day: enrollment.lesson_day || person.custom_fields?.lesson_day,
          lesson_time: enrollment.lesson_time || person.custom_fields?.lesson_time,
          plan_name: enrollment.plan_name || person.custom_fields?.plan_name,
          session_name: enrollment.session_name || person.custom_fields?.session_name,
          instructor: currentTeacherName,
          band_name: enrollmentFields.band_name || person.custom_fields?.band_name,
        },
        tags: person.custom_fields?.tags || [],
      })
    })

    // Sunset instructors are not viewable/actionable — hide them from the list.
    console.info('[contacts][list]', { durationMs: Date.now() - startedAt, count: flattened.length })
    const visible = flattened.filter((c: any) => !(c.staff_id && c.is_active === false))
    // Keep CRM configuration optional while the shared rollout is off.
    const contacts = sharedFollowUpsEnabled() && access.context
      ? await (await import('@/lib/contact-follow-ups-server')).attachContactFollowUps(tenantId, visible, hasPermission(PERMISSIONS.leadsRead))
      : visible
    return NextResponse.json(contacts, { headers: {
      'X-Contacts-Can-Edit': String(hasPermission(PERMISSIONS.contactsManage)),
      'X-Contacts-Can-Read-Notes': String(canReadNotes),
      'X-Contacts-Can-Edit-Notes': String(hasPermission(PERMISSIONS.notesManage)),
    } })
  } catch (error) {
    console.error('Error fetching contacts:', error)
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.contactsManage, body })
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
    const tenantId = access.tenantId
    const { csv, mappings, profile: profileUpdate, snapshot_month } = body
    if (!csv) return NextResponse.json({ error: 'No CSV data provided' }, { status: 400 })
    // Never feed subscriptions through the person-grouped attendance importer.
    // Its one-enrollment lookup cannot represent separate source subscriptions.
    try {
      if (readSubscriptionSource(csv) !== null) return NextResponse.json({ error: 'Subscription exports require reviewed source-ID reconciliation. The attendance importer cannot update subscriptions.' }, { status: 409 })
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 })
    }

    // Load the tenant's import profile (active/cancelled vocabulary); save if the client provided an update.
    const profile = await getImportProfile(tenantId)
    if (profileUpdate && (Array.isArray(profileUpdate.active_statuses) || Array.isArray(profileUpdate.inactive_statuses))) {
      await saveImportProfile(tenantId, {
        ...profile,
        ...(Array.isArray(profileUpdate.active_statuses) ? { active_statuses: profileUpdate.active_statuses } : {}),
        ...(Array.isArray(profileUpdate.inactive_statuses) ? { inactive_statuses: profileUpdate.inactive_statuses } : {}),
        ...(profileUpdate.column_mapping ? { column_mapping: profileUpdate.column_mapping } : {}),
      })
    }

    // If the client told us which month this data is for, date snapshots by that month;
    // otherwise fall back to today.
    const snapshotDate = typeof snapshot_month === 'string' && /^\d{4}-\d{2}$/.test(snapshot_month)
      ? `${snapshot_month}-01`
      : new Date().toISOString().slice(0, 10)

    const parsedContacts = await parseCSV(csv, mappings as FieldMapping[] | undefined)

    // Fetch existing people for deduplication
    const { data } = await supabaseAdmin
      .from('people')
      .select('id, phone, email, first_name, last_name, custom_fields')
      .eq('tenant_id', tenantId)

    const existingPeople = (data || []) as DedupPerson[]

    const externalIdMap = new Map<string, DedupPerson>()
    const emailMap = new Map<string, DedupPerson>()
    const nameMap = new Map<string, DedupPerson>()
    const phoneMap = new Map<string, DedupPerson>()
    for (const p of existingPeople) {
      const extId = typeof p.custom_fields?.external_id === 'string' ? p.custom_fields.external_id : null
      if (extId && !externalIdMap.has(extId)) externalIdMap.set(extId, p)
      const ek = normalizeEmailForDedup(p.email)
      if (ek && !emailMap.has(ek)) emailMap.set(ek, p)
      const nk = nameKey(p.first_name, p.last_name)
      if (nk && !nameMap.has(nk)) nameMap.set(nk, p)
      const pk = normalizePhoneForDedup(p.phone)
      if (pk && !phoneMap.has(pk)) phoneMap.set(pk, p)
    }

    // Staff (instructors) must never have their identity rewritten by a roster import.
    // A CSV student row can otherwise match an instructor by email/name and overwrite
    // their canonical name (e.g. a renamed "Drew Johnson" reverted to "Andrew Dylan
    // Johnson"). Collect instructor person ids so identity fields are skipped below.
    const { data: instructorRows } = await supabaseAdmin
      .from('instructors')
      .select('person_id')
      .eq('tenant_id', tenantId)
    const staffPersonIds = new Set<string>((instructorRows || []).map((r) => r.person_id as string))

    // Fetch existing accounts so siblings can share one family account across imports.
    const { data: existingAccounts } = await supabaseAdmin
      .from('accounts')
      .select('id, name, email, phone')
      .eq('tenant_id', tenantId)

    const accountByEmail = new Map<string, DedupAccount>()
    const accountByPhone = new Map<string, DedupAccount>()
    const accountByName = new Map<string, DedupAccount>()
    const registerAccount = (acc: DedupAccount) => {
      const ek = normalizeEmailForDedup(acc.email)
      if (ek && !accountByEmail.has(ek)) accountByEmail.set(ek, acc)
      const pk = normalizePhoneForDedup(acc.phone)
      if (pk && !accountByPhone.has(pk)) accountByPhone.set(pk, acc)
      const nk = accountNameKey(acc.name)
      if (nk && !accountByName.has(nk)) accountByName.set(nk, acc)
    }
    for (const acc of (existingAccounts || []) as DedupAccount[]) registerAccount(acc)

    // Group rows (one per session) by identity so attendance aggregates per student
    const groups = new Map<string, ParsedContact[]>()
    for (const contact of parsedContacts) {
      const ek = normalizeEmailForDedup(contact.email)
      const nk = nameKey(contact.first_name, contact.last_name)
      const pk = normalizePhoneForDedup(contact.phone)
      const key = contact.external_id
        ? `id:${contact.external_id}`
        : ek
          ? `email:${ek}`
          : nk
            ? `name:${nk}`
            : `phone:${pk || 'unknown'}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(contact)
    }

    let createdCount = 0
    let updatedCount = 0
    const instructorCache = new Map<string, ResolvedInstructor | null>()
    // A family the roster names must arrive with its adult. The account is created from
    // the account-holder columns below, but the adult was never attached, so an imported
    // family had nobody on it until the Opus backfill repaired it by hand. Collected here
    // and linked after every row exists, so the holder is matched against people this
    // same file created instead of racing ahead of them.
    const namedFamilyHolders: { accountId: string; name: string; email: string }[] = []

    for (const rows of groups.values()) {
      const contact = mergeContactRows(rows)
      const attendanceRecords = rows
        .filter((r) => r.session_date && r.attendance_status)
        .map((r) => ({ session_date: r.session_date as string, status: r.attendance_status as string }))

      const { instrument, lesson_day, lesson_time, service_type, instructor,
              plan_name, session_name, band_name, last_attended, client_status } = contact

      const personFields = {
        first_name: contact.first_name,
        last_name: contact.last_name,
        email: contact.email,
        phone: contact.phone,
        date_of_birth: contact.date_of_birth ?? null,
      }

      const normEmail = normalizeEmailForDedup(contact.email)
      const normName = nameKey(contact.first_name, contact.last_name)
      const normPhone = normalizePhoneForDedup(contact.phone)
      const normExternalId = contact.external_id || null

      // Prefer stable external id, then email, then name, then phone.
      const existing =
        (normExternalId && externalIdMap.get(normExternalId)) ||
        (normEmail && emailMap.get(normEmail)) ||
        (normName && nameMap.get(normName)) ||
        (normPhone && phoneMap.get(normPhone))

      // Resolve the family/account-holder account so siblings share one account.
      const accountHolderName = contact.account_holder_name || null
      const accountHolderEmail = contact.account_holder_email || null
      const accountHolderPhone = contact.account_holder_phone || null
      const hasAccountHolder = Boolean(accountHolderName || accountHolderEmail || accountHolderPhone)

      // The account represents the family/payer. Use the account holder's identity when present;
      // otherwise fall back to the student themselves (adult self-pay).
      const accountName = (hasAccountHolder ? accountHolderName : `${contact.first_name} ${contact.last_name}`.trim()) || `${contact.first_name} ${contact.last_name}`.trim()
      const accountEmail = hasAccountHolder ? accountHolderEmail : contact.email
      const accountPhone = hasAccountHolder ? accountHolderPhone : contact.phone

      let accountId: string | null = null
      const accountKeyEmail = normalizeEmailForDedup(accountEmail)
      const accountKeyPhone = normalizePhoneForDedup(accountPhone)
      const accountKeyName = accountNameKey(accountName)
      const existingAccount =
        (accountKeyEmail && accountByEmail.get(accountKeyEmail)) ||
        (accountKeyPhone && accountByPhone.get(accountKeyPhone)) ||
        (accountKeyName && accountByName.get(accountKeyName)) ||
        null

      if (existingAccount) {
        accountId = existingAccount.id
        const needsEmail = !existingAccount.email && accountEmail
        // A heuristic account match does not establish whose phone it is.
        // Existing phone fields, including blanks, require separate review.
        if (needsEmail) {
          const accountUpdate: Record<string, string> = {}
          if (needsEmail) accountUpdate.email = accountEmail!
          await supabaseAdmin.from('accounts').update(accountUpdate).eq('id', accountId)
          existingAccount.email = existingAccount.email || accountEmail
          registerAccount(existingAccount)
        }
      } else {
        const { data: newAccount } = await supabaseAdmin
          .from('accounts')
          .insert({ tenant_id: tenantId, name: accountName, email: accountEmail, phone: accountPhone })
          .select('id, name, email, phone')
          .single()
        if (newAccount) {
          accountId = newAccount.id
          registerAccount(newAccount as DedupAccount)
          // Only when the file names an adult. Without those columns the account is the
          // student themselves, and their person row does not exist yet.
          if (hasAccountHolder) namedFamilyHolders.push({ accountId: newAccount.id, name: accountHolderName || '', email: accountHolderEmail || '' })
        }
      }

      const enrollmentFields: Record<string, string | null | undefined> = {
        instrument, lesson_day, lesson_time, service_type,
        plan_name, session_name,
        instructor, band_name,
      }
      // Only these are real enrollments columns; instructor/band_name live in custom_fields.
      const enrollmentColumns: Record<string, string | null | undefined> = {
        instrument, lesson_day, lesson_time, service_type,
        plan_name, session_name,
      }

      // Resolve instructor via shared helper (cached per unique name)
      const instructorKey = instructor ? instructor.trim().toLowerCase() : ''
      let resolvedInstructor = instructorKey ? instructorCache.get(instructorKey) : null
      if (instructorKey && !instructorCache.has(instructorKey)) {
        resolvedInstructor = await resolveInstructor(tenantId, instructor)
        instructorCache.set(instructorKey, resolvedInstructor)
      }
      const instructorPersonId = resolvedInstructor?.person_id ?? null

      let studentId: string | null = null

      if (existing) {
        const isStaff = staffPersonIds.has(existing.id)
        const cleanPersonFields = Object.fromEntries(
          Object.entries(personFields).filter(([k, v]) => {
            if (v === null || v === undefined || v === '') return false
            // Existing numbers may have been corrected manually. Even filling a blank
            // requires a verified identity and a separate reviewed update.
            if (k === 'phone') return false
            // Staff identities are owned by the Staff UI. A roster import must never
            // rewrite an instructor's name/email/phone from a matching student row.
            if (isStaff && (k === 'first_name' || k === 'last_name' || k === 'email' || k === 'phone' || k === 'date_of_birth')) return false
            return true
          })
        )
        const mergedPersonCustomFields = normExternalId
          ? { ...(existing.custom_fields || {}), external_id: normExternalId }
          : (existing.custom_fields || {})
        if (Object.keys(cleanPersonFields).length > 0 || normExternalId) {
          await supabaseAdmin.from('people')
            .update({ ...cleanPersonFields, custom_fields: mergedPersonCustomFields, updated_at: new Date().toISOString() })
            .eq('id', existing.id)
        }

        const { data: existingStudent } = await supabaseAdmin
          .from('students')
          .select('id, account_id')
          .eq('person_id', existing.id)
          .single()

        if (existingStudent) {
          studentId = existingStudent.id
          if (accountId && existingStudent.account_id !== accountId) {
            await supabaseAdmin.from('students').update({ account_id: accountId }).eq('id', existingStudent.id)
          }
          const { data: existingEnrollment } = await supabaseAdmin
            .from('enrollments')
            .select('id, custom_fields')
            .eq('student_id', existingStudent.id)
            .is('custom_fields->>subscription_id', null)
            .single()

          if (existingEnrollment) {
            await supabaseAdmin.from('enrollments')
              .update({
                ...Object.fromEntries(
                  Object.entries(enrollmentColumns).filter(([, v]) => v !== null && v !== undefined)
                ),
                ...(instructorPersonId ? { instructor_person_id: instructorPersonId } : {}),
                custom_fields: {
                  ...existingEnrollment.custom_fields,
                  ...Object.fromEntries(
                    Object.entries(enrollmentFields).filter(([, v]) => v !== undefined)
                  ),
                  ...(attendanceRecords.length > 0
                    ? { attendance: mergeAttendanceEntries(existingEnrollment.custom_fields?.attendance, attendanceRecords) }
                    : {}),
                },
              })
              .eq('id', existingEnrollment.id)
          }

          if (client_status || last_attended) {
            await supabaseAdmin.from('students')
              .update({
                ...(client_status ? { client_status } : {}),
                ...(last_attended ? { last_attended } : {}),
              })
              .eq('id', existingStudent.id)
          }
        }

        updatedCount++
      } else {
        const { data: newPerson, error: personError } = await supabaseAdmin
          .from('people')
          .insert({ ...personFields, tenant_id: tenantId, custom_fields: normExternalId ? { external_id: normExternalId } : {} })
          .select('id')
          .single()

        if (personError || !newPerson) {
          console.error('Failed to create person:', personError)
          continue
        }

        // Register the new person in the dedup maps so later rows in the same batch dedupe correctly
        const newPersonRow: DedupPerson = {
          id: newPerson.id,
          phone: contact.phone,
          email: contact.email,
          first_name: contact.first_name,
          last_name: contact.last_name,
          custom_fields: normExternalId ? { external_id: normExternalId } : {},
        }
        if (normExternalId) externalIdMap.set(normExternalId, newPersonRow)
        if (normEmail) emailMap.set(normEmail, newPersonRow)
        if (normName) nameMap.set(normName, newPersonRow)
        if (normPhone) phoneMap.set(normPhone, newPersonRow)

        const { data: newStudent } = await supabaseAdmin
          .from('students')
          .insert({
            tenant_id: tenantId,
            person_id: newPerson.id,
            account_id: accountId,
            client_status: client_status || 'active',
            last_attended: last_attended || null,
          })
          .select('id')
          .single()

        if (newStudent) {
          studentId = newStudent.id
          await supabaseAdmin.from('enrollments').insert({
            tenant_id: tenantId,
            student_id: newStudent.id,
            ...Object.fromEntries(
              Object.entries(enrollmentColumns).filter(([, v]) => v !== null && v !== undefined)
            ),
            ...(instructorPersonId ? { instructor_person_id: instructorPersonId } : {}),
            custom_fields: {
              ...enrollmentFields,
              ...(attendanceRecords.length > 0 ? { attendance: mergeAttendanceEntries(undefined, attendanceRecords) } : {}),
            },
          })
        }

        createdCount++
      }

      // Record roster snapshots for this student (resilient — no-op until the migration runs).
      // Derive one snapshot per month the student has sessions, so a single combined file
      // (e.g. August + September) yields per-month snapshots automatically.
      if (studentId) {
        const months = new Set<string>()
        for (const r of attendanceRecords) {
          if (r.session_date) months.add(r.session_date.slice(0, 7))
        }
        try {
          if (months.size > 0) {
            await supabaseAdmin.from('roster_snapshots').upsert(
              [...months].map((m) => ({
                tenant_id: tenantId,
                student_id: studentId,
                snapshot_date: `${m}-01`,
                is_active: true,
              })),
              { onConflict: 'tenant_id,student_id,snapshot_date' },
            )
          } else {
            const statusClass = classifyStatus(client_status, profile)
            const isActive = statusClass === 'active' || (statusClass === 'unknown' && !client_status)
            await supabaseAdmin.from('roster_snapshots').upsert({
              tenant_id: tenantId,
              student_id: studentId,
              snapshot_date: snapshotDate,
              is_active: isActive,
            }, { onConflict: 'tenant_id,student_id,snapshot_date' })
          }
        } catch (e) {
          console.warn('roster_snapshots: table may not exist yet —', (e as Error).message)
        }
      }
    }

    // One way to attach an adult to a family, shared with the Opus import and the
    // backfill: exact email first, else the exact normalised name, never a near match.
    // It only creates what is missing and links; it never updates or repoints anyone.
    // A holder the database refuses is reported, never silently dropped, and never
    // fails the import — the students in this file are already saved.
    for (const holder of namedFamilyHolders) {
      const { error: holderError } = await supabaseAdmin.rpc('ensure_family_guardian', {
        p_tenant: tenantId, p_account: holder.accountId,
        p_name: holder.name || holder.email, p_relationship: 'Account holder',
        p_slot: 0, p_email: holder.email || null, p_source: 'roster-import',
      })
      if (holderError) console.warn('roster account holder not linked', holder.accountId, holder.email || holder.name, holderError.message)
    }

    await supabaseAdmin
      .from('tenants')
      .update({ last_synced_at: new Date().toISOString() })
      .eq('id', tenantId)

    return NextResponse.json({ message: 'Import successful', created: createdCount, updated: updatedCount })
  } catch (error) {
    console.error('Import failed:', error)
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}
