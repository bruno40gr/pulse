import { NextResponse } from 'next/server'
import { resetTenantContactData } from '@/lib/reset-contact-data'
import { requirePermission } from '@/lib/request-context'
import { PERMISSIONS } from '@/lib/permissions'

export async function POST(request: Request) {
  try {
    const url = new URL(request.url)
    const tenantId = url.searchParams.get('tenant')
    // Destructive work names its tenant explicitly; no silent fallback to a default school.
    if (!tenantId) return NextResponse.json({ error: 'Choose the workspace to reset.' }, { status: 400 })

    const permission = await requirePermission(request, tenantId, PERMISSIONS.contactsDelete)
    if (!permission.ok) return NextResponse.json({ error: permission.error }, { status: permission.status })

    const body = await request.json()
    if (body?.confirm !== 'RESET') {
      return NextResponse.json({ error: 'Type RESET to confirm.' }, { status: 400 })
    }

    const { deleted } = await resetTenantContactData(tenantId)
    return NextResponse.json({ success: true, deleted })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}
