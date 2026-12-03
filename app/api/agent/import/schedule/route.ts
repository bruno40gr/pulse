import { NextResponse } from 'next/server'
import { authenticateAgentConnection } from '@/lib/opus-import/agent-links'
import { loadImportSchedule, nextImportRun } from '@/lib/opus-import/schedule'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

function bearer(request: Request): string {
  const value = request.headers.get('authorization') || ''
  return value.toLowerCase().startsWith('bearer ') ? value.slice(7).trim() : ''
}

export async function GET(request: Request) {
  const connection = await authenticateAgentConnection(bearer(request))
  if (!connection.ok) return json({ error: 'Agent connection is invalid or revoked.' }, 401)
  try {
    const schedule = await loadImportSchedule(connection.tenantId)
    return json({
      enabled: schedule.enabled,
      frequency: schedule.frequency,
      interval_hours: schedule.intervalHours,
      times: schedule.times,
      timezone: schedule.timezone,
      next_run_at: nextImportRun(schedule),
    })
  } catch {
    return json({ error: 'Import schedule could not be loaded.' }, 503)
  }
}
