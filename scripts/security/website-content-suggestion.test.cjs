/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic route checks; no provider calls. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const root = path.resolve(__dirname, '../..')
const harness = createHarness()
const suggestion = harness.load('lib/website-content-suggestion.ts')
const provider = harness.load('lib/website-writing-provider.ts')
const clipboard = harness.load('lib/clipboard-image.ts')
const content = harness.load('lib/website-content.ts')
const vision = harness.load('lib/vision-image.ts')
const routePath = 'app/api/website-content/suggest/route.ts'

function scenario(extra = {}) {
  return {
    authUser: { id: 'auth' }, env: { ANTHROPIC_API_KEY: 'synthetic-only' },
    allowSyntheticAI: true, syntheticAIText: JSON.stringify({ text: 'Students played together at the showcase.' }),
    fixtures: {
      tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'person', auth_user_id: 'auth', role_id: 'role', status: 'active' }],
      roles: [{ id: 'role', tenant_id: HEAD, key: 'admin' }],
      tenant_settings: [{ tenant_id: HEAD, brand_voice: 'Warm and specific.', brand_markdown: 'Celebrate learning.' }],
      website_content_assets: [{ id: '11111111-1111-1111-1111-111111111111', tenant_id: HEAD, cloudinary_asset_id: 'asset-1', content_type: 'image/png' }],
    },
    ...extra,
  }
}

const request = (body) => new Request(`http://synthetic.invalid/api/website-content/suggest?tenant=${HEAD}`, {
  method: 'POST', headers: { origin: 'http://synthetic.invalid', 'content-type': 'application/json' }, body: JSON.stringify(body),
})

test('the house rules travel with every suggestion prompt', () => {
  const prompt = suggestion.suggestionSystemPrompt('title', 'Humble, family centred, at the student\'s pace.')
  assert.match(prompt, /no em dashes/i)
  assert.match(prompt, /contrast framing/i)
  assert.match(prompt, /payoff headlines/i)
  assert.match(prompt, /Never invent people/i)
  // The school's own guidance is carried as style guidance only.
  assert.match(prompt, /family centred/)
  assert.match(prompt, /tone and vocabulary only/)
  // Each field asks for its own job.
  assert.match(suggestion.suggestionSystemPrompt('imageAlt', ''), /screen reader/i)
  assert.match(suggestion.suggestionSystemPrompt('summary', ''), /homepage card/i)
  assert.equal(suggestion.suggestionSystemPrompt('imageAlt', '').includes('family centred'), false)
})

test('a suggestion is rejected when empty or over its field limit', () => {
  assert.equal(suggestion.suggestionText('  ', 'title'), null)
  assert.equal(suggestion.suggestionText('x'.repeat(suggestion.suggestionLimits.title.characters + 1), 'title'), null)
  assert.equal(suggestion.suggestionText('  Autumn showcase at the academy  ', 'title'), 'Autumn showcase at the academy')
  assert.equal(suggestion.suggestionText(null, 'summary'), null)
  assert.equal(suggestion.isSuggestionField('body'), false)
  assert.equal(suggestion.isSuggestionField('imageAlt'), true)
})

test('the model is told whether a photo is attached and sees only supplied writing', () => {
  const withPhoto = JSON.parse(suggestion.suggestionUserText({ field: 'title', title: 'Draft', photo: true }))
  assert.equal(withPhoto.photoAttached, true)
  assert.equal(withPhoto.existingTitle, 'Draft')
  assert.equal(JSON.parse(suggestion.suggestionUserText({ field: 'title', photo: false })).photoAttached, false)
})

test('a photo reaches the model inline, never by making a private asset public', () => {
  const image = { mime: 'image/png', base64: 'AAAA' }
  const openai = JSON.parse(provider.openAiSuggestionRequest({ system: 's', user: 'u', image, maxTokens: 200 }).body)
  assert.equal(openai.messages[1].content[1].image_url.url, 'data:image/png;base64,AAAA')
  const anthropic = provider.anthropicSuggestionContent({ user: 'u', image })
  assert.equal(anthropic[0].type, 'image')
  assert.equal(anthropic[0].source.type, 'base64')
  assert.equal(anthropic[1].type, 'text')
  // Without a photo both providers get plain text and no image block.
  assert.equal(typeof JSON.parse(provider.openAiSuggestionRequest({ system: 's', user: 'u', image: null, maxTokens: 200 }).body).messages[1].content, 'string')
  assert.equal(provider.anthropicSuggestionContent({ user: 'u', image: null }).length, 1)
})

test('a pasted image is used, pasted text and links are not', () => {
  const file = { size: 10, type: 'image/png' }
  assert.deepEqual(clipboard.pastedImage({ items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }, { kind: 'file', type: 'image/png', getAsFile: () => file }] }), file)
  assert.equal(clipboard.pastedImage({ items: [{ kind: 'file', type: 'application/pdf', getAsFile: () => ({ size: 1, type: 'application/pdf' }) }] }), null)
  assert.equal(clipboard.pastedImage({ items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }] }), null)
  assert.equal(clipboard.pastedImage(null), null)
})

test('suggestions need an authorised writer and a real field', async () => {
  const anon = createHarness(); let called = false
  anon.setScenario({ captureAIRequest: () => { called = true } })
  assert.equal((await anon.load(routePath).POST(request({ field: 'title', title: 'Draft' }))).status, 401)
  assert.equal(called, false)
  const staff = createHarness()
  staff.setScenario(scenario({ fixtures: { ...scenario().fixtures, roles: [{ id: 'role', tenant_id: HEAD, key: 'staff' }] } }))
  assert.equal((await staff.load(routePath).POST(request({ field: 'title' }))).status, 403)
  const invalid = createHarness(); invalid.setScenario(scenario())
  assert.equal((await invalid.load(routePath).POST(request({ field: 'body' }))).status, 400)
})

test('a description needs our own uploaded photo, not any URL', async () => {
  const h = createHarness(); let called = false
  h.setScenario({ ...scenario(), captureAIRequest: () => { called = true } })
  const route = h.load(routePath)
  const missing = await route.POST(request({ field: 'imageAlt' }))
  assert.equal(missing.status, 400)
  assert.match((await missing.json()).error, /Upload a photo/i)
  const foreign = await route.POST(request({ field: 'imageAlt', asset: 'https://res.cloudinary.com/diy08lj9x/image/upload/x.png' }))
  assert.equal(foreign.status, 400)
  assert.match((await foreign.json()).error, /uploaded here/i)
  assert.equal(called, false, 'no AI call for an unvetted photo')
})

test('an unreadable photo stops before the model and says nothing private', async () => {
  const h = createHarness(); let called = false
  h.setScenario({ ...scenario(), captureAIRequest: () => { called = true } })
  const asset = content.assetPath(HEAD, '11111111-1111-1111-1111-111111111111')
  const response = await h.load(routePath).POST(request({ field: 'imageAlt', asset }))
  assert.equal(response.status, 503)
  const body = (await response.json()).error
  assert.match(body, /photo could not be read/i)
  assert.doesNotMatch(body, /cloudinary|cloud name|api key|secret/i)
  assert.equal(called, false, 'the model is never called without a photo to read')
})

test('a suggestion fills one field, uses saved voice and saves nothing', async () => {
  const h = createHarness(); let captured = null
  h.setScenario({ ...scenario(), captureAIRequest: payload => { captured = payload } })
  const response = await h.load(routePath).POST(request({ field: 'title', title: 'Draft', body: 'We played at the showcase.' }))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).text, 'Students played together at the showcase.')
  assert.ok(captured, 'the provider was asked once')
  assert.match(JSON.stringify(captured), /Warm and specific|Celebrate learning|no em dashes/i)
  // Reading settings and nothing else: no content row is written.
  assert.equal(h.getQueries().filter(query => query.operation === 'insert' || query.operation === 'update' || query.operation === 'upsert').length, 0)
})

test('a description is a short phrase, capped at 50 characters', () => {
  assert.equal(suggestion.suggestionLimits.imageAlt.characters, 50)
  assert.match(suggestion.suggestionSystemPrompt('imageAlt', ''), /at most 50 characters/)
  assert.equal(suggestion.suggestionText('x'.repeat(51), 'imageAlt'), null)
  assert.equal(suggestion.suggestionText('Students playing on stage at night', 'imageAlt'), 'Students playing on stage at night')
})

test('a photo is shrunk before it is sent to the model', async () => {
  const sharp = require('sharp')
  // A deliberately uncompressed frame stands in for a phone photo.
  const big = await sharp({ create: { width: 2000, height: 1600, channels: 3, background: '#3355aa' } }).png({ compressionLevel: 0 }).toBuffer()
  const prepared = await vision.prepareVisionImage(new Uint8Array(big), 'image/png')
  assert.ok(prepared.bytes.byteLength < big.byteLength / 4, `expected a much smaller frame, got ${prepared.bytes.byteLength} from ${big.byteLength}`)
  const meta = await sharp(prepared.bytes).metadata()
  assert.ok(meta.width <= vision.VISION_MAX_EDGE && meta.height <= vision.VISION_MAX_EDGE, `${meta.width}x${meta.height}`)
  assert.equal(prepared.mime, 'image/jpeg')
  // An image already smaller than the limit is never enlarged or re-encoded.
  const small = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#ffffff' } }).png().toBuffer()
  const kept = await vision.prepareVisionImage(new Uint8Array(small), 'image/png')
  assert.equal(kept.mime, 'image/png')
  assert.equal(kept.bytes.byteLength, small.byteLength)
})

test('the browser offers paste on the photo field and AI for all three fields', () => {
  const source = fs.readFileSync(path.join(root, 'components/content-studio/ContentStudio.tsx'), 'utf8')
  assert.match(source, /onPaste=\{event => pastePhoto\(event, artwork\)\}/)
  assert.match(source, /pastedImage\(event\.clipboardData\)/)
  assert.match(source, /Or paste a photo from your clipboard/)
  for (const field of ['imageAlt', 'title', 'summary']) assert.match(source, new RegExp(`field="${field}"`), field)
  // One upload path for a chosen file and a pasted file, so limits and errors cannot drift.
  assert.equal((source.match(/uploadFile\(file, artwork\)/g) || []).length, 2)
  assert.equal((source.match(/fetch\(`\/api\/website-content\/assets/g) || []).length, 1)
})
