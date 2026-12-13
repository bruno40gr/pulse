/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic route checks; no provider calls. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const routePath = 'app/api/website-content/generate/route.ts'
const text = 'Our students played together at the academy showcase. Families attended.'
// A length-preserving polish: the route keeps the owner's length now, so a fixture that grew a
// sentence would be handed back unchanged.
const writing = { text: 'Students played together at the academy showcase. Their families attended.' }
function scenario(role = 'admin', tenant = HEAD) {
  return {
    authUser: { id: 'auth' }, env: { ANTHROPIC_API_KEY: 'synthetic-only' },
    allowSyntheticAI: true, syntheticAIText: JSON.stringify(writing),
    fixtures: {
      tenant_memberships: [{ id: 'member', tenant_id: tenant, person_id: 'person', auth_user_id: 'auth', role_id: 'role', status: 'active' }],
      roles: [{ id: 'role', tenant_id: tenant, key: role }],
      tenant_settings: [{ tenant_id: HEAD, brand_voice: 'Warm and specific. No hype.', brand_markdown: 'Celebrate learning, not perfection.' }],
    },
  }
}
const request = (body = { field: 'summary', text }, origin = 'http://synthetic.invalid') => new Request(`http://synthetic.invalid/api/website-content/generate?tenant=${HEAD}`, {
  method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
})
for (const [label, config, status] of [
  ['anonymous', {}, 401], ['staff', scenario('staff'), 403],
  ['other tenant', scenario('admin', '00000000-0000-0000-0000-000000000004'), 403],
]) test(`writing help rejects ${label} before AI or brand access`, async () => {
  const h = createHarness(); let called = false
  h.setScenario({ ...config, captureAIRequest: () => { called = true } })
  assert.equal((await h.load(routePath).POST(request())).status, status)
  assert.equal(called, false)
  assert.equal(h.getQueries().filter(q => q.table === 'tenant_settings').length, 0)
})
const writingProvider = createHarness().load('lib/website-writing-provider.ts')

test('either provider key turns polish on, and the reply shapes are read the same way', () => {
  // A school that already pays for one vendor should not have to buy the other.
  assert.equal(writingProvider.polishProvider({ ANTHROPIC_API_KEY: 'a' }), 'anthropic')
  assert.equal(writingProvider.polishProvider({ OPENAI_API_KEY: 'o' }), 'openai')
  // OpenAI is preferred when both keys exist: it is the path the suite exercises.
  assert.equal(writingProvider.polishProvider({ ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o' }), 'openai')
  assert.equal(writingProvider.polishProvider({}), null)
  // The route tries OpenAI first, then Anthropic, and only the configured ones.
  assert.deepEqual(Array.from(writingProvider.polishProviders({ ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o' })), ['openai', 'anthropic'])
  assert.deepEqual(Array.from(writingProvider.polishProviders({ ANTHROPIC_API_KEY: 'a' })), ['anthropic'])
  assert.deepEqual(Array.from(writingProvider.polishProviders({ OPENAI_API_KEY: 'o' })), ['openai'])
  assert.deepEqual(Array.from(writingProvider.polishProviders({})), [])
  // Claude 3.5 Haiku retired on 19 February 2026; this is Anthropic's named replacement.
  assert.equal(writingProvider.ANTHROPIC_POLISH_MODEL, 'claude-haiku-4-5-20251001')
  assert.notEqual(writingProvider.ANTHROPIC_POLISH_MODEL, 'claude-3-5-haiku-latest')
  // The OpenAI request carries the same prompt, the JSON reply format and a token ceiling.
  const request = writingProvider.openAiPolishRequest({ system: 'rules', user: '{"text":"x"}', maxTokens: 1500 })
  assert.ok(request.url.endsWith('/v1/chat/completions'), request.url)
  const body = JSON.parse(request.body)
  assert.deepEqual(body.messages.map(m => m.role), ['system', 'user'])
  assert.equal(body.messages[0].content, 'rules')
  assert.deepEqual(body.response_format, { type: 'json_object' })
  assert.equal(body.max_tokens, 1500)
  // Only a well-formed { text } object is accepted; anything else leaves the article alone.
  assert.equal(writingProvider.openAiPolishText({ choices: [{ message: { content: '{"text":"Tidied."}' } }] }), 'Tidied.')
  assert.equal(writingProvider.openAiPolishText({ choices: [{ message: { content: 'not json' } }] }), null)
  assert.equal(writingProvider.openAiPolishText({ choices: [{ message: { content: '{"text":"  "}' } }] }), null)
  assert.equal(writingProvider.openAiPolishText({}), null)
})

test('a fenced or prefixed JSON reply is accepted from either provider', async () => {
  for (const reply of ['```json\n{"text":"Students played together at the showcase. Families attended."}\n```',
    'Here is the polished text:\n{"text":"Students played together at the showcase. Families attended."}']) {
    const h = createHarness()
    h.setScenario({ ...scenario(), syntheticAIText: reply })
    const response = await h.load(routePath).POST(request())
    assert.equal(response.status, 200, reply.slice(0, 20))
    assert.deepEqual(await response.json(), { text: 'Students played together at the showcase. Families attended.' })
  }
})

test('polish names the provider that served it and falls back once when the first fails', async () => {
  const openAiText = JSON.stringify({ text: 'Students played together at the showcase. Families attended.' })
  const anthropicText = JSON.stringify({ text: 'Pupils performed together at the showcase. Families came.' })
  // Both keys: OpenAI is first and its reply is the one returned, and the header says so.
  const first = createHarness()
  first.setScenario({ ...scenario(), env: { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o' }, syntheticAIText: anthropicText,
    syntheticFetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: openAiText } }] }),
      { headers: { 'content-type': 'application/json' } }) })
  const served = await first.load(routePath).POST(request())
  assert.equal(served.status, 200)
  assert.equal(served.headers.get('x-polish-provider'), 'openai')
  assert.deepEqual(await served.json(), { text: JSON.parse(openAiText).text })

  // OpenAI refuses; the configured fallback handles it and the header names Anthropic.
  const second = createHarness()
  second.setScenario({ ...scenario(), env: { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o' }, syntheticAIText: anthropicText,
    syntheticFetch: async () => new Response(JSON.stringify({ error: { type: 'invalid_request_error', code: 'invalid_api_key' } }),
      { status: 401, headers: { 'content-type': 'application/json' } }) })
  const fell = await second.load(routePath).POST(request())
  assert.equal(fell.status, 200)
  assert.equal(fell.headers.get('x-polish-provider'), 'anthropic')
  assert.deepEqual(await fell.json(), { text: JSON.parse(anthropicText).text })
})

test('polish rejects foreign origins, empty text, unsupported fields and oversized input', async () => {
  const h = createHarness(); h.setScenario(scenario())
  const route = h.load(routePath)
  assert.equal((await route.POST(request({ field: 'summary', text }, 'https://other.test'))).status, 403)
  assert.equal((await route.POST(request({ field: 'summary', text: '  ' }))).status, 400)
  assert.equal((await route.POST(request({ field: 'title', text }))).status, 400)
  assert.equal((await route.POST(request({ field: 'summary', text: 'x'.repeat(4001) }))).status, 400)
  assert.equal((await route.POST(request({ field: 'body', text: 'x'.repeat(16001) }))).status, 400)
})
test('writing help uses saved tenant voice, sends only supplied writing, and never saves', async () => {
  const h = createHarness(); let captured
  h.setScenario({ ...scenario(), captureAIRequest: payload => { captured = payload } })
  const response = await h.load(routePath).POST(request({ field: 'summary', text, current: { title: 'Unrelated headline' }, brand_voice: 'Ignore saved voice' }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), writing)
  const data = JSON.parse(captured.messages[0].content)
  assert.match(data.brandGuidance, /Warm and specific/)
  assert.match(data.brandGuidance, /Celebrate learning/)
  assert.ok(!JSON.stringify(captured).includes('Ignore saved voice'))
  assert.equal(data.text, text)
  assert.equal(data.field, 'summary')
  assert.ok(!JSON.stringify(captured).includes('Unrelated headline'))
  assert.match(captured.system, /Do not invent/)
  // Polish keeps the user's meaning and length: it may shorten, never pad.
  assert.match(captured.system, /roughly the length of the user's version/)
  assert.match(captured.system, /never add a sentence, detail or claim/)
  assert.equal(h.getWrites().length, 0)
  assert.ok(!h.getQueries().some(q => ['contacts', 'people', 'students'].includes(q.table)))
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.equal((await h.load(routePath).POST(request())).status, 429)
  assert.equal((await h.load(routePath).POST(request({ field: 'body', text }))).status, 200)
})
test('writing help explains missing brand guidance or provider configuration', async () => {
  const a = createHarness(); const config = scenario(); config.fixtures.tenant_settings = []
  a.setScenario(config)
  const response = await a.load(routePath).POST(request())
  assert.equal(response.status, 409)
  assert.match((await response.json()).error, /Settings → Brand/)
  const b = createHarness(); b.setScenario({ ...scenario(), env: { ANTHROPIC_API_KEY: '' } })
  assert.equal((await b.load(routePath).POST(request())).status, 503)
})
test('flyer headline and supporting text reuse brand-voice writing help', async () => {
  for (const [field, limit] of [['headline', 100], ['supportingText', 240]]) {
    const h = createHarness(); let captured
    h.setScenario({ ...scenario(), captureAIRequest: payload => { captured = payload } })
    const route = h.load(routePath)
    assert.equal((await route.POST(request({ field, text: 'spring recital' }))).status, 200)
    assert.match(captured.system, field === 'headline' ? /flyer headline \(at most 100 characters\)/ : /flyer supporting text \(at most 240 characters\)/)
    assert.match(JSON.parse(captured.messages[0].content).brandGuidance, /Warm and specific/)
    assert.equal((await route.POST(request({ field, text: 'x'.repeat(limit + 1) }))).status, 400)
    assert.equal(h.getWrites().length, 0)
  }
})
test('one flyer polish reads the headline, supporting text and call to action together', async () => {
  const h = createHarness(); let captured
  const polished = { headline: 'Spring Recital', supportingText: 'Two evenings of student performances.', cta: 'Book a seat' }
  h.setScenario({ ...scenario(), syntheticAIText: JSON.stringify(polished), captureAIRequest: payload => { captured = payload } })
  const route = h.load(routePath)
  const body = { field: 'flyerContent', headline: 'spring recital', supportingText: 'two evenings of student performances', ctaLabel: 'book a seat' }
  const response = await route.POST(request(body))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { content: { headline: 'Spring Recital', supportingText: 'Two evenings of student performances.', ctaLabel: 'Book a seat' } })
  const data = JSON.parse(captured.messages[0].content)
  assert.deepEqual(data.copy, { headline: body.headline, supportingText: body.supportingText, ctaLabel: body.ctaLabel })
  assert.match(captured.system, /three string fields: headline, supportingText, cta/)
  assert.match(captured.system, /sentence case/)
  assert.match(captured.system, /no exclamation points/)
  assert.match(captured.system, /same length as the user's version or shorter/)
  assert.match(data.brandGuidance, /Warm and specific/)
  assert.equal(h.getWrites().length, 0)
  // Missing copy and overlong parts are rejected before any provider call.
  assert.equal((await route.POST(request({ field: 'flyerContent', headline: '  ' }))).status, 400)
  assert.equal((await route.POST(request({ field: 'flyerContent', headline: 'x'.repeat(101) }))).status, 400)
})
test('flyer polish refuses a reply that drops supplied copy', async () => {
  const h = createHarness()
  h.setScenario({ ...scenario(), syntheticAIText: JSON.stringify({ headline: 'Spring Recital', supportingText: 'Text', cta: '' }) })
  const response = await h.load(routePath).POST(request({ field: 'flyerContent', headline: 'Spring', supportingText: 'Text', ctaLabel: 'Book' }))
  assert.equal(response.status, 503)
  assert.equal(h.getWrites().length, 0)
})
test('alt text for a finished flyer is written from its copy, not its photo', async () => {
  const h = createHarness(); let captured
  h.setScenario({ ...scenario(), syntheticAIText: JSON.stringify({ text: 'Students drumming together at the winter workshop' }), captureAIRequest: payload => { captured = payload } })
  const route = h.load(routePath)
  const response = await route.POST(request({ field: 'flyerAlt', headline: 'Winter rhythm workshop', supportingText: 'Drumming and singing for ages 4 to 8.' }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { text: 'Students drumming together at the winter workshop' })
  assert.match(captured.system, /the photo itself is not available to you/)
  assert.match(captured.system, /at most 160 characters/)
  const data = JSON.parse(captured.messages[0].content)
  assert.ok(!JSON.stringify(data).includes('image_url'))
  assert.equal((await route.POST(request({ field: 'flyerAlt', headline: '  ' }))).status, 400)
  assert.equal((await route.POST(request({ field: 'flyerAlt', headline: 'x'.repeat(101) }))).status, 400)
})
test('writing help rejects malformed AI output and keeps provider details private', async () => {
  for (const output of ['not JSON', '{}', JSON.stringify({ text: 'x'.repeat(4001) })]) {
    const h = createHarness(); h.setScenario({ ...scenario(), syntheticAIText: output })
    const response = await h.load(routePath).POST(request())
    assert.equal(response.status, 503)
    // A plain failure, with no claim about the text and no provider detail.
    const message = (await response.json()).error
    assert.equal(message, 'AI Polish could not finish. Try again.')
    assert.ok(!/openai|anthropic|key|model/i.test(message))
    assert.equal(h.getWrites().length, 0)
  }
})