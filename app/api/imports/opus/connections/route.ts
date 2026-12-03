import { NextResponse } from 'next/server'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'
import { createAgentConnection, listAgentConnections } from '@/lib/opus-import/agent-links'
import type { ImportReportType } from '@/lib/opus-import/model'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })

export async function GET(request: Request) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  try {
    return json({ connections: await listAgentConnections(access.tenantId) })
  } catch {
    return json({ error: 'Agent connections could not be loaded.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json({ error: 'Use JSON.' }, 415)
  }
  try {
    const body = await request.json().catch(() => null) as { report_type?: unknown } | null
    const reportType = body?.report_type
    if (reportType !== 'attendance' && reportType !== 'subscriptions') {
      return json({ error: 'Choose attendance or subscriptions.' }, 400)
    }
    const created = await createAgentConnection(access.tenantId, reportType as ImportReportType)
    return json({ connection: created.connection, token: created.token }, 201)
  } catch {
    return json({ error: 'Agent connection could not be created.' }, 503)
  }
}
