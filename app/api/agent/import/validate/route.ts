import { NextResponse } from 'next/server'
import { authenticateAgentLink } from '@/lib/opus-import/agent-links'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return NextResponse.json({ error: 'Use JSON.' }, { status: 415, headers })
  }
  const body = await request.json().catch(() => null) as { token?: unknown } | null
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  const link = await authenticateAgentLink(token)
  if (!link.ok) {
    return NextResponse.json(
      { error: link.reason === 'expired' ? 'This upload link has expired.' : 'This upload link is no longer valid.' },
      { status: link.reason === 'expired' ? 410 : 404, headers },
    )
  }
  return NextResponse.json({ report_type: link.reportType, expires_at: link.expiresAt }, { headers })
}
