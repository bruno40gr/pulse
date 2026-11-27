import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const operationalCalendarUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const keys = (value: Record<string, unknown>, expected: string[]) => Object.keys(value).sort().join(',') === expected.sort().join(',')
const date = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const duration = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 720
const time = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d:00$/.test(value)

export type CalendarCorrection = {
  series_id: string
  revision: number
  reason: string
  scope: 'series_from_date' | 'occurrence' | 'reversal' | 'end_schedule'
  patch: Record<string, unknown>
}

/** Strict allowlist: tenant, actor, timezone, provenance and domain states are not writable. */
export function calendarCorrection(value: unknown): CalendarCorrection | null {
  if (!object(value) || !keys(value, ['series_id', 'revision', 'reason', 'scope', 'patch']) || !operationalCalendarUuid(value.series_id) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !text(value.reason, 2000) || !object(value.patch)) return null
  const p = value.patch
  if (value.scope === 'end_schedule') {
    if (!keys(p, ['cancel_from']) || typeof p.cancel_from !== 'string' || p.cancel_from.length !== 19 || p.cancel_from[10] !== 'T' || !date(p.cancel_from.slice(0, 10)) || !time(p.cancel_from.slice(11))) return null
  } else if (value.scope === 'reversal') {
    if (!keys(p, ['change_id']) || !operationalCalendarUuid(p.change_id)) return null
  } else {
    if (!duration(p.duration_minutes) || !operationalCalendarUuid(p.teacher_person_id) || !text(p.location, 200) || !text(p.room, 200)) return null
    if (value.scope === 'series_from_date') {
      if (!keys(p, ['effective_from', 'weekday', 'lesson_time', 'duration_minutes', 'teacher_person_id', 'location', 'room']) || !date(p.effective_from) || !Number.isInteger(p.weekday) || Number(p.weekday) < 0 || Number(p.weekday) > 6 || !time(p.lesson_time)) return null
    } else if (value.scope === 'occurrence') {
      if (!keys(p, ['occurrence_id', 'wall_start', 'duration_minutes', 'teacher_person_id', 'location', 'room', 'status']) || !operationalCalendarUuid(p.occurrence_id) || typeof p.wall_start !== 'string' || p.wall_start.length !== 19 || p.wall_start[10] !== 'T' || !date(p.wall_start.slice(0, 10)) || !time(p.wall_start.slice(11)) || !['confirmed', 'cancelled'].includes(String(p.status))) return null
    } else return null
  }
  return value as CalendarCorrection
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (object(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}
type PreviewIdentity = { tenantId: string; membershipId: string; authSource: string }
const hash = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex')
const lifetime = 5 * 60 * 1000

/** Dedicated secret, never a public env value or fallback credential. */
export function operationalCalendarSecret(): string | null {
  const secret = process.env.OPERATIONAL_CALENDAR_PREVIEW_SECRET
  return typeof secret === 'string' && Buffer.byteLength(secret) >= 32 ? secret : null
}
export function signCalendarPreview(identity: PreviewIdentity, correction: CalendarCorrection, fingerprint: string, secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ v: 1, ...identity, requestHash: hash(correction), fingerprint, issuedAt: now, expiresAt: now + lifetime })).toString('base64url')
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`
}
export function verifyCalendarPreview(token: unknown, identity: PreviewIdentity, correction: CalendarCorrection, secret: string, now = Date.now()): string | null {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null
    const parts = token.split('.')
    if (parts.length !== 2 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null
    const expected = createHmac('sha256', secret).update(parts[0]).digest()
    const actual = Buffer.from(parts[1], 'base64url')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
    const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    if (p.v !== 1 || p.tenantId !== identity.tenantId || p.membershipId !== identity.membershipId || p.authSource !== identity.authSource || p.requestHash !== hash(correction) || !Number.isSafeInteger(p.issuedAt) || !Number.isSafeInteger(p.expiresAt) || p.issuedAt > now || p.expiresAt <= now || p.expiresAt - p.issuedAt !== lifetime || typeof p.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(p.fingerprint)) return null
    return p.fingerprint
  } catch { return null }
}

export function calendarCorrectionRpc(identity: PreviewIdentity, correction: CalendarCorrection) {
  return { p_tenant: identity.tenantId, p_actor: identity.membershipId, p_auth_source: identity.authSource, p_series: correction.series_id, p_revision: correction.revision, p_reason: correction.reason, p_scope: correction.scope, p_patch: correction.patch }
}