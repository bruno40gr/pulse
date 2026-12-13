/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic database and image fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const origin = 'https://synthetic.invalid'
const draftId = '00000000-0000-0000-0000-000000000610'
const cropId = '00000000-0000-0000-0000-000000000611'
const photoId = '00000000-0000-0000-0000-000000000612'
const attempt = '00000000-0000-0000-0000-000000000613'
const crop = `/api/website-content/assets?tenant=${HEAD}&crop=${cropId}`
const url = `${origin}/api/website-content/flyer?tenant=${HEAD}`
const edit = { action: 'edit', photo: crop, permission: true, prompt: 'Clear the background. Give the headline more space.', overlay: true }
const makePhoto = () => sharp({ create: { width: 96, height: 70, channels: 3, background: '#375daa' } }).jpeg().toBuffer()

function setup({ image, syntheticFetch, rpcErrors, rpcResults = {}, flags = true } = {}) {
  const harness = createHarness()
  harness.setScenario({
    authUser: { id: 'auth' }, rpcErrors, syntheticFetch,
    env: { HEADLINER_FLYER_AI_ENABLED: flags ? '1' : '', OPENAI_API_KEY: 'synthetic-image-key' },
    rpcResults: { authorize_headliner_ai: { status: 'reserved', attemptId: attempt }, ...rpcResults },
    fixtures: {
      tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
      roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
      headliner_flyer_attempts: [{ tenant_id: HEAD, id: attempt, result: 'pending', dispatched_at: null }],
      tenant_student_photo_crops: [{ tenant_id: HEAD, id: cropId, photo_id: photoId }],
      tenant_student_photos_eligible: image ? [{ tenant_id: HEAD, id: photoId, effective_uses: ['print'], image_base64: image.toString('base64') }] : [],
      tenant_settings: [{ tenant_id: HEAD, brand_voice: 'Warm and direct' }],
      tenant_brand_references: [{ tenant_id: HEAD, title: 'Spring recital', notes: 'A short headline', retired: false }],
    },
  })
  return { harness, route: harness.load('app/api/website-content/flyer/route.ts') }
}

function request(body, source = origin) {
  return new Request(url, { method: 'POST', headers: { Origin: source }, body: JSON.stringify({ ...body, draftId }) })
}

test('composition validates sparse changes and preserves all unrelated draft content', () => {
  const { harness } = setup()
  const { compositionSchema, compositionState, compositionChanges, parseComposition, studioPalettes, photoEditPrompt } = harness.load('lib/studio-composition.ts')
  const { newStudioDraft } = harness.load('lib/content-studio.ts')
  const draft = { ...newStudioDraft('design'), title: 'Music day', image: crop, flyerBackgroundColor: '#123456', flyerPhotoX: 37,
    flyerDirection: { composition: 'photo-led', panel: 'dark', headline: 'plain', cta: 'band' } }
  const unchanged = Object.fromEntries(Object.keys(compositionSchema.schema.properties).map(key => [key, null]))
  assert.doesNotThrow(() => parseComposition(compositionState(draft)))
  const updated = { ...draft, ...compositionChanges({ ...unchanged, textGap: 110 }, draft) }
  for (const key of ['title', 'image', 'flyerBackgroundColor', 'flyerPhotoX', 'flyerDirection', 'flyerOutput', 'id', 'status']) assert.equal(JSON.stringify(updated[key]), JSON.stringify(draft[key]))
  assert.equal(updated.flyerTypography.textGap, 110)
  for (const bad of [{ ...unchanged, image: 'replacement' }, { ...unchanged, flyerPhotoX: 101 },
    { ...unchanged, flyerBackgroundColor: 'red' }, { ...unchanged, composition: 'imaginary' }, {}]) {
    assert.throws(() => parseComposition(bad))
  }
  const palettes = JSON.parse(JSON.stringify(studioPalettes({ design: { primaryColor: '#112233', accentColor: '#FFFFFF', extraColors: [{ name: 'Earth', hex: '#AABBCC' }] } })))
  // The school's own colours come first, then the design-system combinations.
  assert.deepEqual(palettes.slice(0, 2), [
    { name: 'Brand', background: '#112233', accent: '#FFFFFF' }, { name: 'Earth', background: '#AABBCC', accent: '#FFFFFF' },
  ])
  const pairs = new Set(palettes.map(palette => palette.background + ':' + palette.accent))
  assert.equal(pairs.size, palettes.length, 'no duplicated combination')
  for (const name of ['Teal on cream', 'Green on cream', 'Cream on green', 'Espresso on yellow', 'Cream on crimson', 'Cream on espresso', 'Teal on espresso']) {
    assert.ok(palettes.some(palette => palette.name === name), name)
  }
  // Interface and semantic colours never become creative choices.
  const interfaceColors = ['#1D4ED8', '#2563EB', '#1A1A1A', '#6B7280', '#9CA3AF', '#E5E7EB', '#FFFFFF', '#FBFDFC', '#DC2626', '#16A34A']
  const creative = JSON.parse(JSON.stringify(studioPalettes()))
  assert.ok(!creative.some(palette => interfaceColors.includes(palette.background.toUpperCase()) || interfaceColors.includes(palette.accent.toUpperCase())))
  // Without a brand the design-system combinations are still offered.
  assert.ok(studioPalettes().length >= 10)
  assert.match(photoEditPrompt('Replace the faces'), /Explicitly requested face replacement is allowed, including children/)
  assert.match(photoEditPrompt('Clear clutter'), /Never infer face replacement/)
})

test('composition uses budgeted structured output and rejects refusals, truncation and invalid fields', async () => {
  const { harness: helpers } = setup()
  const { compositionSchema, compositionState } = helpers.load('lib/studio-composition.ts')
  const { newStudioDraft } = helpers.load('lib/content-studio.ts')
  const current = compositionState(newStudioDraft('design'))
  const proposal = Object.fromEntries(Object.keys(compositionSchema.schema.properties).map(key => [key, null]))
  const body = { action: 'compose', kind: 'design', title: 'Music day', supportingText: 'Join us', prompt: 'Use this palette', current, hasPhoto: true }
  for (const [choice, expected] of [
    [{ finish_reason: 'stop', message: { content: JSON.stringify(proposal) } }, 200],
    [{ finish_reason: 'length', message: { content: JSON.stringify(proposal) } }, 503],
    [{ finish_reason: 'stop', message: { refusal: 'Refused', content: JSON.stringify(proposal) } }, 503],
    [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...proposal, flyerPhotoX: 999 }) } }, 503],
  ]) {
    let calls = 0
    const { harness, route } = setup({ syntheticFetch: async (target, options) => {
      calls++
      const payload = JSON.parse(options.body)
      assert.deepEqual(payload.response_format.json_schema, JSON.parse(JSON.stringify(compositionSchema)))
      assert.match(payload.messages[0].content, /Preserve all unrequested content and settings/)
      assert.equal(JSON.parse(payload.messages[1].content[0].text).current.flyerPhotoX, null)
      assert.equal(payload.messages[1].content.length, 1)
      return new Response(JSON.stringify({ choices: [choice], usage: { prompt_tokens: 100, completion_tokens: 30 } }), { status: 200 })
    } })
    const response = await route.POST(request(body))
    assert.equal(response.status, expected)
    assert.equal(calls, 1)
    assert.ok(!harness.getWrites().some(write => ['website_content', 'tenant_student_photos'].includes(write.table)))
  }
  assert.equal((await setup().route.POST(request({ ...body, current: { image: 'bad' } }))).status, 400)
  assert.equal((await setup().route.POST(request({ ...body, prompt: 'x'.repeat(1001) }))).status, 400)
  // A photo instruction comes back beside the design changes and is guided by the prompt rules.
  let photoProposal
  const withPhoto = setup({ syntheticFetch: async (target, options) => {
    const payload = JSON.parse(options.body)
    assert.match(payload.messages[0].content, /Set photoChange when the request asks to change what the photo shows/)
    assert.match(payload.messages[0].content, /art style, text spacing or colors in plain language/)
    photoProposal = { ...proposal, photoChange: 'Reduce the confetti around the call to action.' }
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(photoProposal) } }] }), { status: 200 })
  } })
  const photoResponse = await withPhoto.route.POST(request({ ...body, photo: crop, prompt: 'Less confetti behind the button' }))
  assert.equal(photoResponse.status, 200)
  assert.equal((await photoResponse.json()).composition.photoChange, 'Reduce the confetti around the call to action.')
})

test('a flyer photo leaves the school only with explicit permission and an eligible source', async () => {
  const image = await makePhoto()
  let providerRequests = 0
  const { route, harness } = setup({ image, syntheticFetch: async (target, options) => {
    providerRequests++
    assert.equal(target, 'https://api.openai.com/v1/images/edits')
    assert.equal(options.body.get('model'), 'gpt-image-2.6-sunburst')
    assert.equal(options.body.has('input_fidelity'), false)
    assert.equal(options.body.get('size'), '1024x1536')
    assert.match(options.body.get('prompt'), /Preserve the same people, faces/)
    assert.ok(options.body.get('image').size > 0)
    return Response.json({ data: [{ b64_json: image.toString('base64') }], usage: { total_tokens: 750 } })
  } })
  assert.equal((await route.POST(request(edit, 'https://elsewhere.invalid'))).status, 403)
  assert.equal((await route.POST(request({ ...edit, permission: false }))).status, 400)
  assert.equal((await route.POST(request({ ...edit, photo: crop.replace(HEAD, DEMO) }))).status, 400)
  assert.equal(providerRequests, 0)
  assert.equal((await setup({ flags: false }).route.POST(request(edit))).status, 503)
  assert.equal((await setup({ image, rpcResults: { authorize_headliner_ai: { status: 'source_unavailable' } } }).route.POST(request(edit))).status, 409)
  assert.equal((await setup({ image, rpcResults: { authorize_headliner_ai: { status: 'school_daily' } } }).route.POST(request(edit))).status, 429)
  const response = await route.POST(request(edit))
  assert.equal(response.status, 200)
  const preview = await response.json()
  assert.equal(preview.attempt, attempt)
  assert.match(preview.image, /^data:image\/jpeg;base64,/)
  assert.deepEqual(preview.allowedUses, ['print'])
  assert.equal(providerRequests, 1)
  assert.ok(!harness.getWrites().some(write => write.table === 'tenant_student_photos'))
  const record = harness.getWrites().find(write => write.table === 'headliner_flyer_attempts' && write.payload.settled_at)
  assert.equal(record.payload.usage.total_tokens, 750)
})

test('copy suggestions use text references and saving a separate version explicitly passes approval choices', async () => {
  const { route, harness } = setup({ syntheticFetch: async (target, options) => {
    assert.equal(target, 'https://api.openai.com/v1/chat/completions')
    const payload = JSON.parse(options.body)
    assert.match(payload.messages[1].content, /A short headline/)
    assert.ok(!JSON.stringify(payload).includes('image_base64'))
    return Response.json({ choices: [{ message: { content: JSON.stringify({ headline: 'Spring showcase', supportingText: 'An afternoon of music', designId: 'showcase' }) } }] })
  }, rpcResults: { save_headliner_photo_edit: { photoId, cropId: null, title: 'Separate version' } } })
  const suggestion = await route.POST(request({ action: 'suggest', title: 'Recital', supportingText: '', location: 'Hall', date: '2027-01-01', time: '15:00' }))
  assert.equal(suggestion.status, 200)
  assert.equal((await suggestion.json()).suggestion.headline, 'Spring showcase')

  const action = { action: 'save-photo', attempt, title: 'Separate version', uses: [], note: '' }
  const saved = await route.POST(request(action))
  assert.equal(saved.status, 200)
  assert.equal((await saved.json()).url, null)
  const write = harness.getWrites().find(query => query.table === 'save_headliner_photo_edit')
  assert.equal(write.payload.p_actor, 'mine')
  assert.equal(write.payload.p_tenant, HEAD)
  assert.equal(write.payload.p_draft, draftId)
  assert.equal(write.payload.p_uses.length, 0)
  const checked = setup({ rpcErrors: { save_headliner_photo_edit: { code: 'P0787' } } }).route
  assert.equal((await checked.POST(request({ ...action, uses: ['website'] }))).status, 409)
})

test('saved manual flyer settings round-trip independently from published event facts', () => {
  const { harness } = setup()
  const studio = harness.load('lib/website-content.ts')
  const item = {
    id: draftId, kind: 'event', title: 'Official event name', summary: 'Official event details',
    date: '2027-01-24', time: '15:00', location: 'Room 1', artwork: 'template', image: crop, imageAlt: 'Photo',
    flyerHeadline: 'Your recital', flyerSupportingText: 'Come hear the students', flyerPhotoX: 20,
    flyerPhotoY: 70, designId: 'concert', imageLayout: 'overlay', includeLogo: false,
  }
  const saved = studio.contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  for (const key of ['title', 'summary', 'date', 'time', 'location', 'flyerHeadline', 'flyerSupportingText', 'flyerPhotoX',
    'flyerPhotoY', 'designId', 'imageLayout', 'includeLogo']) assert.equal(saved[key], item[key])
  assert.throws(() => studio.contentCommand({ action: 'publish', revision: 0, item }, HEAD), /preview-only/)
})

test('flyer platform presets use distinct approvals and validated output dimensions survive draft saves', () => {
  const { harness } = setup()
  const forms = harness.load('lib/flyer-formats.ts')
  const expected = [
    [{ platform: 'website', size: 'feed' }, { width: 1080, height: 1350, use: 'website', label: 'Portrait artwork' }],
    [{ platform: 'instagram', size: 'feed' }, { width: 1080, height: 1350, use: 'social', label: 'Portrait feed' }],
    [{ platform: 'instagram-ad', size: 'vertical' }, { width: 1080, height: 1920, use: 'advertising', label: 'Stories / Reels placement' }],
    [{ platform: 'facebook-ad', size: 'landscape' }, { width: 1200, height: 628, use: 'advertising', label: 'Landscape feed' }],
    [{ platform: 'tiktok', size: 'vertical' }, { width: 1080, height: 1920, use: 'social', label: 'Full-screen vertical' }],
    [{ platform: 'custom', width: 850, height: 1170, use: 'print' }, { width: 850, height: 1170, use: 'print', label: 'Custom' }],
  ]
  const studio = harness.load('lib/website-content.ts')
  for (const [output, dimensions] of expected) {
    const saved = studio.contentCommand({ action: 'save', revision: 0, item: { id: draftId, kind: 'event', flyerOutput: output } }, HEAD).item
    assert.equal(JSON.stringify(forms.flyerFormat(saved.flyerOutput)), JSON.stringify(dimensions))
  }
  assert.throws(() => forms.parseFlyerOutput({ platform: 'custom', width: 4096, height: 4096, use: 'print' }), /16 million/)
  assert.throws(() => forms.parseFlyerOutput({ platform: 'instagram', size: 'landscape' }), /available placement/)
})

test('social and paid ad exports check their own approval', async () => {
  const { harness } = setup({ rpcResults: { read_student_photo_crop: 'eA==' } })
  const route = harness.load('app/api/website-content/assets/route.ts')
  for (const use of ['social', 'advertising']) {
    const response = await route.HEAD(new Request(`${origin}${crop}&use=${use}`, { method: 'HEAD' }))
    assert.equal(response.status, 204)
  }
  assert.deepEqual(harness.getQueries().filter(query => query.table === 'read_student_photo_crop').map(query => query.payload.p_use), ['social', 'advertising'])
})

test('announcements can save an Instagram flyer with no event schedule', () => {
  const { harness } = setup()
  const studio = harness.load('lib/website-content.ts')
  const { flyerFormat } = harness.load('lib/flyer-formats.ts')
  const save = item => studio.contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  const item = { id: draftId, kind: 'announcement', title: 'Little Rockers', summary: 'Group music for ages 3–5' }
  assert.equal(save(item).flyerOutput, undefined)
  const flyer = save({ ...item, flyerOutput: { platform: 'instagram', size: 'feed' }, flyerHeadline: 'LITTLE ROCKERS', imageLayout: 'separate', flyerTemplate: attempt })
  assert.equal(flyer.flyerHeadline, 'LITTLE ROCKERS')
  assert.equal(flyer.date, '')
  assert.equal(flyer.flyerTemplate, attempt)
  assert.deepEqual({ ...flyerFormat(flyer.flyerOutput) }, { width: 1080, height: 1350, use: 'social', label: 'Portrait feed' })
  assert.throws(() => studio.contentCommand({ action: 'publish', revision: 0, item: flyer }, HEAD), /preview-only/)
})

test('promotion copy uses flyer references without inventing a time or requiring event details', async () => {
  let called = 0
  const { route, harness } = setup({ syntheticFetch: async (_target, options) => {
    called++
    const payload = JSON.parse(options.body)
    assert.match(payload.messages[0].content, /Keep it evergreen/)
    assert.deepEqual(JSON.parse(payload.messages[1].content).content, { title: 'Little Rockers', supportingText: 'Group music for ages 3–5' })
    return Response.json({ choices: [{ message: { content: '{"headline":"Little Rockers","supportingText":"Play together","designId":"concert"}' } }] })
  } })
  const input = { action: 'suggest', kind: 'announcement', title: 'Little Rockers', supportingText: 'Group music for ages 3–5' }
  assert.equal((await route.POST(request({ ...input, kind: 'social' }))).status, 400)
  assert.equal(called, 0)
  assert.equal((await route.POST(request(input))).status, 200)
  assert.equal(called, 1)
  const references = harness.getQueries().find(query => query.table === 'tenant_brand_references')
  assert.equal(JSON.stringify(references.filters.find(([method]) => method === 'overlaps')), '["overlaps","formats",["flyer","banner"]]')
})

test('approved visual guidance flows from reference notes into editable and persistable flyer direction', async () => {
  const direction = { composition: 'photo-led', panel: 'light', headline: 'accent-last-line', cta: 'band' }
  const { route, harness } = setup({ syntheticFetch: async (_target, options) => {
    const payload = JSON.parse(options.body)
    const source = JSON.parse(payload.messages[1].content)
    assert.match(payload.messages[0].content, /photo-led/)
    assert.match(payload.messages[1].content, /A short headline/)
    assert.ok(source.directionOptions.headline.includes('accent-last-line'))
    assert.ok(!JSON.stringify(source).includes('image_base64'))
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      headline: 'Little\nRockers', supportingText: 'Classes for ages 3–5', designId: 'showcase', direction,
    }) } }] })
  } })
  const response = await route.POST(request({ action: 'suggest', kind: 'announcement', title: 'Little Rockers', supportingText: 'Group music classes' }))
  assert.equal(response.status, 200)
  const result = (await response.json()).suggestion
  assert.equal(result.headline, 'Little\nRockers')
  assert.deepEqual(result.direction, direction)

  const { contentCommand } = harness.load('lib/website-content.ts')
  const item = { id: draftId, kind: 'announcement', title: 'Little Rockers', flyerDirection: direction }
  const saved = contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  assert.deepEqual({ ...saved.flyerDirection }, direction)
  assert.throws(() => contentCommand({ action: 'save', revision: 0, item: {
    ...item, flyerDirection: { ...direction, headline: 'unsupported' },
  } }, HEAD), /valid flyer styling/)
})

test('flyer templates apply distinct styling without replacing content, photo, or output size', () => {
  const { harness } = setup()
  const { flyerTemplateIds, flyerTemplateSettings } = harness.load('lib/flyer-templates.ts')
  const { contentCommand } = harness.load('lib/website-content.ts')
  const base = {
    id: draftId, kind: 'announcement', title: 'Little Rockers', flyerHeadline: 'Little Rockers',
    summary: 'Group music classes for ages 3–5', ctaLabel: 'Explore Little Rockers',
    image: crop, imageAlt: 'Preschool group in a class', flyerPhotoX: 20,
    flyerOutput: { platform: 'instagram', size: 'square' },
  }
  assert.equal(JSON.stringify(flyerTemplateIds), '["early-childhood","events","performances","teacher-spotlight"]')
  assert.equal(new Set(flyerTemplateIds.map(id => JSON.stringify(flyerTemplateSettings(id).flyerDirection))).size, 4)
  for (const id of flyerTemplateIds) {
    const draft = contentCommand({ action: 'save', revision: 0, item: { ...base, ...flyerTemplateSettings(id) } }, HEAD).item
    assert.equal(draft.flyerTemplate, id)
    for (const key of ['title', 'flyerHeadline', 'summary', 'ctaLabel', 'image', 'imageAlt', 'flyerPhotoX']) {
      assert.equal(draft[key], base[key])
    }
    assert.deepEqual({ ...draft.flyerOutput }, base.flyerOutput)
  }
  assert.throws(() => contentCommand({ action: 'save', revision: 0, item: { ...base, flyerTemplate: 'other' } }, HEAD), /available flyer template/)
})

test('Studio can save a private design with an approved photo, size, and template without creating website content', () => {
  const { harness } = setup()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const { flyerTemplateSettings } = harness.load('lib/flyer-templates.ts')
  const { brandFormatsForContent } = harness.load('lib/brand-portal.ts')
  const item = {
    id: draftId, kind: 'design', title: 'Little Rockers', flyerHeadline: 'Little Rockers',
    flyerSupportingText: 'Group classes for ages 3–5', ctaLabel: 'Learn more', image: crop, imageAlt: 'Music class',
    flyerOutput: { platform: 'instagram', size: 'feed' }, ...flyerTemplateSettings('early-childhood'),
  }
  const saved = contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  assert.equal(saved.kind, 'design')
  assert.equal(saved.date, '')
  assert.equal(saved.flyerTemplate, item.flyerTemplate)
  assert.equal(saved.flyerSupportingText, item.flyerSupportingText)
  assert.equal(saved.ctaLabel, item.ctaLabel)
  assert.equal(saved.image, item.image)
  assert.equal(JSON.stringify(brandFormatsForContent('design')), '["flyer","banner"]')
  assert.throws(() => contentCommand({ action: 'publish', revision: 0, item: { ...item, artwork: 'upload' } }, HEAD), /Download your design/)
})

test('Studio designs and their assets stay out of the public reader even if a legacy row has a published snapshot', async () => {
  const harness = createHarness()
  harness.setScenario({
    fixtures: { website_content: [
      { tenant_id: HEAD, id: draftId, published: { kind: 'design', title: 'Private design' } },
      { tenant_id: HEAD, id: cropId, published: { kind: 'announcement', title: 'Public announcement' } },
    ] },
  })
  const { publishedContent } = harness.load('lib/website-content-public.ts')
  const visible = await publishedContent(HEAD)
  assert.deepEqual(Array.from(visible, row => row.id), [cropId])
})

test('Studio saves editable design versions under separate IDs without changing the original', () => {
  const { harness } = setup()
  const { nextDesignVersion } = harness.load('lib/content-studio.ts')
  const { contentCommand } = harness.load('lib/website-content.ts')
  const save = item => contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  const original = save({ id: draftId, kind: 'design', title: 'Little Rockers', image: crop,
    flyerPhotoX: 30, flyerOutput: { platform: 'instagram', size: 'feed' }, flyerTemplate: 'early-childhood' })
  const second = save(nextDesignVersion({ ...original, flyerTemplate: 'events' }, [original]))
  const third = save(nextDesignVersion(original, [original, second]))
  const fourth = save(nextDesignVersion(second, [original, second, third]))

  assert.equal(new Set([original.id, second.id, third.id, fourth.id]).size, 4)
  assert.equal(new Set([original.slug, second.slug, third.slug, fourth.slug]).size, 4)
  assert.equal(original.flyerTemplate, 'early-childhood')
  assert.equal(original.designVersion, undefined)
  assert.equal(second.flyerTemplate, 'events')
  assert.equal(second.title, original.title)
  assert.equal(second.image, crop)
  assert.equal(second.flyerPhotoX, 30)
  assert.deepEqual({ ...second.flyerOutput }, { platform: 'instagram', size: 'feed' })
  for (const [index, version] of [second, third, fourth].entries()) {
    assert.deepEqual({ ...version.designVersion }, { originalId: original.id, number: index + 2 })
  }
  assert.throws(() => save({ ...second, designVersion: { originalId: second.id, number: 2 } }), /Invalid design version/)
  assert.equal(save({ ...second, kind: 'announcement' }).designVersion, undefined)
})

test('Studio templates store reusable styling while preserving each flyer’s content and output when applied', () => {
  const { harness } = setup()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const { designTemplateSettings, flyerTemplateSettings, newDesignTemplate } = harness.load('lib/flyer-templates.ts')
  const save = item => contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  const flyer = save({ id: draftId, kind: 'design', title: 'Little Rockers', flyerHeadline: 'Join the class',
    image: crop, flyerPhotoX: 30, flyerOutput: { platform: 'instagram', size: 'feed' },
    ...flyerTemplateSettings('early-childhood'), includeLogo: false })
  const template = newDesignTemplate(flyer, '  Early Childhood Portrait  ')
  assert.notEqual(template.id, flyer.id)
  assert.equal(template.image, '')
  const saved = save({ ...flyer, ...template, image: crop, flyerHeadline: 'Private headline', flyerOutput: flyer.flyerOutput })
  assert.equal(saved.title, 'Early Childhood Portrait')
  assert.equal(saved.isDesignTemplate, true)
  assert.equal(saved.image, '')
  assert.equal(saved.flyerHeadline, undefined)
  assert.equal(saved.flyerOutput, undefined)
  assert.equal(saved.slug, `template-${template.id}`)
  const restyled = save({ ...flyer, ...designTemplateSettings(saved), flyerTemplate: saved.id })
  assert.equal(restyled.flyerTemplate, saved.id)
  assert.equal(restyled.includeLogo, false)
  assert.equal(restyled.image, flyer.image)
  assert.equal(restyled.flyerHeadline, flyer.flyerHeadline)
  assert.equal(restyled.flyerPhotoX, flyer.flyerPhotoX)
  assert.deepEqual({ ...restyled.flyerOutput }, { ...flyer.flyerOutput })
  assert.throws(() => save({ ...template, title: ' ' }), /Enter a template name/)
  assert.throws(() => contentCommand({ action: 'publish', revision: 0, item: template }, HEAD), /Download your design/)
})

test('compose looks at the attached school photo to choose framing', async () => {
  const image = await makePhoto()
  const { harness } = setup({ image })
  const { compositionSchema, compositionState } = harness.load('lib/studio-composition.ts')
  const { newStudioDraft } = harness.load('lib/content-studio.ts')
  const proposal = Object.fromEntries(Object.keys(compositionSchema.schema.properties).map(key => [key, null]))
  let seen
  const { route: visionRoute } = setup({ image, syntheticFetch: async (target, options) => {
    seen = JSON.parse(options.body)
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...proposal, flyerPhotoX: 42, flyerPhotoY: 28, composition: 'photo-led' }) } }] }), { status: 200 })
  } })
  const body = { action: 'compose', kind: 'design', title: 'Music day', supportingText: 'Join us', prompt: '', photo: crop,
    current: compositionState(newStudioDraft('design')), hasPhoto: true }
  const response = await visionRoute.POST(request(body))
  const { composition } = await response.json()
  assert.equal(composition.flyerPhotoX, 42)
  assert.equal(composition.composition, 'photo-led')
  assert.match(seen.messages[0].content, /keep heads, faces and instruments whole/)
  assert.equal(seen.messages[1].content.length, 2)
  assert.equal(seen.messages[1].content[1].type, 'image_url')
  assert.match(seen.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/)
  assert.equal(JSON.parse(seen.messages[1].content[0].text).photoAttached, true)
  // A crop from another school never attaches a picture.
  let unscoped
  const { route: foreignRoute } = setup({ image, syntheticFetch: async (target, options) => {
    unscoped = JSON.parse(options.body)
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(proposal) } }] }), { status: 200 })
  } })
  assert.equal((await foreignRoute.POST(request({ ...body, photo: crop.replace(HEAD, DEMO) }))).status, 200)
  assert.equal(unscoped.messages[1].content.length, 1)
  assert.equal(JSON.parse(unscoped.messages[1].content[0].text).photoAttached, false)
})

test('a photo instruction stays out of the saved design', () => {
  const { harness } = setup()
  const { compositionChanges, compositionSchema } = harness.load('lib/studio-composition.ts')
  const { newStudioDraft } = harness.load('lib/content-studio.ts')
  const draft = { ...newStudioDraft('design'), flyerStyle: 20 }
  const unchanged = Object.fromEntries(Object.keys(compositionSchema.schema.properties).map(key => [key, null]))
  const changes = compositionChanges({ ...unchanged, photoChange: 'Reduce the confetti behind the call to action.', flyerStyle: 80 }, draft)
  assert.equal('photoChange' in changes, false)
  assert.equal(changes.flyerStyle, 80)
  assert.deepEqual(Object.keys(changes).filter(key => key !== 'flyerDirection' && key !== 'flyerTypography'), ['flyerStyle'])
})

test('a design stays in setup until Generate records a generated design', () => {
  const { harness } = setup()
  const { hasGeneratedDesign } = harness.load('lib/studio-composition.ts')
  const { newStudioDraft } = harness.load('lib/content-studio.ts')
  const { contentCommand } = harness.load('lib/website-content.ts')
  const { instagramFeedFlyerOutput } = harness.load('lib/flyer-formats.ts')
  const setupDraft = { ...newStudioDraft('design'), flyerTemplate: 'events', image: crop, flyerHeadline: 'Music day',
    flyerOutput: instagramFeedFlyerOutput }
  const save = item => contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  // A new design has no artwork until Generate succeeds, even once template, photo and copy exist.
  assert.equal(hasGeneratedDesign({ ...setupDraft, flyerGenerated: false }), false)
  assert.equal(hasGeneratedDesign({ ...setupDraft, flyerGenerated: true }), true)
  // Designs saved before this flag existed keep their editor rather than returning to setup.
  assert.equal(hasGeneratedDesign(setupDraft), true)
  assert.equal(hasGeneratedDesign({ ...setupDraft, image: '' }), false)
  assert.equal(save({ ...setupDraft, flyerGenerated: false }).flyerGenerated, false)
  assert.equal(save({ ...setupDraft, flyerGenerated: true }).flyerGenerated, true)
  assert.throws(() => save({ ...setupDraft, flyerGenerated: 'yes' }), /Invalid design generation state/)
  assert.throws(() => save({ ...setupDraft, kind: 'announcement', flyerGenerated: true }), /Invalid design generation state/)
})

test('art-style and spacing presets stay inside the saved ranges', () => {
  const { flyerSpacingPresets, flyerStylePresets, parseFlyerTypography, parseFlyerStyle } = createHarness().load('lib/flyer-direction.ts')
  for (const preset of flyerSpacingPresets) {
    assert.doesNotThrow(() => parseFlyerTypography({ ...preset.typography }), preset.id)
  }
  for (const preset of flyerStylePresets) assert.doesNotThrow(() => parseFlyerStyle(preset.value), preset.id)
  // Regenerating from presets alone still sends a complete, valid composition.
  const { compositionState } = createHarness().load('lib/studio-composition.ts')
  const { newStudioDraft } = createHarness().load('lib/content-studio.ts')
  const tight = flyerSpacingPresets[0]
  const state = compositionState({ ...newStudioDraft('design'), flyerTypography: { ...tight.typography }, flyerStyle: flyerStylePresets[2].value })
  for (const [key, value] of Object.entries(tight.typography)) assert.equal(state[key], value)
  assert.equal(state.flyerStyle, 100)
})

test('Studio saves text spacing and independent brand colors with a design and its template', () => {
  const { harness } = setup()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const { designTemplateSettings, flyerTemplateSettings, newDesignTemplate } = harness.load('lib/flyer-templates.ts')
  const save = item => contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  const item = { id: draftId, kind: 'design', title: 'Little Rockers', flyerBackgroundColor: '#faef16',
    flyerAccentColor: '#123456', flyerTypography: { lineSpacing: 90, letterSpacing: -3, textGap: 130 } }
  const saved = save(item)
  assert.equal(saved.flyerBackgroundColor, '#FAEF16')
  const style = designTemplateSettings(save(newDesignTemplate(saved, 'Music poster')))
  assert.deepEqual({ ...style.flyerTypography }, item.flyerTypography)
  assert.equal(style.flyerBackgroundColor, '#FAEF16')
  assert.equal(style.flyerAccentColor, '#123456')
  assert.equal(save({ ...saved, ...flyerTemplateSettings('events') }).flyerTypography, undefined)
  assert.throws(() => save({ ...item, flyerBackgroundColor: 'white' }), /six-digit hex color/)
  assert.throws(() => save({ ...item, flyerTypography: { letterSpacing: 999 } }), /valid text spacing/)
})

test('art style survives saving designs and reusable templates, with an optional legacy default', () => {
  const { harness } = setup()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const { designTemplateSettings, flyerTemplateSettings } = harness.load('lib/flyer-templates.ts')
  const base = { id: draftId, kind: 'design', title: 'Recital poster' }
  const save = item => contentCommand({ action: 'save', revision: 0, item }, HEAD).item
  assert.equal(save(base).flyerStyle, undefined)
  assert.equal(save({ ...base, flyerStyle: 0 }).flyerStyle, 0)
  assert.equal(designTemplateSettings(save({ ...base, flyerStyle: 100, isDesignTemplate: true })).flyerStyle, 100)
  assert.equal(flyerTemplateSettings('events').flyerStyle, undefined)
  for (const invalid of [-1, 101, 1.5, '50']) {
    assert.throws(() => save({ ...base, flyerStyle: invalid }), /valid art style|art style between/)
  }
})

test('template approval and categories round-trip independently of source artwork and flyer publication', () => {
  const { harness } = setup()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const reference = { id: photoId, revision: attempt, title: 'Source poster', observations: 'Tight headline', prompt: 'Use the spaced footer',
    suggestedUses: 'This template can be used for lesson promotions and recital posters.' }
  const item = { id: draftId, kind: 'design', isDesignTemplate: true, title: 'Photo-led lessons', image: crop,
    templateApproval: 'draft', templateCategories: ['social', 'banners', 'social'], templateReference: reference }
  const save = value => contentCommand({ action: 'save', revision: 0, item: value }, HEAD).item
  const draft = save(item)
  assert.equal(draft.templateApproval, 'draft')
  assert.deepEqual(Array.from(draft.templateCategories), ['social', 'banners'])
  assert.deepEqual({ ...draft.templateReference }, reference)
  assert.equal(draft.image, '')
  const approved = save({ ...draft, templateApproval: undefined })
  assert.equal(approved.id, draft.id)
  assert.equal(approved.templateApproval, undefined)
  assert.equal(approved.templateReference.suggestedUses, reference.suggestedUses)
  assert.equal(save({ ...item, templateReference: { ...reference, suggestedUses: undefined } }).templateReference.suggestedUses, undefined)
  assert.throws(() => save({ ...item, templateReference: { ...reference, suggestedUses: 'x'.repeat(301) } }), /Choose a valid template reference/)
  assert.throws(() => save({ ...item, templateCategories: ['unknown'] }), /Choose one or more template categories/)
  assert.throws(() => save({ ...item, templateReference: { ...reference, id: 'https://example.com/' } }), /Choose a valid template reference/)
  assert.throws(() => contentCommand({ action: 'publish', revision: 0, item: approved }, HEAD), /Download your design/)
})
