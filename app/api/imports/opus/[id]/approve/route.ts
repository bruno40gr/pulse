import { NextResponse } from 'next/server'
import { requireImportAdministrator } from '@/lib/opus-import/admin-access'
import { commitImportBatch } from '@/lib/opus-import/commit'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'private, no-store' }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireImportAdministrator(request)
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  const { id } = await params
  if (!uuid.test(id)) return NextResponse.json({ error: 'Import batch not found.' }, { status: 404, headers })
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return NextResponse.json({ error: 'Use JSON.' }, { status: 415, headers })
  }
  try {
    const body = await request.json().catch(() => null) as { approve_new_enrollments?: unknown } | null
    if (!body || typeof body !== 'object' || (body.approve_new_enrollments !== undefined && typeof body.approve_new_enrollments !== 'boolean')) {
      return NextResponse.json({ error: 'Invalid approval.' }, { status: 400, headers })
    }
    const result = await commitImportBatch({
      tenantId: access.tenantId,
      batchId: id,
      approveNewEnrollments: body.approve_new_enrollments === true,
    })
    return NextResponse.json(result, { headers })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message === 'Import batch not found.') return NextResponse.json({ error: message }, { status: 404, headers })
    if (message === 'This import is already being committed.') return NextResponse.json({ error: message }, { status: 409, headers })
    if (message === 'This export was replaced by a newer one. Review the latest import.') return NextResponse.json({ error: message }, { status: 409, headers })
    return NextResponse.json({ error: 'The import could not be committed. Re-open the review and try again.' }, { status: 503, headers })
  }
}
