import { schedulingFinancialPilot } from '@/lib/scheduling-financial-pilot'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_PATTERN.test(value)

const VALID_KINDS = new Set([
  'reschedule_one_time',
  'reschedule_recurring',
  'cancel_lesson',
  'cancel_booking',
  'missed_lesson',
  'change_terms',
])
const VALID_INITIATORS = new Set(['family', 'teacher', 'school', 'staff'])
const VALID_SCOPES = new Set(['occurrence', 'series_from_date', 'booking'])

async function authorizeStaff(request: Request) {
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return { response: reply({ error: access.error }, access.status) }
  const role = access.context?.roleKey
  const context = access.context
  if (!context || (role !== 'owner' && role !== 'admin')) {
    return { response: reply({ error: 'Scheduling consequence actions require the school owner or an admin.' }, 403) }
  }
  if (!schedulingFinancialPilot(access.tenantId)) {
    return { response: reply({ error: 'Calendar corrections are not enabled.' }, 404) }
  }
  if (role === 'admin' && !context.permissions.has('calendar.correct')) {
    return { response: reply({ error: 'Calendar correction permission is required.' }, 403) }
  }
  const q = new URL(request.url).searchParams
  if (q.getAll('tenant').length !== 1 || [...q.keys()].some(key => key !== 'tenant')) {
    return { response: reply({ error: 'Choose one school.' }, 400) }
  }
  return {
    rpc: {
      p_tenant: access.tenantId,
      p_actor: context.membershipId,
      p_auth_source: context.authSource,
    },
  }
}

function mapRpcError(error: { code?: string; message?: string }) {
  if (error.code === '42501') return reply({ error: 'Owner or admin access is required.' }, 403)
  if (error.code === '22023') return reply({ error: error.message || 'Check the scheduling change inputs.' }, 400)
  if (error.code === 'P0002') return reply({ error: error.message || 'Proposal or record not found.' }, 404)
  if (error.code === 'PT409' || error.code === 'P0001' || error.code === '23P01') {
    return reply({ error: error.message || 'Consequence preview changed or conflicted. Review again before confirming.' }, 409)
  }
  return reply({ error: 'Scheduling financial consequences are unavailable right now.' }, 503)
}

export async function POST(request: Request) {
  const access = await authorizeStaff(request)
  if (access.response) return access.response

  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return reply({ error: 'Cross-origin scheduling consequence changes are not allowed.' }, 403)
  }
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return reply({ error: 'Use JSON.' }, 415)
  }

  let body: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 60_000) return reply({ error: 'Request is too large.' }, 413)
    body = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return reply({ error: 'Invalid JSON request.' }, 400)
  }

  const action = String(body?.action || '')
  if (action === 'preview') {
    const proposal = body.proposal as Record<string, unknown> | undefined
    if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) {
      return reply({ error: 'Provide a proposal to preview.' }, 400)
    }
    if (
      'hoursAhead' in proposal
      || ('proposedTeacherId' in proposal && (proposal.kind !== 'reschedule_one_time'
        || proposal.initiator !== 'staff' || !isUuid(proposal.proposedTeacherId)))
      || !VALID_KINDS.has(String(proposal.kind || ''))
      || !VALID_INITIATORS.has(String(proposal.initiator || ''))
      || (['cancel_lesson', 'cancel_booking'].includes(String(proposal.kind)) && proposal.initiator === 'staff')
      || !VALID_SCOPES.has(String(proposal.scope || 'occurrence'))
      || ('studentPersonId' in proposal
        ? !isUuid(proposal.studentPersonId) || !isUuid(proposal.occurrenceId) || !isUuid(proposal.seriesId)
          || !isUuid(proposal.enrollmentId) || 'studentId' in proposal || 'accountId' in proposal || proposal.kind === 'cancel_booking'
        : !isUuid(proposal.accountId))
    ) {
      return reply({ error: 'Check the change kind, initiator, scope, and account.' }, 400)
    }
    const { data, error } = await supabaseAdmin.rpc('preview_scheduling_financial_consequences', {
      ...access.rpc,
      p_proposal: proposal,
    })
    if (error?.code === 'PT409' && proposal.kind === 'reschedule_one_time') {
      if (error.message === 'Verify billing terms for this lesson') {
        return reply({ error: error.message, billingReview: 'Verify the enrollment’s billing terms before moving this lesson. The invoice impact is unknown.' }, 409)
      }
      if (error.message === 'Review billing coverage for all affected dates') {
        return reply({ error: error.message, billingReview: 'Both dates must fall within one verified billing period. Check the billing dates or choose another time.' }, 409)
      }
    }
    if (error) return mapRpcError(error)
    return reply({ ok: true, preview: data })
  }

  if (action === 'commit') {
    const decision = body.decision
    if (decision !== 'confirmed' && decision !== 'declined') {
      return reply({ error: 'Confirm or decline the reviewed change.' }, 400)
    }
    if (
      !isUuid(body.requestId)
      || !isUuid(body.proposalId)
      || typeof body.fingerprint !== 'string'
      || !/^[a-f0-9]{64}$/.test(body.fingerprint)
    ) {
      return reply({ error: 'Review the consequences again before confirming.' }, 400)
    }
    const { data, error } = await supabaseAdmin.rpc('commit_scheduling_financial_consequences', {
      ...access.rpc,
      p_request_id: body.requestId,
      p_proposal_id: body.proposalId,
      p_fingerprint: body.fingerprint,
      p_decision: decision,
    })
    if (error) return mapRpcError(error)
    return reply({ ok: true, result: data })
  }

  if (action === 'reverse') {
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    if (!isUuid(body.requestId) || !isUuid(body.proposalId) || !reason || reason.length > 500) {
      return reply({ error: 'Provide a valid request ID, proposal ID, and reason to reverse.' }, 400)
    }
    const { data, error } = await supabaseAdmin.rpc('reverse_scheduling_financial_consequences', {
      ...access.rpc,
      p_request_id: body.requestId,
      p_proposal_id: body.proposalId,
      p_reason: reason,
    })
    if (error) return mapRpcError(error)
    return reply({ ok: true, result: data })
  }

  if (action === 'reconcile') {
    if (!isUuid(body.accountId)) return reply({ error: 'Choose an account to reconcile.' }, 400)
    const { data, error } = await supabaseAdmin.rpc('reconcile_scheduling_financial_state', {
      ...access.rpc,
      p_account: body.accountId,
    })
    if (error) return mapRpcError(error)
    return reply({ ok: true, reconciliation: data })
  }

  return reply({ error: 'Choose preview, commit, reverse, or reconcile.' }, 400)
}
