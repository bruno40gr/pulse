import { NextResponse } from 'next/server'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'
import { revokeAgentLink } from '@/lib/opus-import/agent-links'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return json({ error: access.error }, access.status)
  const { id } = await params
  if (!uuid.test(id)) return json({ error: 'Agent link not found.' }, 404)
  try {
    const revoked = await revokeAgentLink(access.tenantId, id)
    if (!revoked) return json({ error: 'Agent link not found or already used.' }, 404)
    return json({ success: true })
  } catch {
    return json({ error: 'Agent link could not be revoked.' }, 503)
  }
}
