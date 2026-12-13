/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic tenant and local image fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const origin = 'http://synthetic.invalid'
const url = `${origin}/api/brand-settings/portal?tenant=${HEAD}`
const referenceId = '00000000-0000-0000-0000-000000000007'
const revision = '00000000-0000-0000-0000-000000000008'

function setup({ role = 'owner', reference = {}, errors = {} } = {}) {
  const harness = createHarness()
  harness.setScenario({
    authUser: { id: 'auth' }, errors,
    fixtures: {
      tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: role, status: 'active' }],
      roles: [{ id: role, tenant_id: HEAD, key: role }],
      tenant_settings: [{ tenant_id: HEAD, brand_voice: 'Warm and direct' }],
      tenant_brand_references: [
        { id: referenceId, tenant_id: HEAD, revision, retired: false, formats: ['flyer'], content_type: 'image/png', image_base64: 'eA==', ...reference },
        { id: referenceId, tenant_id: DEMO, revision, retired: false, formats: ['flyer'], content_type: 'image/png', image_base64: 'eQ==' },
      ],
    },
  })
  return {
    route: harness.load('app/api/brand-settings/portal/route.ts'),
    lib: harness.load('lib/brand-portal.ts'), harness,
  }
}

function designRequest(body, requestOrigin = origin) {
  return new Request(url, { method: 'PUT', headers: { Origin: requestOrigin }, body: JSON.stringify(body) })
}

test('brand guidelines use the existing settings permission and a tenant-scoped revision', async () => {
  const { route, lib, harness } = setup()
  const design = { ...lib.emptyBrandDesign, primaryColor: '#193ba1', headingFont: '  Inter  ' }
  assert.equal((await route.PUT(designRequest({ design, revision: null }, 'https://other.invalid'))).status, 403)
  assert.equal((await route.PUT(designRequest({ design: { ...design, primaryColor: 'invalid' }, revision: null }))).status, 400)
  assert.equal((await route.PUT(designRequest({ design, revision }))).status, 409)
  const update = harness.getWrites().find(write => write.operation === 'update')
  assert.ok(update.filters.some(filter => filter.join(':') === `eq:tenant_id:${HEAD}`))
  assert.ok(update.filters.some(filter => filter.join(':') === `eq:revision:${revision}`))
  const response = await route.PUT(designRequest({ design, revision: null }))
  assert.equal(response.status, 200)
  const saved = await response.json()
  assert.equal(saved.design.primaryColor, '#193BA1')
  assert.equal(saved.design.headingFont, 'Inter')
  assert.equal(harness.getWrites().find(write => write.operation === 'insert').payload.tenant_id, HEAD)
  assert.equal((await setup({ role: 'staff' }).route.PUT(designRequest({ design, revision: null }))).status, 403)
})

test('template authoring uses the school brand, and design options keep spacing without sending the design photo', async () => {
  const harness = createHarness()
  const image = await sharp({ create: { width: 32, height: 40, channels: 3, background: '#faf6f0' } }).png().toBuffer()
  const layout = { name: 'Cream', designId: 'showcase', direction: { composition: 'photo-led', panel: 'light', headline: 'accent-last-line', cta: 'band' },
    imageLayout: 'separate', accent: 'accentColor', typography: { lineSpacing: 89, letterSpacing: -2, textGap: 120 } }
  let calls = 0
  harness.setScenario({
    authUser: { id: 'auth' }, env: { HEADLINER_BRAND_AI_ENABLED: '1', OPENAI_API_KEY: 'synthetic-key' },
    enforceOverlapFilters: true,
    rpcResults: { reserve_brand_analysis: true },
    fixtures: {
      tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
      roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
      tenant_brand_design: [
        { tenant_id: HEAD, design: { primaryColor: '#FAF6F0', headingFont: 'Baloo 2', bodyFont: 'DM Sans', layoutRules: 'Keep one accent color.', voiceExamples: 'Unrelated copy example.' } },
        { tenant_id: DEMO, design: { layoutRules: 'Another school.' } },
      ],
      tenant_brand_references: [
        { id: referenceId, revision, tenant_id: HEAD, image_base64: image.toString('base64'), content_type: 'image/png', retired: false, formats: ['flyer'], notes: 'Use a prominent photo.', observations: 'A footer holds the call to action.' },
        { tenant_id: HEAD, retired: true, formats: ['flyer'], notes: 'Retired reference.' },
        { tenant_id: HEAD, retired: false, formats: ['article-cover'], notes: 'Article-only reference.' },
        { tenant_id: DEMO, retired: false, formats: ['flyer'], notes: 'Another school reference.' },
      ],
    },
    syntheticFetch: async (_url, options) => {
      const payload = JSON.parse(options.body)
      assert.equal(payload.response_format.type, 'json_schema')
      assert.equal(payload.response_format.json_schema.strict, true)
      const schema = payload.response_format.json_schema.schema
      assert.equal(schema.additionalProperties, false)
      const layoutSchema = calls < 3 ? schema.properties.layouts.items : schema.properties.layout
      assert.ok(layoutSchema.properties.designId.enum.includes('showcase'))
      assert.ok(!layoutSchema.properties.designId.enum.includes('workshop'))
      if (calls !== 3) assert.equal(schema.properties.observations.type, 'string')
      const photos = payload.messages[1].content.filter?.(value => value.type === 'image_url') ?? []
      calls++
      const change = { ...layout, accent: 'primaryColor', typography: { lineSpacing: 130, letterSpacing: 10, textGap: 140 } }
      assert.equal(photos.length, calls <= 2 ? 1 : 0)
      if (calls <= 2) {
        const text = payload.messages[1].content.find(value => value.type === 'text').text
        const context = JSON.parse(text.slice(text.indexOf('\n') + 1))
        assert.deepEqual(context, {
          categories: calls === 1 ? [] : ['social'],
          brand: {
            palette: { primaryColor: '#FAF6F0' }, headingFont: 'Baloo 2', bodyFont: 'DM Sans', visualGuidelines: 'Keep one accent color.',
            examples: [{ notes: 'Use a prominent photo.', observations: 'A footer holds the call to action.' }],
          },
        })
      }
      const commentary = { observations: 'Tight headline, separated supporting copy.', prompt: 'Preserve the vertical rhythm.', suggestedUses: 'This template can be used for lesson promotions and recital posters.' }
      const layouts = [layout, change, { ...layout, designId: 'camp' }, { ...layout, designId: 'concert' }]
      if (calls === 5) {
        const context = JSON.parse(payload.messages[1].content)
        assert.equal(context.brand.visualGuidelines, 'Keep one accent color.')
        assert.deepEqual(context.categories, ['social'])
        assert.equal(context.previousSummary.observations, commentary.observations)
        assert.equal(context.previousSummary.guidance, commentary.prompt)
        assert.equal(context.previousSummary.suggestedUses, commentary.suggestedUses)
        assert.equal(context.requestedChange, 'Use the primary brand color for the accent')
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          ...commentary, observations: 'The primary brand color highlights the action.', layout: change,
        }) } }] })
      }
      const output = calls <= 2 ? { ...commentary, layouts: [layout] } : calls === 3 ? { ...commentary, layouts } : { layout: change }
      return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] })
    },
  })
  const route = harness.load('app/api/brand-settings/sources/route.ts')
  const request = fields => {
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) form.set(name, value)
    return new Request(`${origin}/api/brand-settings/sources?tenant=${HEAD}&action=analyze`, { method: 'POST', headers: { Origin: origin }, body: form })
  }
  const source = { kind: 'template-layout', id: referenceId, revision }
  assert.equal((await route.POST(request(source))).status, 400)
  assert.equal(calls, 0)
  const response = await route.POST(request({ ...source, permission: 'true' }))
  assert.equal(response.status, 200)
  const template = await response.json()
  assert.equal(template.layouts.length, 1)
  assert.equal(template.layouts[0].name, layout.name)
  assert.equal(template.suggestedUses, 'This template can be used for lesson promotions and recital posters.')
  assert.equal(calls, 1)
  const upload = await route.POST(request({ kind: 'template-layout', permission: 'true',
    image: new Blob([image], { type: 'image/png' }), categories: '["social"]' }))
  assert.equal(upload.status, 200)
  assert.equal((await upload.json()).layouts[0].name, layout.name)
  const guidance = harness.getQueries().find(query => query.table === 'tenant_brand_references' && query.filters.some(([method]) => method === 'overlaps'))
  assert.ok(guidance.filters.some(([method, field, value]) => method === 'eq' && field === 'tenant_id' && value === HEAD))
  assert.ok(!guidance.filters.find(([method]) => method === 'select')[1].includes('image_base64'))
  const design = await route.POST(request({ kind: 'design-layouts', permission: 'true', brief: 'Little Rockers, Instagram portrait', typography: '{"letterSpacing":-3}' }))
  assert.equal(design.status, 200)
  const review = await design.json()
  assert.equal(review.layouts.length, 4)
  for (const variant of review.layouts) assert.deepEqual(variant.typography, { ...layout.typography, letterSpacing: -3 })
  const refine = await route.POST(request({ kind: 'refine-template-layout', permission: 'true', layout: JSON.stringify(layout), prompt: 'Use the primary brand color for the accent' }))
  assert.equal(refine.status, 200)
  const changed = (await refine.json()).layout
  assert.equal(changed.accent, 'primaryColor')
  assert.deepEqual(changed.typography, layout.typography)
  const regenerated = await route.POST(request({ kind: 'regenerate-template-layout', permission: 'true',
    layout: JSON.stringify(layout), prompt: 'Use the primary brand color for the accent', categories: '["social"]',
    observations: template.observations, previousGuidance: template.prompt, suggestedUses: template.suggestedUses }))
  assert.equal(regenerated.status, 200)
  const revisionResult = await regenerated.json()
  assert.equal(revisionResult.observations, 'The primary brand color highlights the action.')
  assert.equal(revisionResult.suggestedUses, template.suggestedUses)
  assert.deepEqual(revisionResult.layout, changed)
})

test('brand analysis rejects invalid provider layouts, refusals and truncated responses without saving them', async () => {
  const layout = { name: 'Workshop', designId: 'showcase', direction: { composition: 'standard', panel: 'light', headline: 'plain', cta: 'band' },
    imageLayout: 'separate', accent: 'accentColor', typography: { lineSpacing: 100, letterSpacing: 0, textGap: 100 } }
  const result = { observations: 'A clear headline.', prompt: 'Keep the photo prominent.', suggestedUses: 'Workshops', layouts: [layout] }
  for (const choice of [
    { message: { content: JSON.stringify({ ...result, observations: { headline: 'Large' } }) } },
    { message: { content: JSON.stringify({ ...result, layouts: [{ ...layout, designId: 'workshop' }] }) } },
    { message: { content: JSON.stringify(result), refusal: 'Unable to analyze this.' }, finish_reason: 'stop' },
    { message: { content: JSON.stringify(result) }, finish_reason: 'length' },
  ]) {
    const { harness } = setup()
    harness.setScenario({
      authUser: { id: 'auth' },
      fixtures: {
        tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
        roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
      },
      env: { HEADLINER_BRAND_AI_ENABLED: '1', OPENAI_API_KEY: 'synthetic-key' },
      rpcResults: { reserve_brand_analysis: true },
      syntheticFetch: async () => Response.json({ choices: [choice] }),
    })
    const route = harness.load('app/api/brand-settings/sources/route.ts')
    const form = new FormData()
    form.set('kind', 'regenerate-template-layout')
    form.set('permission', 'true')
    form.set('layout', JSON.stringify(layout))
    form.set('prompt', 'Use a light panel')
    // Include a layout in each response so refusal/truncation cannot pass validation by accident.
    if (choice.message.content) {
      const decoded = JSON.parse(choice.message.content)
      decoded.layout = decoded.layouts[0]
      choice.message.content = JSON.stringify(decoded)
    }
    const response = await route.POST(new Request(`${origin}/api/brand-settings/sources?tenant=${HEAD}&action=analyze`, {
      method: 'POST', headers: { Origin: origin }, body: form,
    }))
    assert.equal(response.status, 503)
    assert.ok(!harness.getWrites().some(write => write.operation === 'insert' || write.operation === 'update'))
  }
})

test('composer reads brand guidance with active references restricted by tenant and format', async () => {
  const { route, harness } = setup()
  const response = await route.GET(new Request(`${url}&kind=event`))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).voice, 'Warm and direct')
  const list = harness.getQueries().find(query => query.table === 'tenant_brand_references')
  assert.ok(list.filters.some(([method, key, value]) => method === 'eq' && key === 'tenant_id' && value === HEAD))
  assert.ok(list.filters.some(([method, key, value]) => method === 'eq' && key === 'retired' && value === false))
  assert.equal(JSON.stringify(list.filters.find(filter => filter[0] === 'overlaps')), '["overlaps","formats",["flyer","banner"]]')
  assert.ok(!list.filters.find(([method]) => method === 'select')[1].includes('image_base64'))
  assert.equal((await route.GET(new Request(`${url}&kind=event&id=${referenceId}&tenant=${DEMO}`))).status, 400)
  assert.equal((await setup({ role: 'staff' }).route.GET(new Request(`${url}&kind=event`))).status, 403)

  const retired = setup({ reference: { retired: true } }).route
  const imageUrl = `${url}&id=${referenceId}&revision=${revision}`
  assert.equal((await retired.GET(new Request(`${imageUrl}&kind=event`))).status, 404)
  const privateImage = await retired.GET(new Request(imageUrl))
  assert.equal(privateImage.status, 200)
  assert.equal(privateImage.headers.get('cache-control'), 'private, no-store')
  assert.equal(await privateImage.text(), 'x')
})

test('brand reference uploads validate image bytes and save the image and metadata in one write', async () => {
  const { route, harness } = setup()
  const form = new FormData()
  form.set('title', 'Recital flyer')
  form.set('notes', 'Keep the title large')
  form.append('formats', 'flyer')
  form.set('retired', 'false')
  const request = () => new Request(url, { method: 'POST', headers: { Origin: origin }, body: form })
  form.set('image', new Blob(['invalid'], { type: 'image/png' }), 'fake.png')
  assert.equal((await route.POST(request())).status, 400)
  assert.equal(harness.getWrites().length, 0)

  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#193ba1' } }).png().toBuffer()
  form.set('image', new Blob([image], { type: 'image/png' }), 'flyer.png')
  assert.equal((await route.POST(request())).status, 201)
  const write = harness.getWrites().find(record => record.table === 'tenant_brand_references')
  assert.equal(write.payload.tenant_id, HEAD)
  assert.equal(write.payload.title, 'Recital flyer')
  assert.equal(write.payload.image_base64, image.toString('base64'))
})

test('the brand library stores named colour palettes for programme categories', () => {
  const { lib } = setup()
  const legacy = JSON.parse(JSON.stringify(lib.emptyBrandDesign))
  delete legacy.palettes
  delete legacy.website
  assert.equal(lib.parseBrandDesign(legacy).palettes.length, 0)
  const palette = { name: 'Early Childhood', program: 'Early years', colors: ['#aabbcc', '#bbccdd', '#ccddee'] }
  const saved = lib.parseBrandDesign({ ...legacy, palettes: [palette] })
  assert.deepEqual(JSON.parse(JSON.stringify(saved.palettes)), [{ name: 'Early Childhood', program: 'Early years',
    colors: ['#AABBCC', '#BBCCDD', '#CCDDEE'] }])
  assert.throws(() => lib.parseBrandDesign({ ...legacy, palettes: [{ ...palette, colors: ['#AABBCC', '#BBCCDD'] }] }), /between 3 and 5/)
  assert.throws(() => lib.parseBrandDesign({ ...legacy, palettes: [{ ...palette, colors: ['#AABBCC', '#BBCCDD', 'red'] }] }), /six-digit/)
  assert.throws(() => lib.parseBrandDesign({ ...legacy, palettes: [{ ...palette, name: '' }] }), /name/)
  assert.throws(() => lib.parseBrandDesign({ ...legacy, palettes: Array.from({ length: 13 }, () => palette) }), /up to 12/)
})

test('existing visual identities load and keep every named color the school adds', () => {
  const { lib } = setup()
  const legacy = JSON.parse(JSON.stringify(lib.emptyBrandDesign))
  delete legacy.extraColors
  delete legacy.website
  delete legacy.palettes
  assert.equal(lib.parseBrandDesign(legacy).extraColors.length, 0)
  const palette = Array.from({ length: 5 }, (_, index) => ({ name: `Tone ${index + 1}`, hex: '#abcdef' }))
  const saved = lib.parseBrandDesign({ ...legacy, extraColors: palette, website: 'https://academy.example.com/' })
  assert.equal(saved.extraColors.length, 5)
  assert.equal(saved.extraColors[0].hex, '#ABCDEF')
  const many = Array.from({ length: 12 }, (_, index) => ({ name: `Tone ${index + 1}`, hex: '#abcdef' }))
  assert.equal(lib.parseBrandDesign({ ...legacy, extraColors: many }).extraColors.length, 12)
  assert.throws(() => lib.parseBrandDesign({ ...legacy, extraColors: [{ name: '', hex: 'red' }] }))
  for (const invalid of ['http://studio.com', 'https://127.0.0.1', 'https://[::1]', 'https://test.local', 'https://you:password@studio.com']) {
    assert.equal(lib.brandWebsiteUrl(invalid), null)
  }
})

test('reference analysis is saved beside the approved prompt and image', async () => {
  const { route, harness } = setup()
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#193ba1' } }).png().toBuffer()
  const form = new FormData()
  form.set('title', 'Recital flyer')
  form.set('observations', 'Large title. No visible price.')
  form.set('notes', 'Use a large title.')
  form.append('formats', 'flyer')
  form.set('retired', 'false')
  form.set('image', new Blob([image], { type: 'image/png' }), 'flyer.png')
  assert.equal((await route.POST(new Request(url, { method: 'POST', headers: { Origin: origin }, body: form }))).status, 201)
  const write = harness.getWrites().find(record => record.table === 'tenant_brand_references')
  assert.equal(write.payload.observations, 'Large title. No visible price.')
  assert.equal(write.payload.notes, 'Use a large title.')
})

test('website suggestions combine inline and linked CSS, without taking colors from asset URLs', () => {
  const { harness } = setup()
  const { extractWebsiteIdentity } = harness.load('lib/brand-website-server.ts')
  const identity = extractWebsiteIdentity(
    '<meta content="#123" name="theme-color"><style>h1 { font-family: "Georgia", serif; color: #123 } body { font-family: Arial; }</style>',
    ['.card { background-color: rgb(160, 32, 16); background-image: url("/#AABBCC"); border-color: #FFEEDD; }'],
  )
  assert.deepEqual([...identity.colors], ['#112233', '#A02010', '#FFEEDD'])
  assert.equal(identity.heading, 'Georgia')
  assert.equal(identity.body, 'Arial')
})

test('GitHub imports only browser file links from github.com and requests the exact ref', () => {
  const { harness } = setup()
  const { githubBrandFile } = harness.load('lib/brand-github-server.ts')
  const link = githubBrandFile('https://github.com/academy/branding/blob/review/docs/Voice%20Guide.md#L3')
  assert.equal(link.url.href, 'https://github.com/academy/branding/blob/review/docs/Voice%20Guide.md')
  assert.equal(link.api.href, 'https://api.github.com/repos/academy/branding/contents/docs/Voice%20Guide.md?ref=review')
  assert.throws(() => githubBrandFile('https://github.com.acme.com/academy/branding/blob/main/voice.md'))
  assert.throws(() => githubBrandFile('https://github.com/academy/branding/blob/main/voice.html'))
})
