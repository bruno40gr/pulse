import { offeredLengths } from '@/lib/school-setup-content'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { crmSupabaseAdmin } from '@/lib/supabase/crm-admin'
import { nativeEnrollmentApproval, nativeProposal, studentIsOwnPayer, validNativeResult, uuid, type NativeSchool } from '@/lib/enrollment/native-enrollment'
import { operationalCalendarSecret, signCalendarPreview, verifyCalendarPreview } from '@/lib/operational-calendar-correction'
import { readEnrollmentDrafts } from '@/lib/enrollment/academy-enrollment-drafts'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
async function accessFor(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  const context = access.context
  if (!context) return { response: reply({ error: 'Choose one school.' }, 400) }
  if (process.env.ENABLE_NATIVE_ENROLLMENT !== 'true' || process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return { response: reply({ error: 'Native enrollment is not enabled.' }, 404) }
  const q = new URL(request.url).searchParams
  if (q.getAll('tenant').length !== 1 || [...q.keys()].some(k => !['tenant', 'draft_id', 'operation_id'].includes(k)) || q.getAll('draft_id').length > 1 || q.getAll('operation_id').length > 1 || q.has('draft_id') && q.has('operation_id')) return { response: reply({ error: 'Choose one school and request.' }, 400) }
  return { identity: { tenantId: access.tenantId, membershipId: context.membershipId, authSource: context.authSource }, rpc: { p_tenant: access.tenantId, p_actor: context.membershipId, p_auth_source: context.authSource } }
}

/**
 * An existing household this enrolment should probably join.
 *
 * Reported only when we can point at a real account: the payer already belongs to
 * one, someone with the payer's email or phone does, or a student is already on one.
 * A first-time family gets no notice.
 */
async function existingHousehold(tenantId: string, proposal: { contact: { id: string; email: string; phone: string }, students: readonly { id: string }[] }) {
  if (proposal.contact.id.startsWith('account:')) return null
  const isPerson = (id: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
  const payer = isPerson(proposal.contact.id) ? proposal.contact.id : ''
  if (payer) {
    const held = await supabaseAdmin.from('account_holders').select('account_id').eq('tenant_id', tenantId).eq('person_id', payer).limit(1)
    if (held.data?.length) return null // the enrolment already reuses it
  }
  const students = proposal.students.map(student => student.id).filter(isPerson)
  if (students.length) {
    const onAccount = await supabaseAdmin.from('students').select('account_id').eq('tenant_id', tenantId).in('person_id', students).not('account_id', 'is', null).limit(1)
    if (onAccount.data?.length) return nameOf(tenantId, onAccount.data[0].account_id as string)
  }
  const email = proposal.contact.email.trim(), phone = proposal.contact.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  if (email || phone) {
    let match = supabaseAdmin.from('people').select('id').eq('tenant_id', tenantId)
    match = email ? match.ilike('email', email) : match.ilike('phone', `%${phone}%`)
    const people = await match.limit(2)
    if (people.data?.length === 1 && people.data[0].id !== payer) {
      const held = await supabaseAdmin.from('account_holders').select('account_id').eq('tenant_id', tenantId).eq('person_id', people.data[0].id).limit(1)
      if (held.data?.length) return nameOf(tenantId, held.data[0].account_id as string)
    }
  }
  return null
}

async function nameOf(tenantId: string, accountId: string) {
  const account = await supabaseAdmin.from('accounts').select('id,name').eq('tenant_id', tenantId).eq('id', accountId).maybeSingle()
  return account.data ? { account_id: accountId, name: String(account.data.name || 'this family') } : null
}

/** A won lead enrols, so it stops being only a lead: record the contact it became. */
async function linkWonLeads(tenantId: string, result: { contact_person_id?: unknown, enrollments?: unknown }) {
  const ids = new Set<string>()
  if (typeof result.contact_person_id === 'string') ids.add(result.contact_person_id)
  for (const row of Array.isArray(result.enrollments) ? result.enrollments : []) {
    const id = (row as { person_id?: unknown })?.person_id
    if (typeof id === 'string') ids.add(id)
  }
  if (!ids.size) return 0
  const people = await supabaseAdmin.from('people').select('id,email,phone').eq('tenant_id', tenantId).in('id', [...ids])
  if (!people.data?.length) return 0
  const byEmail = new Map<string, string>(), byPhone = new Map<string, string>()
  for (const person of people.data) {
    const email = String(person.email || '').trim().toLowerCase()
    const phone = String(person.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
    if (email) byEmail.set(email, person.id)
    if (phone) byPhone.set(phone, person.id)
  }
  const leads = await crmSupabaseAdmin.from('lead_intakes')
    .select('id,crm_contacts(email,phone)').eq('tenant_id', tenantId).eq('status', 'won').is('person_id', null).limit(200)
  let linked = 0
  for (const lead of leads.data || []) {
    const contact = (lead.crm_contacts || {}) as { email?: string | null, phone?: string | null }
    const email = String(contact.email || '').trim().toLowerCase()
    const phone = String(contact.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
    const person = (email && byEmail.get(email)) || (phone && byPhone.get(phone)) || ''
    if (!person) continue
    const saved = await crmSupabaseAdmin.from('lead_intakes').update({ person_id: person })
      .eq('tenant_id', tenantId).eq('id', lead.id).is('person_id', null).select('id')
    if (!saved.error && saved.data?.length) linked++
  }
  return linked
}

export async function GET(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  const q = new URL(request.url).searchParams, operation = q.get('operation_id'), draft = q.get('draft_id')
  if ((operation && !uuid(operation)) || (draft && !uuid(draft))) return reply({ error: 'Invalid enrollment request.' }, 400)
  try {
    if (operation || draft) {
      const { data, error } = await supabaseAdmin.rpc('native_enrollment_gateway', { ...access.rpc, p_action: operation ? 'result' : 'draft_read', p_operation: operation || draft })
      if (error || !data) return reply({ error: 'Enrollment status could not be verified. Keep this page open.' }, 503)
      if (operation && (typeof data.saved !== 'boolean' || data.saved && (!nativeProposal(data.proposal) || !validNativeResult(data.result, data.proposal, false)))) return reply({ error: 'Saved enrollment requires review.' }, 503)
      if (draft && (!Number.isSafeInteger(data.revision) || data.revision < 0 || data.record && readEnrollmentDrafts(JSON.stringify({ version: 2, records: [data.record] })).length !== 1)) return reply({ error: 'Saved draft requires review.' }, 503)
      return reply(data)
    }
    const { data: inputs, error } = await supabaseAdmin.rpc('native_enrollment_gateway', { ...access.rpc, p_action: 'inputs' })
    if (error || !inputs) throw new Error('School unavailable')
    const { school, people, students, holders, occurrences, instructors, series } = inputs as { school: { revision: number; setup: Record<string, { id: string; values: Record<string, string>; rooms?: { id: string; capacity: string; serviceIds: string[]; allServices?: boolean }[] }[]>; bindings: { location_id: string; room_id: string; calendar_location: string; calendar_room: string }[] }; people: { id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; date_of_birth: string | null; custom_fields: Record<string, unknown> | null }[]; students: { id: string; person_id: string; account_id: string }[]; holders: { person_id: string; account_id: string }[]; occurrences: { series_id: string; teacher_person_id: string; wall_start: string; duration_minutes: number; location: string; room: string; status: string }[]; instructors: { person_id: string }[]; series: { id: string; student_id: string }[] }
    if (!school?.setup || !Number.isSafeInteger(school.revision) || !Array.isArray(school.bindings) || ![people,students,holders,occurrences,instructors,series].every(Array.isArray)) throw new Error('School unavailable')
    const setup = school.setup, policy = JSON.parse(setup.calendarPolicy?.[0]?.values?.policy || 'null')
    const timezone = setup.school?.[0]?.values?.timezone
    if (!timezone) throw new Error('Saved school timezone required')
    const occurrenceDates = occurrences.map(o => String(o.wall_start).slice(0, 10)).filter(Boolean).sort()
    const earliestOccurrence = occurrenceDates[0], latestOccurrence = occurrenceDates.at(-1)
    const startsOn = typeof policy?.commitments_reviewed_from === 'string' ? policy.commitments_reviewed_from : earliestOccurrence
    const throughDate = typeof policy?.commitments_reviewed_through === 'string' ? policy.commitments_reviewed_through : latestOccurrence
    if (!startsOn || !throughDate || throughDate < startsOn) throw new Error('Saved schedule horizon unavailable')
    // Native identity is a database UUID. Legacy/sample string IDs are never offered.
    const staff = new Set<string>(instructors.map(i => i.person_id).filter((id): id is string => uuid(id)))
    const nativePeople = people.filter(p => uuid(String(p.id)))
    const levels = Object.entries(setup.school[0].values).filter(([key, name]) => /^level[0-9]+$/.test(key) && name.trim()).map(([id, name]) => ({ id, name }))
    const formats = (service: { values: Record<string, string> }) => {
      try { return JSON.parse(service.values.formats || '[]') as string[] } catch { return [] as string[] }
    }
    const services = setup.services.filter((s: { values: Record<string, string> }) => (s.values.bookingKind || 'lesson') === 'lesson' && ['private', 'group'].some(format => formats(s).includes(format)) && JSON.parse(s.values.levelIds || '[]').some((id: string) => levels.some(level => level.id === id)))
    const teachers = setup.teachers.flatMap((t: { id: string; values: Record<string, string> }) => {
      const p = nativePeople.find(p => p.id === t.id)
      const qualified: unknown = JSON.parse(t.values.serviceIds || '[]')
      if (!p || !staff.has(p.id) || !Array.isArray(qualified) || ['sunset', 'inactive', 'ended', 'archived'].includes(String((p.custom_fields as Record<string, unknown>)?.staff_status || 'active'))) return []
      return [{ id: t.id, name: `${p.first_name} ${p.last_name}`, instruments: services.filter((s: { id: string }) => qualified.includes(s.id)).map((s: { values: Record<string, string> }) => s.values.name), values: Object.fromEntries(['availability', 'availabilityWeeks', 'availabilityOverrides', 'timeOff'].map(k => [k, t.values[k] || '[]'])) }]
    })
    if (new Set(teachers.map((t: { name: string }) => t.name)).size !== teachers.length) throw new Error('Instructor names ambiguous in current editor')
    const rooms: NativeSchool['rooms'] = school.bindings.flatMap((b: { location_id: string; room_id: string; calendar_location: string; calendar_room: string }) => {
      const l = setup.locations.find((l: { id: string }) => l.id === b.location_id), r = l?.rooms?.find((r: { id: string }) => r.id === b.room_id)
      return r && Number(r.capacity) >= 2 ? [{ location_id: b.location_id, room_id: b.room_id, name: `${b.calendar_location} / ${b.calendar_room}`, capacity: Number(r.capacity), service_ids: r.allServices ? services.map((s: { id: string }) => s.id) : r.serviceIds }] : []
    })
    let payerAccounts: NativeSchool['payerAccounts'] = []
    if (process.env.ENABLE_ACCOUNT_PAYER_ENROLLMENT === 'true') {
      const accountIds = [...new Set(students.map((s: { account_id: string }) => s.account_id).filter(Boolean))]
      if (accountIds.length) {
        const { data: accountRows } = await supabaseAdmin.from('accounts').select('id,name,email,phone').eq('tenant_id', access.identity.tenantId).in('id', accountIds)
        const held = new Set(holders.map((h: { account_id: string }) => h.account_id))
        payerAccounts = (accountRows || [])
          .filter((account: { id: string; name: string | null; email: string | null; phone: string | null }) => !held.has(account.id) && Boolean(account.name?.trim()) && Boolean(account.email || account.phone))
          .map((account: { id: string; name: string; email: string | null; phone: string | null }) => ({ account_id: account.id, name: account.name, email: account.email || '', phone: account.phone || '' }))
          .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name))
      }
    }
    const response: NativeSchool = { revision: school.revision, timezone, starts_on: startsOn, through_date: throughDate,
      services, levels, teachers, rooms, blocks: Array.isArray(policy?.blocks) ? policy.blocks : [],
      payerAccounts,
      people: nativePeople.filter(p => !staff.has(p.id)).map(p => {
        const h = holders.filter(h => h.person_id === p.id), s = students.filter(s => s.person_id === p.id)
        return { id: String(p.id), firstName: String(p.first_name || ''), lastName: String(p.last_name || ''), email: String(p.email || ''), phone: String(p.phone || ''), birthday: String(p.date_of_birth || ''), activeTeacher: false, ...(h.length === 1 ? { accountId: String(h[0].account_id), accountHolder: true } : s.length ? { accountId: String(s[0].account_id) } : {}) }
      }), occurrences: occurrences.filter(o => o.status === 'confirmed').map(o => {
        const binding = school.bindings.find((b: { calendar_location: string; calendar_room: string }) => b.calendar_location === o.location && b.calendar_room === o.room)
        const schedule = series.find(s => s.id === o.series_id), student = students.find(s => s.id === schedule?.student_id)
        if (!student || !binding && String(o.room || '').trim()) throw new Error('Unverified existing schedule')
        return { person_id: String(student.person_id), teacher_id: String(o.teacher_person_id), location_id: binding?.location_id || '', room_id: binding?.room_id || '', wall_start: String(o.wall_start), duration: Number(o.duration_minutes) }
      }) }
    return reply(response)
  } catch { return reply({ error: 'Enrollment inputs are unavailable. Review saved school settings, staff service assignments, room bindings and commitment horizon.' }, 503) }
}
export async function POST(request: Request) {
  const access = await accessFor(request)
  if (access.response) return access.response
  const q = new URL(request.url).searchParams
  if (q.has('draft_id') || q.has('operation_id')) return reply({ error: 'Use the enrollment action body.' }, 400)
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin enrollment is not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
  try {
    const raw = await request.text()
    if (raw.length > 60000) return reply({ error: 'Enrollment is too large.' }, 413)
    const body = JSON.parse(raw)
    if (body?.action === 'draft_save') {
      if (Object.keys(body).sort().join(',') !== 'action,draft_id,record,revision' || !uuid(body.draft_id) || !Number.isSafeInteger(body.revision) || body.revision < 0 || body.record?.id !== body.draft_id) return reply({ error: 'Invalid draft.' }, 400)
      readEnrollmentDrafts(JSON.stringify({ version: 2, records: [body.record] }))
      // A staff draft never stores simulated payment or someone else's consent.
      if (body.record.draft?.payment !== 'later' || body.record.draft?.consent?.termsAccepted || body.record.draft?.consent?.serviceSms) return reply({ error: 'Drafts cannot store payment state or consent acceptance.' }, 400)
      const { data, error } = await supabaseAdmin.rpc('native_enrollment_gateway', { ...access.rpc, p_action: 'draft_save', p_operation: body.draft_id, p_proposal: { revision: body.revision, record: body.record } })
      if (error || data?.revision !== body.revision + 1) return reply({ error: 'Draft save was not confirmed. Reload its saved revision before retrying.' }, 409)
      return reply(data)
    }
    if (!body || !['preview', 'apply'].includes(body.action) || Object.keys(body).sort().join(',') !== (body.action === 'preview' ? 'action,proposal' : 'action,preview_token,proposal')) return reply({ error: 'Invalid enrollment action.' }, 400)
    const proposal = nativeProposal(body.proposal), secret = operationalCalendarSecret()
    if (!proposal) return reply({ error: 'Invalid enrollment proposal.' }, 400)
    if (proposal.contact.id.startsWith('account:') && process.env.ENABLE_ACCOUNT_PAYER_ENROLLMENT !== 'true') return reply({ error: 'Account payer is not enabled.' }, 403)
    // A child paying for themselves mints a child-named household (ODE-80).
    if (studentIsOwnPayer(proposal.contact, proposal.students)) return reply({ error: 'Choose the student’s account holder as the payer. A student cannot pay for their own enrollment.' }, 400)
    if (!secret) return reply({ error: 'Enrollment review is unavailable.' }, 503)
    const approval = nativeEnrollmentApproval(proposal)
    const verified = body.action === 'apply' ? verifyCalendarPreview(body.preview_token, access.identity, approval, secret) : null
    if (body.action === 'apply' && !verified) return reply({ error: 'Enrollment review expired or changed. Review again.' }, 409)
    // Check the tenant's saved catalogue, not client-supplied options. The gateway
    // also checks settings_revision atomically when committing the proposal.
    const inputs = await supabaseAdmin.rpc('native_enrollment_gateway', { ...access.rpc, p_action: 'inputs' })
    const school = inputs.data?.school
    const services: NativeSchool['services'] = school?.setup?.services
    if (inputs.error || !Array.isArray(services)) return reply({ error: 'School settings unavailable.' }, 503)
    if (school.revision !== proposal.settings_revision || proposal.lessons.some(lesson => {
      const matches = services.filter(service => service.id === lesson.service_id)
      const format = lesson.format === 'semi-private' ? 'semi' : lesson.format
      return matches.length !== 1 || !offeredLengths(matches[0].values, format).includes(lesson.duration_minutes)
    })) return reply({ error: 'Review the lesson format and length.' }, 409)
    const { data, error } = await supabaseAdmin.rpc('native_enrollment_gateway', { ...access.rpc, p_action: body.action, p_proposal: proposal, ...(verified ? { p_fingerprint: verified } : {}) })
    if (error) return reply({ error: error.code === 'P0001' ? 'Enrollment was not saved. Reload and review identities, account ownership, qualifications, availability, room capacity and conflicts.' : 'Enrollment could not be confirmed. Check its operation status before retrying.' }, error.code === 'P0001' ? 409 : 503)
    if (!validNativeResult(data, proposal, body.action === 'preview')) return reply({ error: 'Enrollment result could not be verified. Check its operation status before retrying.' }, 503)
    const household = body.action === 'preview' ? await existingHousehold(access.rpc.p_tenant, proposal).catch(() => null) : null
    if (body.action === 'apply') await linkWonLeads(access.rpc.p_tenant, data).catch(() => 0)
    return reply({ ...data, existing_household: household, ...(body.action === 'preview' ? { preview_token: signCalendarPreview(access.identity, approval, data.fingerprint!, secret), expires_in_seconds: 300 } : {}) })
  } catch { return reply({ error: 'Invalid enrollment request. If a save was attempted, verify its operation status before retrying.' }, 400) }
}