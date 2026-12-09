import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { loadDutyDay } from '@/lib/admin-duty-day'
import { dutyRepeatSchedule, dutyScheduleError, occurrenceDates, parseAssignment, validDutyDate } from '@/lib/admin-duty-write'

// Leave room for the edit RPC's 120-second database timeout and the reads before it.
export const maxDuration = 150

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const today = () => new Date().toISOString().slice(0, 10)

/** Remove a duty from a date forward, or just that one date. */
export async function DELETE(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin duty changes are not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  let body: Record<string, unknown>
  try { body = JSON.parse(await request.text()) } catch { return reply({ error: 'Invalid request.' }, 400) }
  const assignmentId = String(body.assignmentId || '')
  const date = String(body.date || '')
  const scope = body.scope === 'occurrence' ? 'occurrence' : 'future'
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(assignmentId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply({ error: 'Which duty, and from when?' }, 400)

  const read = await supabaseAdmin.rpc('operational_admin_gateway', { p_tenant: access.tenantId, p_actor: access.context?.membershipId ?? null, p_auth_source: 'supabase', p_action: 'read' })
  if (read.error) return reply({ error: 'Duties could not be read.' }, 503)
  const assignment = (read.data?.assignments || []).find((item: { id: string }) => item.id === assignmentId)
  if (!assignment) return reply({ error: 'That duty is no longer scheduled.' }, 404)
  const current = await supabaseAdmin.from('academy_workspaces').select('revision').eq('tenant_id', access.tenantId).single()
  const settingsRevision = current.data?.revision
  if (typeof settingsRevision !== 'number') return reply({ error: 'School settings could not be read.' }, 503)

  // A cancel on its own is cheap; only the replace path needs the raised timeout.
  const { error } = await supabaseAdmin.rpc('write_operational_admin', {
    p_tenant: access.tenantId, p_actor: access.context?.membershipId, p_auth_source: access.context?.authSource || 'supabase',
    p_proposal: { action: 'cancel', id: assignmentId, date, scope, revision: Number(assignment.revision) || 0,
      settings_revision: settingsRevision, reason: String(body.reason || '').trim() || 'Removed on the duty board' },
  })
  if (error) return reply({ error: error.message || 'The duty was not removed.' }, 422)
  return reply({ ok: true }, 200)
}

/** Who can cover each duty on a day. Read-only, built from the school's own setup and calendar. */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  const date = new URL(request.url).searchParams.get('date') || today()
  if (!validDutyDate(date)) return reply({ error: 'Choose a valid date.' }, 400)
  try {
    return reply(await loadDutyDay({ client: supabaseAdmin, tenantId: access.tenantId, date, actor: access.context?.membershipId }))
  } catch (cause) {
    return reply({ error: cause instanceof Error ? cause.message : 'Duties could not be read.' }, 503)
  }
}
/** Change a duty already scheduled: its duty, start, length or note. The writer's `replace` cancels and
 * re-creates in one transaction, so a refusal leaves the old one intact. `scope` is 'future' (this and
 * every later occurrence) or 'occurrence' (this date only). */
export async function PATCH(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin duty changes are not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  const raw = await request.text()
  if (raw.length > 20_000) return reply({ error: 'Change is too large.' }, 413)
  let body: Record<string, unknown>
  try { body = JSON.parse(raw) } catch { return reply({ error: 'Invalid change.' }, 400) }
  const assignmentId = String(body.assignmentId || '')
  const date = String(body.date || '')
  const scope = body.scope === 'occurrence' ? 'occurrence' : 'future'
  const reason = String(body.reason || '').trim() || 'Edited on the duty board'
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(assignmentId)) return reply({ error: 'Which duty?' }, 400)
  if (!validDutyDate(date)) return reply({ error: 'Choose a valid date.' }, 400)
  const startsAt = String(body.startsAt || '')
  const duration = Number(body.durationMinutes)

  const read = await supabaseAdmin.rpc('operational_admin_gateway', { p_tenant: access.tenantId, p_actor: access.context?.membershipId ?? null, p_auth_source: 'supabase', p_action: 'read' })
  if (read.error) return reply({ error: 'Duties could not be read.' }, 503)
  const assignment = (read.data?.assignments || []).find((item: { id: string }) => item.id === assignmentId)
  if (!assignment) return reply({ error: 'That duty is no longer scheduled.' }, 404)
  const dutyId = String(body.dutyId || assignment.responsibility_id)
  const scheduleError = dutyScheduleError(dutyId, startsAt, duration)
  if (scheduleError) return reply({ error: scheduleError }, 400)
  const recurrence = dutyRepeatSchedule(date, scope, assignment)
  const current = await supabaseAdmin.from('academy_workspaces').select('revision').eq('tenant_id', access.tenantId).single()
  const settingsRevision = current.data?.revision
  if (typeof settingsRevision !== 'number') return reply({ error: 'School settings could not be read.' }, 503)

  const replacement = {
    action: 'create', id: crypto.randomUUID(), person_id: assignment.person_id,
    responsibility_id: dutyId, location_id: assignment.location_id, room_id: assignment.room_id || '',
    starts_at: `${startsAt}:00`, duration_minutes: duration,
    repeat: recurrence.repeat,
    starts_on: date,
    through_date: recurrence.throughDate,
    include_ten_minute_break: Boolean(assignment.include_ten_minute_break),
    settings_revision: settingsRevision + 1,
    notes: String(body.notes ?? assignment.notes ?? '').slice(0, 2000), reason,
  }
  const { data, error } = await supabaseAdmin.rpc('edit_operational_admin', {
    p_tenant: access.tenantId, p_actor: access.context?.membershipId, p_auth_source: access.context?.authSource || 'supabase',
    p_proposal: { action: 'replace', id: assignmentId, date, scope, revision: Number(assignment.revision) || 0, settings_revision: settingsRevision, reason, replacement },
  })
  if (error) return reply({ error: error.message || 'The duty was not changed.' }, 422)
  return reply({ ok: true, assignment: data }, 200)
}


/** Schedule one duty. Validates against the rules the table enforces, refuses an unqualified or busy
 * person, and records who scheduled it and why. `dryRun` returns the decision without writing. */
export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'Cross-origin duty scheduling is not allowed.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  const raw = await request.text()
  if (raw.length > 60_000) return reply({ error: 'Duty is too large.' }, 413)
  let body: Record<string, unknown>
  try { body = JSON.parse(raw) } catch { return reply({ error: 'Invalid duty.' }, 400) }
  const parsed = parseAssignment(body)
  if (!parsed.ok) return reply({ error: parsed.error }, 400)
  const duty = parsed.value

  const { data: person, error: personError } = await supabaseAdmin.from('people').select('id').eq('tenant_id', access.tenantId).eq('id', duty.personId).maybeSingle()
  if (personError) return reply({ error: 'Staff could not be checked.' }, 503)
  if (!person) return reply({ error: 'This staff member is not linked to a staff record yet. Link them in staff settings first.' }, 409)

  let day
  try { day = await loadDutyDay({ client: supabaseAdmin, tenantId: access.tenantId, date: duty.date, actor: access.context?.membershipId }) }
  catch (cause) { return reply({ error: cause instanceof Error ? cause.message : 'Duties could not be read.' }, 503) }
  if (!day.hours) return reply({ error: 'This location has no academy hours for that day.' }, 409)
  const target = day.duties.find(item => item.id === duty.dutyId)
  if (!target) return reply({ error: 'That duty is not in the school catalogue.' }, 409)
  const verdict = target.verdicts.find(item => item.staffId === duty.personId)
  if (!verdict) return reply({ error: 'That person is not on the staff list for this school.' }, 409)
  if (!verdict.qualified) return reply({ error: `${verdict.name} is not qualified for ${target.name}.` }, 409)

  // The slot is the one chosen, not the duty's whole day: check the requested time itself.
  const day2 = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5))
  const start = day2(duty.startsAt)
  const end = start + duty.durationMinutes
  const personDay = day.staff.find(item => item.id === duty.personId)
  if (!personDay) return reply({ error: 'That person is not on the staff list for this school.' }, 409)
  if (!personDay.windows.some(window => window.from <= start && window.to >= end)) return reply({ error: 'That time is outside their hours.' }, 409)
  const clash = personDay.blocks.find(block => (block.kind !== 'duty' || block.priority === 'hold') && block.from < end && start < block.to)
  if (clash) return reply({ error: `That time is taken by ${clash.label.toLowerCase()}.` }, 409)

  const dates = occurrenceDates(duty.date, duty.throughDate, duty.repeat)
  if (body.dryRun === true) return reply({ ok: true, dryRun: true, dates, duty: { ...duty, name: target.name } })
  const current = await supabaseAdmin.from('academy_workspaces').select('revision').eq('tenant_id', access.tenantId).single()
  const settingsRevision = current.data?.revision
  if (typeof settingsRevision !== 'number') return reply({ error: 'School settings could not be read.' }, 503)

  // The tables are sealed by design; the writer function is the only way in, and it validates
  // eligibility, conflicts and revisions itself. Piping to the table would be refused with 42501.
  const { data, error } = await supabaseAdmin.rpc('write_operational_admin', {
    p_tenant: access.tenantId,
    p_actor: access.context?.membershipId,
    p_auth_source: access.context?.authSource || 'supabase',
    p_proposal: {
      action: 'create', id: crypto.randomUUID(), starts_on: duty.date, settings_revision: settingsRevision,
      person_id: duty.personId, responsibility_id: target.id, location_id: duty.locationId || personDay.locationIds[0] || '', room_id: '',
      starts_at: `${duty.startsAt}:00`, duration_minutes: duty.durationMinutes, repeat: duty.repeat,
      through_date: duty.throughDate, include_ten_minute_break: Boolean(duty.includeTenMinuteBreak),
      notes: duty.notes || '', reason: duty.reason,
    },
  })
  if (error) return reply({ error: error.code === '42501' ? 'Scheduling duties needs the events migration applied.' : error.message || 'The duty was not saved.' }, error.code === '42501' ? 503 : 422)
  return reply({ ok: true, assignment: data, dates }, 201)
}
