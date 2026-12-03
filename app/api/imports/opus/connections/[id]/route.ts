import { NextResponse } from 'next/server'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'
import { revokeAgentConnection } from '@/lib/opus-import/agent-links'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  const { id } = await params
  if (!uuid.test(id)) return json({ error: 'Agent connection not found.' }, 404)
  try {
    const revoked = await revokeAgentConnection(access.tenantId, id)
    if (!revoked) return json({ error: 'Agent connection not found or already revoked.' }, 404)
    return json({ success: true })
  } catch {
    return json({ error: 'Agent connection could not be revoked.' }, 503)
  }
}
