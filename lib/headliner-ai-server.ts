import { supabaseAdmin } from '@/lib/supabase/admin'
import { contentJson } from '@/lib/website-content-server'
import { headlinerAiProvider, headlinerRateCard, measureHeadlinerUsage, type HeadlinerAiOperation } from './headliner-ai-usage'

type HeadlinerProviderRequest<T> = {
  tenantId: string
  membershipId: string
  draftId: string
  requestId: string
  retryOf: string | null
  operation: HeadlinerAiOperation
  model: string
  reservationMicros: number
  source: string | null
  apiKey: string
  url: string
  body: string | FormData
  timeoutMs: number
  decode: (result: Record<string, unknown>) => Promise<{ value: T; photoPreview?: string }> | { value: T; photoPreview?: string }
}

const genericError = 'The AI request could not finish. You can keep editing the flyer.'

// Provider messages can echo prompts and filenames. Only emit known, fixed labels.
export function providerFailureLabels(value: unknown) {
  const error = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const pick = (field: unknown, allowed: string[]) => typeof field === 'string' && allowed.includes(field) ? field : 'unknown'
  return {
    type: pick(error.type, ['invalid_request_error', 'server_error', 'image_generation_user_error', 'rate_limit_error']),
    code: pick(error.code, ['invalid_value', 'invalid_image', 'invalid_image_format', 'invalid_image_size', 'image_too_large',
      'unsupported_parameter', 'unsupported_value', 'unknown_parameter', 'string_above_max_length', 'model_not_found',
      'content_policy_violation', 'moderation_blocked', 'billing_hard_limit_reached', 'insufficient_quota']),
    param: pick(error.param, ['image', 'image[]', 'model', 'size', 'prompt', 'quality', 'output_format', 'output_compression']),
  }
}

function reservationResponse(receipt: { status?: string; attemptId?: string; result?: string } | null) {
  const messages = {
    school_daily: 'This school has reached its daily flyer AI allowance. Manual editing is still available.',
    school_monthly: 'This school has reached its monthly flyer AI allowance. Manual editing is still available.',
    global_monthly: 'The shared flyer AI budget has been reached for this month. Manual editing is still available.',
  }
  const status = receipt?.status
  if (status && Object.prototype.hasOwnProperty.call(messages, status)) {
    return contentJson({ error: messages[status as keyof typeof messages] }, 429)
  }
  if (status === 'source_unavailable') return contentJson({ error: 'The selected photo or its approval is no longer available.' }, 409)
  if (receipt?.status === 'duplicate') {
    const error = receipt.result === 'pending' ? 'This request is already in progress. Wait before trying again.'
      : receipt.result === 'failed' ? 'The previous request failed. You can retry it.'
      : receipt.result === 'unknown' ? 'The previous request result is unavailable. You can retry it.'
      : 'The previous request already finished. Start a new request if you want another result.'
    return contentJson({ error, attemptId: receipt.attemptId, result: receipt.result }, 409)
  }
  if (status === 'conflict' || status === 'invalid_retry') return contentJson({ error: 'Start a new flyer request. This retry could not be linked.' }, 409)
  return contentJson({ error: genericError }, 503)
}

export async function callHeadlinerProvider<T>(input: HeadlinerProviderRequest<T>) {
  const { data: receipt, error } = await supabaseAdmin.rpc('authorize_headliner_ai', {
    p_tenant: input.tenantId, p_actor: input.membershipId, p_draft: input.draftId, p_request: input.requestId,
    p_retry: input.retryOf, p_operation: input.operation, p_provider: headlinerAiProvider, p_model: input.model,
    p_rate_card: headlinerRateCard, p_reservation: input.reservationMicros, p_source: input.source,
  })
  if (error || receipt?.status !== 'reserved' || typeof receipt.attemptId !== 'string') {
    return { ok: false as const, response: reservationResponse(error ? null : receipt) }
  }

  const attempt = receipt.attemptId
  const pending = () => supabaseAdmin.from('headliner_flyer_attempts')
    .update({ dispatched_at: new Date().toISOString() }).eq('tenant_id', input.tenantId).eq('id', attempt)
    .eq('result', 'pending').is('dispatched_at', null).select('id').maybeSingle()
  const { data: dispatch, error: dispatchError } = await pending()
  if (dispatchError || !dispatch) return { ok: false as const, response: contentJson({ error: genericError }, 503) }

  let providerStatus: number | null = null
  let providerRequestId: string | null = null
  let meter: ReturnType<typeof measureHeadlinerUsage> = { usage: { input_tokens: undefined, output_tokens: undefined, total_tokens: undefined, input_tokens_details: undefined }, estimatedMicros: null }
  let result: Awaited<ReturnType<typeof input.decode>> | undefined
  try {
    const headers = new Headers({ Authorization: `Bearer ${input.apiKey}`, 'X-Client-Request-Id': input.requestId })
    if (typeof input.body === 'string') headers.set('Content-Type', 'application/json')
    const response = await fetch(input.url, {
      method: 'POST', headers, body: input.body, signal: AbortSignal.timeout(input.timeoutMs), redirect: 'error',
    })
    providerStatus = response.status
    providerRequestId = response.headers.get('x-request-id')?.slice(0, 200) ?? null
    const reply = await response.json()
    meter = measureHeadlinerUsage(input.operation, reply?.usage)
    if (!response.ok) {
      console.warn('[studio-provider]', { attempt, status: providerStatus, ...providerFailureLabels(reply?.error) })
      throw new Error('The provider refused the request.')
    }
    result = await input.decode(reply)
  } catch {
    // Provider failures and timeouts can still incur a charge. An unpriced attempt retains its reserve.
  }

  const { error: settleError } = await supabaseAdmin.from('headliner_flyer_attempts').update({
    result: result ? 'succeeded' : 'failed',
    provider_request_id: providerRequestId, provider_status: providerStatus, usage: meter.usage,
    estimated_micros: meter.estimatedMicros, settled_at: new Date().toISOString(),
    ...(result?.photoPreview ? { photo_preview: result.photoPreview } : {}),
  }).eq('tenant_id', input.tenantId).eq('id', attempt).eq('result', 'pending')
  if (settleError) return { ok: false as const, response: contentJson({ error: genericError, attemptId: attempt, result: 'pending' }, 503) }
  if (!result) return { ok: false as const, response: contentJson({ error: genericError, attemptId: attempt, result: 'failed' }, 503) }
  return { ok: true as const, attempt, value: result.value }
}
