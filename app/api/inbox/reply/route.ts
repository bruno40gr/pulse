import { NextResponse } from 'next/server'
import { writeAccountAuditEvent } from '@/lib/account-audit'
import { authorizeCommunicationSend } from '@/lib/communication-authorization'
import { supabaseAdmin } from '@/lib/supabase/admin'
import twilio from 'twilio'
import { toE164PhoneNumber } from '@/lib/phone'
import { communicationRecipients, validContactSelection } from '@/lib/communication-recipient-directory'
import { smsDestination } from '@/lib/communication-recipients'
import { demoEnvironmentActive } from '@/lib/demo-environment'

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'

export async function POST(request: Request) {
  if (demoEnvironmentActive()) return NextResponse.json({ error: 'Not available in the demo.' }, { status: 403 })
  try {
    const authorization = await authorizeCommunicationSend(request, DEFAULT_TENANT_ID)
    if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: authorization.status })
    const { tenantId } = authorization

    const { contact_id, body, to_phone, media_url, direct_sms } = await request.json()

    if (media_url) {
      try {
        if (typeof media_url !== 'string' || new URL(media_url).protocol !== 'https:') throw new Error('Invalid media URL')
      } catch {
        return NextResponse.json({ error: 'A valid HTTPS media URL is required' }, { status: 400 })
      }
    }

    if (!body?.trim() || !to_phone) {
      return NextResponse.json({ error: 'Body and to_phone are required' }, { status: 400 })
    }

    if (direct_sms !== undefined && direct_sms !== true) return NextResponse.json({ error: 'Invalid SMS selection.' }, { status: 400 })
    if (!validContactSelection([contact_id])) return NextResponse.json({ error: 'Choose a verified contact before replying.' }, { status: 409 })
    const audience = await communicationRecipients(tenantId, [contact_id], 'sms', direct_sms ? 'direct' : 'routed')
    if (typeof to_phone !== 'string') return NextResponse.json({ error: 'Invalid phone.' }, { status: 400 })
    const recipient = audience.recipients.find(candidate => candidate.destination === smsDestination(to_phone))
    if (audience.excluded.length || !recipient) {
      return NextResponse.json({ error: 'SMS recipient is unavailable, ambiguous, opted out, or changed. Review the contact before replying.' }, { status: 409 })
    }

    // Demo mode — simulate reply without hitting Twilio
    if (authorization.demo) {
      await supabaseAdmin.from('messages').insert({
        tenant_id: tenantId,
        contact_id,
        direction: 'outbound',
        channel: 'sms',
        body,
        status: 'delivered',
        twilio_sid: `DEMO_${Date.now()}`,
        to_phone: recipient.destination,
        from_phone: null,
        ...(media_url ? { media_url } : {}),
      })
      return NextResponse.json({ success: true, demo: true })
    }

    const { data: twilioConfig } = await supabaseAdmin
      .from('twilio_config')
      .select('*')
      .eq('tenant_id', tenantId)
      .single()

    if (!twilioConfig) {
      return NextResponse.json({ error: 'Twilio not configured' }, { status: 400 })
    }

    const client = twilio(twilioConfig.account_sid, twilioConfig.auth_token)

    const normalizedToPhone = toE164PhoneNumber(recipient.destination)
    if (!normalizedToPhone) return NextResponse.json({ error: 'A valid recipient phone is required' }, { status: 400 })
    const callbackOrigin = process.env.PULSE_APP_URL?.trim().replace(/\/$/, '') || new URL(request.url).origin
    const statusCallback = `${callbackOrigin}/api/twilio/status`
    const msg = await client.messages.create({
      body,
      from: twilioConfig.phone_number,
      to: normalizedToPhone,
      statusCallback,
      ...(media_url ? { mediaUrl: [media_url] } : {}),
    })

    const failedStatus = msg.status === 'undelivered' || msg.status === 'failed'
    const errorMessage = [msg.errorCode, msg.errorMessage].filter(Boolean).join(' ') || null

    const messageRow = {
      tenant_id: tenantId,
      contact_id,
      direction: 'outbound',
      channel: 'sms',
      body,
      status: msg.status || 'sent',
      error_message: errorMessage,
      twilio_sid: msg.sid,
      to_phone: normalizedToPhone,
      from_phone: twilioConfig.phone_number,
      ...(media_url ? { media_url } : {}),
    }

    // messages.contact_id still has an FK to the legacy `contacts` table; fall back to null
    // when the person isn't present there so the message is still recorded.
    const { error: insertError } = await supabaseAdmin.from('messages').insert(messageRow)
    if (insertError) {
      if (insertError.code !== '23503') throw insertError
      const { error: fallbackError } = await supabaseAdmin.from('messages').insert({ ...messageRow, contact_id: null })
      if (fallbackError) throw fallbackError
    }

    if (failedStatus) {
      return NextResponse.json({
        error: errorMessage
          ? `Message not delivered: ${errorMessage}`
          : 'Message could not be delivered. Check your Twilio number registration (A2P 10DLC).',
      }, { status: 502 })
    }

    const auditRecorded = await writeAccountAuditEvent({
      tenantId,
      actorMembershipId: authorization.context.membershipId,
      eventType: 'communications.reply_sent',
      metadata: { contact_id: contact_id || null },
    })

    return NextResponse.json({ success: true, sid: msg.sid, auditRecorded })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}