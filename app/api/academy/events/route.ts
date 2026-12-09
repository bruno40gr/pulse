import { NextResponse } from 'next/server'
import { date, uuid } from '@/lib/enrollment/native-enrollment'
import { PERMISSIONS } from '@/lib/permissions'
import { eventStaffMinimum, type SetupRecord } from '@/lib/school-setup-content'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { authorizeTenantRequest } from '@/lib/tenant-request'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max

async function accessFor(request: Request) {
  if (process.env.ENABLE_OPERATIONAL_EVENTS !== 'true') return { response: reply({ error: 'Events are not enabled.' }, 404) }
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.schedulingManage, allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  if (!access.context) return { response: reply({ error: 'A staff account is required.' }, 403) }
  return { identity: { p_tenant: access.tenantId, p_actor: access.context.membershipId, p_auth_source: access.context.authSource } }
}

async function catalogue(tenant: string) {
  const { data, error } = await supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', tenant).maybeSingle()
  if (error) throw error
  const setup = data?.state?.setup as { eventTypes?: SetupRecord[]; locations?: SetupRecord[]; teachers?: SetupRecord[]; school?: SetupRecord[] } | undefined
  return {
    event_types: (setup?.eventTypes ?? [])
      .filter(record => record.values.enabled === 'Yes' && record.values.name.trim())
      .map(record => ({ id: record.id, name: record.values.name, description: record.values.description ?? '', minimum_staff: eventStaffMinimum(record.values) })),
    locations: (setup?.locations ?? []).map(record => ({
      id: record.id, name: record.values.name,
      rooms: (record.rooms ?? []).map(room => ({ id: room.id, name: room.name, capacity: room.capacity })),
    })),
    school_name: setup?.school?.[0]?.values.name ?? '',
    staff: (setup?.teachers ?? []).map(record => ({ id: record.id, values: { name: record.values.name } })),
  }
}

export async function GET(request: Request) {
  const { identity, response } = await accessFor(request)
  if (response) return response
  const raw = new URL(request.url).searchParams.get('offset') ?? '0'
  const offset = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(offset) || offset > 2147483597) return reply({ error: 'Invalid event list page.' }, 400)
  try {
    const [{ data, error }, setup] = await Promise.all([
      supabaseAdmin.rpc('list_operational_events', { ...identity, p_offset: offset }),
      catalogue(identity.p_tenant),
    ])
    if (error || !Array.isArray(data)) throw new Error('Event list unavailable')
    return reply({ events: data.slice(0, 50), next_offset: data.length > 50 ? offset + 50 : null, ...setup })
  } catch {
    return reply({ error: 'Events could not be loaded. Please try again.' }, 503)
  }
}

export async function POST(request: Request) {
  const { identity, response } = await accessFor(request)
  if (response) return response
  const input: unknown = await request.json().catch(() => null)
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reply({ error: 'Enter the event details.' }, 400)
  const { id, name, event_type_id, location_id, room_id, starts_on, through_date,
    starts_at, duration_minutes, capacity, notes } = input as Record<string, unknown>
  if (!uuid(id) || !text(name, 200) || !text(event_type_id, 200) || !text(location_id, 200)
    || !text(room_id, 200) || !date(starts_on) || (through_date !== undefined && !date(through_date))
    || typeof starts_at !== 'string' || !/^(0[6-9]|1[0-9]|2[01]):(00|30)$/.test(starts_at)
    || typeof duration_minutes !== 'number' || !Number.isInteger(duration_minutes) || duration_minutes < 30 || duration_minutes > 960 || duration_minutes % 30 !== 0
    || typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1 || capacity > 5000
    || (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000))) {
    return reply({ error: 'Check the event type, room, schedule and capacity.' }, 400)
  }
  const lastDate = through_date ?? starts_on
  const startMinute = Number(starts_at.slice(0, 2)) * 60 + Number(starts_at.slice(3))
  if (lastDate < starts_on || Date.parse(lastDate) - Date.parse(starts_on) > 364 * 86400000 || startMinute + duration_minutes > 1320) {
    return reply({ error: 'Check the event dates and finish time.' }, 400)
  }
  try {
    const setup = await catalogue(identity.p_tenant)
    const type = setup.event_types.find(record => record.id === event_type_id)
    const room = setup.locations.find(record => record.id === location_id)?.rooms.find(record => record.id === room_id)
    if (!type || !room) return reply({ error: 'Choose an available event type and room from School Setup.' }, 400)
    const { data, error } = await supabaseAdmin.rpc('write_operational_event', {
      ...identity, p_proposal: { action: 'create', reason: 'Event created by staff', id, name: name.trim(),
        event_type_id, event_type_name: type.name, location_id, room_id, starts_on, through_date: lastDate,
        starts_at, duration_minutes, capacity, notes: notes ?? '' },
    })
    if (error?.code === '23P01' || error?.code === '23505') return reply({ error: 'That room is already booked for part of the event. Choose another room or time.' }, 409)
    if (error?.code === 'P0004') return reply({ error: error.message }, 422)
    if (error || !data) throw new Error('Event save unavailable')
    return reply({ event: data }, 201)
  } catch {
    return reply({ error: 'The event could not be saved. Please try again.' }, 503)
  }
}