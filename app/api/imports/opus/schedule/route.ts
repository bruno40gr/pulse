import { NextResponse } from 'next/server'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'
import { loadImportSchedule, nextImportRun, saveImportSchedule } from '@/lib/opus-import/schedule'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

export async function GET(request: Request) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  try {
    const schedule = await loadImportSchedule(access.tenantId)
    return json({ schedule, next_run_at: nextImportRun(schedule) })
  } catch {
    return json({ error: 'Import schedule could not be loaded.' }, 503)
  }
}

export async function PUT(request: Request) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json({ error: 'Use JSON.' }, 415)
  }
  try {
    const body = await request.json().catch(() => null)
    const schedule = await saveImportSchedule(access.tenantId, body)
    return json({ schedule, next_run_at: nextImportRun(schedule) })
  } catch (cause) {
    const message = cause instanceof Error && cause.message === 'Invalid import schedule.'
      ? cause.message
      : 'Import schedule could not be saved.'
    return json({ error: message }, cause instanceof Error && cause.message === 'Invalid import schedule.' ? 400 : 503)
  }
}
