/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic provider and tenant fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const origin = 'https://synthetic.invalid'
const draftId = '00000000-0000-0000-0000-000000000730'
const requestId = '00000000-0000-0000-0000-000000000731'
const attemptId = '00000000-0000-0000-0000-000000000732'
const priorId = '00000000-0000-0000-0000-000000000733'
const url = `${origin}/api/website-content/flyer?tenant=${HEAD}`
const usageUrl = `${origin}/api/website-content/flyer/usage?tenant=${HEAD}`
const suggestion = { headline: 'Spring recital', supportingText: 'Hear the ensembles', designId: 'concert' }
const input = { action: 'suggest', title: 'Recital', supportingText: '', location: 'Studio', date: '2027-01-01', time: '15:00', draftId, requestId }

function setup({ reservation = { status: 'reserved', attemptId }, syntheticFetch, school = HEAD } = {}) {
  const harness = createHarness()
  harness.setScenario({
    authUser: { id: 'auth' }, syntheticFetch, env: { HEADLINER_FLYER_AI_ENABLED: '1', OPENAI_API_KEY: 'synthetic-only' },
    rpcResults: { authorize_headliner_ai: reservation, headliner_ai_monthly_usage: { allowanceMicros: 5_000_000 } },
    fixtures: {
      tenant_memberships: [{ id: 'mine', tenant_id: school, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
      roles: [{ id: 'owner', tenant_id: school, key: 'owner' }],
      headliner_flyer_attempts: [{ tenant_id: school, id: attemptId, result: 'pending', dispatched_at: null }],
    },
  })
  return {
    harness, meter: harness.load('lib/headliner-ai-usage.ts'),
    flyer: harness.load('app/api/website-content/flyer/route.ts'),
    usage: harness.load('app/api/website-content/flyer/usage/route.ts'),
  }
}

const post = (url, body) => new Request(url, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(body) })

test('OpenAI estimates normalize tokens, keep precision, and retain the reserve for partial usage', () => {
  const { meter } = setup()
  assert.equal(meter.measureHeadlinerUsage('suggest', { prompt_tokens: 1000, completion_tokens: 150, total_tokens: 1150 }).estimatedMicros, 240)
  assert.equal(meter.measureHeadlinerUsage('edit', {
    input_tokens: 2000, output_tokens: 1000, total_tokens: 3000, input_tokens_details: { text_tokens: 800, image_tokens: 1200 },
  }).estimatedMicros, 43600)
  assert.equal(meter.measureHeadlinerUsage('edit', { input_tokens: 2000, output_tokens: 1000, total_tokens: 3000 }).estimatedMicros, 46000)
  assert.equal(meter.measureHeadlinerUsage('edit', { total_tokens: 7 }).estimatedMicros, null)
  assert.equal(meter.measureHeadlinerUsage('suggest', { prompt_tokens: 100, completion_tokens: 20, total_tokens: 100 }).estimatedMicros, null)
  assert.equal(meter.formatHeadlinerMicros(240), '$0.00024')
})

test('a provider receipt and valid cost are recorded for retries without storing provider content', async () => {
  const { flyer, harness } = setup({ syntheticFetch: async (url, options) => {
    assert.equal(options.headers.get('X-Client-Request-Id'), requestId)
    assert.match(url, /chat\/completions$/)
    return Response.json({
      choices: [{ message: { content: JSON.stringify(suggestion) } }],
      usage: { prompt_tokens: 1000, completion_tokens: 150, total_tokens: 1150, avoid_recording: 'private text' },
    }, { headers: { 'x-request-id': 'provider-usage-receipt' } })
  } })
  const response = await flyer.POST(post(url, { ...input, retryOf: priorId }))
  assert.equal(response.status, 200)
  const attempts = harness.getWrites()
  const reservation = attempts.find(write => write.table === 'authorize_headliner_ai')
  assert.equal(reservation.payload.p_retry, priorId)
  assert.equal(reservation.payload.p_tenant, HEAD)
  assert.equal(reservation.payload.p_draft, draftId)
  assert.equal(reservation.payload.p_provider, 'openai')
  assert.equal(reservation.payload.p_operation, 'suggest')
  const dispatch = attempts.findIndex(write => write.table === 'headliner_flyer_attempts' && write.payload.dispatched_at)
  const completion = attempts.findIndex(write => write.table === 'headliner_flyer_attempts' && write.payload.settled_at)
  assert.ok(dispatch >= 0 && completion > dispatch)
  assert.equal(attempts[completion].payload.estimated_micros, 240)
  assert.equal(attempts[completion].payload.provider_request_id, 'provider-usage-receipt')
  assert.equal(attempts[completion].payload.provider_status, 200)
  assert.ok(!JSON.stringify(attempts[completion]).includes('private text'))
})

test('caps and replay avoid the provider, and an ambiguous provider failure stays unpriced', async () => {
  let calls = 0
  const fakeTimeout = async () => { calls++; throw new Error('Timed out') }
  for (const status of ['school_daily', 'school_monthly', 'global_monthly', 'duplicate']) {
    const { flyer } = setup({ reservation: { status, attemptId, result: 'pending' }, syntheticFetch: fakeTimeout })
    const response = await flyer.POST(post(url, input))
    assert.equal(response.status, status === 'duplicate' ? 409 : 429)
    if (status !== 'duplicate') assert.match((await response.json()).error, /Manual editing is still available/)
  }
  assert.equal(calls, 0)
  const timedOut = setup({ syntheticFetch: fakeTimeout })
  const result = await timedOut.flyer.POST(post(url, input))
  assert.equal(result.status, 503)
  assert.equal((await result.json()).attemptId, attemptId)
  assert.equal(calls, 1)
  const settled = timedOut.harness.getWrites().find(write => write.payload.settled_at)
  assert.equal(settled.payload.estimated_micros, null)
  assert.equal(settled.payload.provider_status, null)
  assert.equal(settled.payload.result, 'failed')
})

test('a rejected provider request exposes only allowlisted diagnostic labels, without retrying or pricing it', async () => {
  let calls = 0
  const error = { type: 'invalid_request_error', code: 'invalid_value', param: 'size', message: 'private text' }
  const { harness, flyer } = setup({ syntheticFetch: async () => {
    calls++
    return Response.json({ error }, { status: 400 })
  } })
  const { providerFailureLabels } = harness.load('lib/headliner-ai-server.ts')
  assert.deepEqual({ ...providerFailureLabels(error) }, { type: error.type, code: error.code, param: error.param })
  for (const bad of [null, 'private text', { type: 'private text', code: 'private text', param: 'private text' }]) {
    assert.deepEqual({ ...providerFailureLabels(bad) }, { type: 'unknown', code: 'unknown', param: 'unknown' })
  }
  const response = await flyer.POST(post(url, input))
  assert.equal(response.status, 503)
  assert.equal(calls, 1)
  const receipt = harness.getWrites().find(write => write.payload.settled_at).payload
  assert.equal(receipt.provider_status, 400)
  assert.equal(receipt.estimated_micros, null)
  assert.doesNotMatch(JSON.stringify([receipt, await response.json()]), /private text/)
})

test('monthly reporting and first PNG export are scoped to the signed-in school', async () => {
  const { usage, harness } = setup()
  const response = await usage.GET(new Request(usageUrl))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).allowanceMicros, 5_000_000)
  assert.equal(harness.getQueries().find(query => query.table === 'headliner_ai_monthly_usage').payload.p_tenant, HEAD)
  assert.equal((await setup({ school: DEMO }).usage.GET(new Request(usageUrl))).status, 403)
  assert.equal((await usage.POST(post(usageUrl, { draftId }))).status, 204)
  const exportRecord = harness.getWrites().find(write => write.table === 'headliner_flyer_first_exports')
  assert.equal(exportRecord.payload.tenant_id, HEAD)
  assert.equal(exportRecord.payload.draft_id, draftId)
})
