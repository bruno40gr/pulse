import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { crmSupabaseAdmin } from '@/lib/supabase/crm-admin'
import { runConversationEmailJob } from '@/lib/gmail/conversation-worker'
import { demoEnvironmentActive } from '@/lib/demo-environment'

export const maxDuration = 120
const headers = { 'Cache-Control': 'private, no-store' }

/** The scheduled worker's work, claimed now instead of at the next five-minute tick. */
export async function POST(request: Request) {
  if (demoEnvironmentActive()) return NextResponse.json({ error: 'Not available in the demo.' }, { status: 403, headers })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.communicationsRead })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  if (!access.context) return NextResponse.json({ error: 'Sign in to sync email.' }, { status: 403, headers })
  if (process.env.CONVERSATION_EMAIL_STORE !== '1') return NextResponse.json({ stored: 0, idle: true }, { headers })
  // The worker claims across mailboxes; a tenant without a connected mailbox has nothing to start.
  const { data: mailboxes, error } = await crmSupabaseAdmin.from('gmail_connections').select('id').eq('tenant_id', access.tenantId).limit(1)
  if (error) return NextResponse.json({ error: 'Email sync is unavailable. Try again shortly.' }, { status: 503, headers })
  if (!mailboxes?.length) return NextResponse.json({ stored: 0, idle: true }, { headers })
  const deadline = Date.now() + 45000
  let stored = 0, idle = false
  try {
    for (let batch = 0; batch < 12 && Date.now() < deadline; batch++) {
      const result = await runConversationEmailJob(Math.min(deadline, Date.now() + 20000))
      if ('idle' in result) { idle = true; break }
      // Gmail is throttling or refused this batch; stop instead of spending the
      // whole request on the same provider delay.
      if ('delayed' in result) break
      if ('processed' in result) stored += result.processed ?? 0
    }
  } catch { return NextResponse.json({ error: 'Email sync is unavailable. Try again shortly.' }, { status: 503, headers }) }
  return NextResponse.json({ stored, idle }, { headers })
}
