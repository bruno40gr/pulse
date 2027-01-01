/* eslint-disable @typescript-eslint/no-require-imports -- Isolated route fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const ids = { draft: '10000000-0000-0000-0000-000000000001', photo: '10000000-0000-0000-0000-000000000002',
  crop: '10000000-0000-0000-0000-000000000003', template: '10000000-0000-0000-0000-000000000004',
  reference: '10000000-0000-0000-0000-000000000005', revision: '10000000-0000-0000-0000-000000000006', attempt: '10000000-0000-0000-0000-000000000007' }
async function setup(overrides = {}) {
  const image = await sharp({ create: { width: 120, height: 150, channels: 3, background: '#FF2244' } }).jpeg().toBuffer()
  const harness = createHarness()
  const fixtures = {
    tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: 'owner', status: 'active' }],
    roles: [{ id: 'owner', tenant_id: HEAD, key: 'owner' }],
    headliner_flyer_attempts: [{ tenant_id: HEAD, id: ids.attempt, result: 'pending', dispatched_at: null }],
    tenant_student_photo_crops: [{ tenant_id: HEAD, id: ids.crop, photo_id: ids.photo }],
    tenant_student_photos_eligible: [{ tenant_id: HEAD, id: ids.photo, image_base64: image.toString('base64'), effective_uses: ['social'] }],
    website_content: [{ tenant_id: HEAD, id: ids.template, draft: { isDesignTemplate: true, title: 'Little Rockers', templateReference: { id: ids.reference, revision: ids.revision, prompt: 'Tightly set bold type. Clear cream copy area.' } } }],
    // A reference private to a template is retired from the generic brand feed.
    tenant_brand_references: [{ tenant_id: HEAD, id: ids.reference, revision: ids.revision, title: 'Little Rockers source', retired: true, image_base64: image.toString('base64') }],
  }
  harness.setScenario({ authUser: { id: 'auth' }, fixtures: { ...fixtures, ...overrides.fixtures },
    env: { HEADLINER_FLYER_AI_ENABLED: '1', OPENAI_API_KEY: 'synthetic', HEADLINER_BRAND_AI_ENABLED: '1', CLOUDINARY_CLOUD_NAME: 'synthetic', CLOUDINARY_API_KEY: 'synthetic', CLOUDINARY_API_SECRET: 'synthetic' },
    rpcResult: overrides.rpcResult,
    rpcResults: { reserve_brand_analysis: true, authorize_headliner_ai: { status: 'reserved', attemptId: ids.attempt }, ...overrides.rpcResults },
    syntheticFetch: overrides.fetch ?? (async () => new Response(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))),
  })
  const draft = { ...harness.load('lib/content-studio.ts').newStudioDraft('design'), id: ids.draft,
    title: 'Little Rockers', flyerTemplate: ids.template, image: `/api/website-content/assets?tenant=${HEAD}&crop=${ids.crop}`,
    flyerOutput: { platform: 'instagram', size: 'feed' } }
  const body = { action: 'artwork', draftId: ids.draft, kind: 'design', current: harness.load('lib/studio-composition.ts').compositionState(draft),
    templateId: ids.template, photo: draft.image, output: draft.flyerOutput, permission: true, prompt: '', title: draft.title, supportingText: 'Make music together', cta: 'Join us', location: 'Rocklin' }
  const post = changes => harness.load('app/api/website-content/flyer/route.ts').POST(new Request(`https://school.invalid/api/website-content/flyer?tenant=${HEAD}`, {
    method: 'POST', headers: { Origin: 'https://school.invalid' }, body: JSON.stringify({ ...body, ...changes }),
  }))
  return { post, harness, image, draft }
}

test('composition sends the full source and selected actual reference to image generation, preserving exact output dimensions', async () => {
  let calls = 0
  let stored = 0
  const fixture = await setup({ fetch: async (url, options) => {
    if (url.includes('image/upload')) {
      stored++
      return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: `stored-${stored}`, format: 'jpg', resource_type: 'image', type: 'authenticated' }))
    }
    calls++
    assert.equal(url, 'https://api.openai.com/v1/images/edits')
    const images = options.body.getAll('image[]')
    assert.deepEqual(images.map(image => image.name), ['source-photo-1.jpg', 'selected-template.jpg'])
    assert.match(options.body.get('prompt'), /Tightly set bold type/)
    assert.match(options.body.get('prompt'), /Little Rockers/)
    assert.match(options.body.get('prompt'), /never rigid photo slots/)
    return new Response(JSON.stringify({ data: [{ b64_json: fixture.image.toString('base64') }] }))
  } })
  const response = await fixture.post()
  assert.equal(response.status, 200)
  const result = await response.json()
  const metadata = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).metadata()
  assert.equal(result.reviewTopEdge, undefined)
  assert.equal(metadata.width, 1080)
  assert.equal(metadata.height, 1350)
  assert.equal(calls, 1)
  // The master and the raw provider output are stored privately for the same attempt.
  assert.equal(stored, 2)
  const writes = fixture.harness.getWrites()
  assert.ok(!writes.some(write => ['tenant_student_photos', 'website_content'].includes(write.table)))
  assert.ok(!writes.some(write => write.payload?.photo_preview))
})


test('composition refuses unauthorized photos, references, templates and previous artwork before image dispatch', async () => {
  for (const [overrides, input, status] of [
    [{}, { permission: false }, 400],
    [{}, { templateId: 'not-a-template' }, 400],
    [{}, { photo: `/api/website-content/assets?tenant=${DEMO}&crop=${ids.crop}` }, 400],
    [{ fixtures: { website_content: [] } }, {}, 409],
    [{ fixtures: { tenant_brand_references: [] } }, {}, 409],
    [{ fixtures: { tenant_student_photos_eligible: [] } }, {}, 409],
    [{}, { previous: 'https://untrusted.invalid/image.jpg' }, 400],
    [{}, { output: { platform: 'instagram-ad', size: 'feed' } }, 409],
  ]) {
    let calls = 0
    const fixture = await setup({ ...overrides, fetch: async () => { calls++; throw Error('must not dispatch') } })
    assert.equal((await fixture.post(input)).status, status)
    assert.equal(calls, 0)
  }
})

test('provider failure leaves saved designs and source photos untouched', async () => {
  const fixture = await setup({ fetch: async () => new Response('{}', { status: 503 }) })
  assert.equal((await fixture.post()).status, 503)
  assert.ok(!fixture.harness.getWrites().some(write => ['website_content', 'tenant_student_photos'].includes(write.table)))
})

test('an artwork brief survives saving and reopening, and changed copy requires regeneration', async () => {
  const { draft, harness } = await setup()
  const { studioArtworkBrief, studioArtworkNeedsRegeneration } = harness.load('lib/studio-composition.ts')
  const complete = { ...draft, title: ' Little Rockers ', flyerHeadline: ' Little Rockers ', flyerBackgroundColor: '#aabbcc', artworkImage: `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`, flyerGenerated: true }
  complete.artworkBrief = studioArtworkBrief(complete)
  assert.equal(studioArtworkNeedsRegeneration(complete), false)
  const saved = harness.load('lib/website-content.ts').contentCommand({ item: complete, action: 'save', revision: 0 }, HEAD).item
  assert.equal(saved.artworkBrief, complete.artworkBrief)
  assert.equal(studioArtworkNeedsRegeneration(saved), false)
  assert.equal(studioArtworkNeedsRegeneration({ ...saved, flyerHeadline: 'New headline' }), true)
  assert.equal(studioArtworkNeedsRegeneration({ ...saved, location: 'New venue' }), true)
  assert.equal(studioArtworkNeedsRegeneration({ ...saved, includeLogo: false }), false)
})


test('revisions include the previous artwork, while replacing the photo starts fresh', async () => {
  for (const samePhoto of [true, false]) {
    let downloaded = 0
    let imageCalls = 0
    const fixture = await setup({
      fixtures: { website_content_assets: [{ tenant_id: HEAD, id: ids.attempt, cloudinary_asset_id: 'private-artwork', source_photo_crop_id: samePhoto ? ids.crop : ids.reference }] },
      fetch: async (url, options) => {
        if (url.includes('asset/download')) { downloaded++; return new Response(fixture.image, { headers: { 'content-type': 'image/jpeg' } }) }
        if (url.includes('image/upload')) {
          return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: `stored-${Math.random()}`, format: 'jpg', resource_type: 'image', type: 'authenticated' }))
        }
        imageCalls++
        assert.deepEqual(options.body.getAll('image[]').map(image => image.name), samePhoto
          ? ['source-photo-1.jpg', 'previous-artwork.jpg', 'selected-template.jpg'] : ['source-photo-1.jpg', 'selected-template.jpg'])
        return new Response(JSON.stringify({ data: [{ b64_json: fixture.image.toString('base64') }] }))
      },
    })
    assert.equal((await fixture.post({ previous: `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`, prompt: 'Make the red element straighter' })).status, 200)
    assert.equal(downloaded, samePhoto ? 1 : 0)
    assert.equal(imageCalls, 1)
  }
})

test('an uploaded reference produces descriptive metadata without a fixed-layout schema', async () => {
  const fixture = await setup({ fetch: async (url, options) => {
    const payload = JSON.parse(options.body)
    const properties = payload.response_format.json_schema.schema.properties
    assert.ok(properties.name)
    assert.ok(properties.prompt)
    assert.equal(properties.layouts, undefined)
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ name: 'Little Rockers', prompt: 'Cream panels and tightly spaced headlines', observations: 'Strong type and real classroom photos', suggestedUses: 'Early childhood music classes' }) } }] }))
  } })
  const body = new FormData()
  body.set('kind', 'template-reference')
  body.set('permission', 'true')
  body.set('image', new Blob([fixture.image], { type: 'image/jpeg' }), 'reference.jpg')
  const result = await fixture.harness.load('app/api/brand-settings/sources/route.ts').POST(new Request(`https://school.invalid/api/brand-settings/sources?tenant=${HEAD}&action=analyze`, { method: 'POST', headers: { Origin: 'https://school.invalid' }, body }))
  assert.equal(result.status, 200)
  assert.equal((await result.json()).name, 'Little Rockers')
})

test('artwork storage honors the selected placement while default website checks stay intact', async () => {
  for (const [use, status] of [['social', 201], ['website', 409], ['invalid', 400]]) {
    const fixture = await setup({ rpcResult: ({ name, payload }) => name === 'read_student_photo_crop' ? { data: payload.p_use === 'social' ? Buffer.from([255,216,255]).toString('base64') : null, error: null } : undefined, fetch: async (url, options) => {
      assert.ok(url.includes('cloudinary'))
      return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: 'stored', format: 'jpg', resource_type: 'image', type: 'authenticated' }))
    } })
    const result = await fixture.harness.load('app/api/website-content/assets/route.ts').POST(new Request(`https://school.invalid/api/website-content/assets?tenant=${HEAD}`, { method: 'POST',
      headers: { Origin: 'https://school.invalid', 'Content-Type': 'image/jpeg', 'x-studio-photo-crop': ids.crop, 'x-studio-photo-use': use }, body: fixture.image }))
    assert.equal(result.status, status)
  }
})


test('references and previous artwork lose their embedded logo before generation', async () => {
  const sharp = require('sharp')
  const { withoutLogoPatch } = createHarness().load('lib/studio-artwork-server.ts')
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#FBF4EB"/><rect x="20" y="20" width="160" height="60" fill="#E20234"/><rect x="0" y="480" width="400" height="120" fill="#20304a"/></svg>')
  const image = await sharp(svg).png().toBuffer()
  const cleaned = await withoutLogoPatch(image)
  const { data } = await sharp(cleaned).raw().toBuffer({ resolveWithObject: true })
  const px = (x, y) => { const i = (y * 400 + x) * 3; return [data[i], data[i + 1], data[i + 2]] }
  const red = px(60, 40)
  assert.ok(!(red[0] > 150 && red[1] < 80), 'the embedded logo patch is gone')
  assert.ok(px(200, 40)[0] > 200, 'the surrounding field is untouched')
  assert.ok(px(200, 540)[2] > 40, 'the rest of the image is preserved')
})


test('references and previous artwork lose their embedded logo before generation', async () => {
  const sharp = require('sharp')
  const { withoutLogoPatch } = createHarness().load('lib/studio-artwork-server.ts')
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#FBF4EB"/><rect x="20" y="20" width="160" height="60" fill="#E20234"/><rect x="0" y="480" width="400" height="120" fill="#20304a"/></svg>')
  const image = await sharp(svg).png().toBuffer()
  const cleaned = await withoutLogoPatch(image)
  const { data } = await sharp(cleaned).raw().toBuffer({ resolveWithObject: true })
  const px = (x, y) => { const i = (y * 400 + x) * 3; return [data[i], data[i + 1], data[i + 2]] }
  const red = px(60, 40)
  assert.ok(!(red[0] > 150 && red[1] < 80), 'the embedded logo patch is gone')
  assert.ok(px(200, 40)[0] > 200, 'the surrounding field is untouched')
  assert.ok(px(200, 540)[2] > 40, 'the rest of the image is preserved')
})

test('studio artwork records and the files they carry', async () => {
test('generation stores a private logo-free master and the raw provider output beside the branded artwork', async () => {
  const sharp = require('sharp')
  // The provider composes the 4:5 canvas it is asked for; a solid logo shows where it lands.
  const artwork = await sharp({ create: { width: 1088, height: 1360, channels: 3, background: '#20304A' } }).jpeg().toBuffer()
  const logo = await sharp({ create: { width: 200, height: 80, channels: 4, background: '#FF0000' } }).png().toBuffer()
  const uploads = []
  const fixture = await setup({
    fixtures: { tenant_settings: [{ tenant_id: HEAD, logo_on_white_url: 'https://logo.invalid/red.png', logo_on_dark_url: null }] },
    fetch: async (url, options) => {
      if (url === 'https://logo.invalid/red.png') return new Response(logo, { headers: { 'content-type': 'image/png' } })
      if (url.includes('image/upload')) {
        const file = options.body.get('file')
        uploads.push(Buffer.from(await file.arrayBuffer()))
        return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: `stored-${uploads.length}`, format: 'jpg', resource_type: 'image', type: 'authenticated' }))
      }
      return new Response(JSON.stringify({ data: [{ b64_json: artwork.toString('base64') }] }))
    },
  })
  const response = await fixture.post()
  assert.equal(response.status, 200)
  const result = await response.json()
  const privatePath = new RegExp(`^/api/website-content/assets\\?tenant=${HEAD}&id=[0-9a-f-]{36}$`)
  assert.match(result.master, privatePath)
  assert.match(result.raw, privatePath)
  assert.notEqual(result.master, result.raw)
  assert.equal(uploads.length, 2)
  const sizes = await Promise.all(uploads.map(upload => sharp(upload).metadata()))
  // The raw output keeps the composed canvas; the master matches the output size.
  const raw = uploads[sizes.findIndex(meta => meta.width === 1088 && meta.height === 1360)]
  const master = uploads[sizes.findIndex(meta => meta.width === 1080 && meta.height === 1350)]
  assert.ok(raw.equals(artwork), 'the raw output is the provider bytes, untouched')
  assert.ok(master, 'a framed master exists at the output size')
  const at = async (buffer, x, y) => {
    const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
    const index = (y * info.width + x) * info.channels
    return [data[index], data[index + 1], data[index + 2]]
  }
  const probe = fixture.harness.load('lib/logo-area.ts').logoArea({ width: 1080, height: 1350 })
  const cx = probe.x + Math.round(probe.width / 2)
  const cy = probe.y + Math.round(probe.height / 2)
  assert.equal(result.logoReserve, 22, 'standard is the default and reserves 22%')
  const [mr, mg, mb] = await at(master, cx, cy)
  assert.ok(!(mr > 150 && mg < 90 && mb < 90), 'the master carries no composited logo')
  // The delivered artwork does carry it, so the two files really are different.
  const branded = Buffer.from(result.image.split(',')[1], 'base64')
  const [br, bg, bb] = await at(branded, cx, cy)
  assert.ok(br > 150 && bg < 90 && bb < 90, 'the branded artwork carries the logo')
  const writes = fixture.harness.getWrites().filter(write => write.table === 'website_content_assets' && write.operation === 'insert')
  assert.equal(writes.length, 2)
  // Both private records are bound to the approved source crop of the same request.
  assert.ok(writes.every(write => write.payload.tenant_id === HEAD && write.payload.source_photo_crop_id === ids.crop))
})

})

test('a reordered snapshot does not ask for a regeneration, but a real change does', async () => {
  const { draft, harness } = await setup()
  const { studioArtworkBrief, studioArtworkNeedsRegeneration } = harness.load('lib/studio-composition.ts')
  const complete = { ...draft, flyerGenerated: true, artworkImage: `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`,
    flyerOutput: { platform: 'instagram', size: 'vertical' } }
  complete.artworkBrief = studioArtworkBrief(complete)
  assert.equal(studioArtworkNeedsRegeneration(complete), false)
  // Storage returns jsonb with its own key order; that is not a change the owner made.
  const reordered = JSON.parse(complete.artworkBrief)
  const shuffled = JSON.stringify({ ...reordered, output: { size: reordered.output.size, platform: reordered.output.platform },
    styling: Object.fromEntries(Object.entries(reordered.styling).reverse()) })
  assert.notEqual(shuffled, complete.artworkBrief)
  assert.equal(studioArtworkNeedsRegeneration({ ...complete, artworkBrief: shuffled }), false)
  // Choosing a different shape is a change.
  assert.equal(studioArtworkNeedsRegeneration({ ...complete, flyerOutput: { platform: 'instagram', size: 'feed' } }), true)
  // A snapshot that cannot be read is treated as stale rather than trusted.
  assert.equal(studioArtworkNeedsRegeneration({ ...complete, artworkBrief: 'not json' }), true)
})

test('a revision starts from the logo-free master, and a new template starts a fresh composition', async () => {
  const { draft, harness } = await setup()
  const { artworkRevision, studioArtworkBrief } = harness.load('lib/studio-composition.ts')
  const master = `/api/website-content/assets?tenant=${HEAD}&id=${ids.reference}`
  const branded = `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`
  const generated = { ...draft, artworkImage: branded, artworkMaster: master, flyerHeadline: 'Little Rockers' }
  generated.artworkBrief = studioArtworkBrief(generated)
  assert.equal(artworkRevision(generated), master)
  // Choosing a different template replaces the layout instead of revising the old one.
  assert.equal(artworkRevision({ ...generated, flyerTemplate: 'events' }), undefined)
  // Legacy branded artwork must never be used as a logo-free reference.
  assert.equal(artworkRevision({ ...generated, artworkMaster: undefined }), undefined)
  assert.equal(artworkRevision({ ...generated, artworkImage: '' }), undefined)
})

test('the master, raw output and attempt survive save and reopen, and only stored assets are accepted', async () => {
  const { draft, harness } = await setup()
  const { studioArtworkBrief } = harness.load('lib/studio-composition.ts')
  const { contentCommand } = harness.load('lib/website-content.ts')
  const master = `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`
  const raw = `/api/website-content/assets?tenant=${HEAD}&id=${ids.reference}`
  const branded = `/api/website-content/assets?tenant=${HEAD}&id=${ids.draft}`
  const complete = { ...draft, artworkImage: branded, artworkMaster: master, artworkRaw: raw, artworkAttempt: ids.attempt, flyerGenerated: true }
  complete.artworkBrief = studioArtworkBrief(complete)
  const saved = contentCommand({ item: complete, action: 'save', revision: 0 }, HEAD).item
  assert.equal(saved.artworkMaster, master)
  assert.equal(saved.artworkRaw, raw)
  assert.equal(saved.artworkAttempt, ids.attempt)
  assert.equal(saved.artworkImage, branded)
  // A reopened design keeps the same three linked records.
  const reopened = contentCommand({ item: saved, action: 'save', revision: 1 }, HEAD).item
  assert.equal(reopened.artworkMaster, master)
  assert.equal(reopened.artworkRaw, raw)
  assert.equal(reopened.artworkAttempt, ids.attempt)
  assert.throws(() => contentCommand({ item: { ...complete, artworkMaster: 'https://elsewhere.invalid/master.jpg' }, action: 'save', revision: 0 }, HEAD), /stored Studio artwork/)
  assert.throws(() => contentCommand({ item: { ...complete, artworkRaw: `/api/website-content/assets?tenant=${DEMO}&id=${ids.attempt}` }, action: 'save', revision: 0 }, HEAD), /stored Studio artwork/)
  assert.throws(() => contentCommand({ item: { ...complete, artworkAttempt: 'not-an-attempt' }, action: 'save', revision: 0 }, HEAD), /generation reference/)
})

test('another size starts a separate version that keeps the inputs and carries no artwork', async () => {
  const { draft, harness } = await setup()
  const { anotherSizeDraft } = harness.load('lib/content-studio.ts')
  const path = id => `/api/website-content/assets?tenant=${HEAD}&id=${id}`
  const original = { ...draft, flyerGenerated: true, flyerOutput: { platform: 'instagram', size: 'vertical' },
    artworkImage: path(ids.draft), artworkMaster: path(ids.attempt), artworkRaw: path(ids.reference),
    artworkAttempt: ids.attempt, artworkBrief: '{\"version\":1}', flyerHeadline: 'Little Rockers',
    flyerSupportingText: 'Join us for a morning of drumming.', ctaLabel: 'Reserve a place', location: 'Rocklin', includeLogo: false }
  const next = anotherSizeDraft(original, [original])
  assert.notEqual(next.id, original.id)
  assert.equal(JSON.stringify(next.designVersion), JSON.stringify({ originalId: original.id, number: 2 }))
  // No artwork travels with the new version, so nothing is shown as its output yet.
  for (const key of ['artworkImage', 'artworkMaster', 'artworkRaw', 'artworkAttempt', 'artworkBrief']) {
    assert.equal(next[key], undefined, key + ' is cleared')
  }
  assert.equal(next.flyerGenerated, false)
  // The photo, copy, template, logo choice and design direction are kept.
  for (const key of ['image', 'imageAlt', 'flyerTemplate', 'title', 'flyerHeadline', 'flyerSupportingText', 'ctaLabel', 'location', 'includeLogo', 'flyerDirection', 'flyerOutput']) {
    assert.equal(JSON.stringify(next[key]), JSON.stringify(original[key]), key + ' is kept')
  }
  // The original keeps its own artwork and dimensions.
  assert.equal(original.artworkImage, path(ids.draft))
  assert.equal(JSON.stringify(original.flyerOutput), JSON.stringify({ platform: 'instagram', size: 'vertical' }))
})

test('a Studio upload is approved for every use a Studio placement can produce', () => {
  const harness = createHarness()
  const { flyerPlatforms, studioPhotoUses } = harness.load('lib/flyer-formats.ts')
  const { photoUses } = harness.load('lib/student-photos.ts')
  const placements = [...new Set(flyerPlatforms.map(platform => platform.use))]
  assert.deepEqual([...studioPhotoUses].sort(), [...placements].sort())
  assert.deepEqual([...studioPhotoUses].sort(), ['advertising', 'print', 'social', 'website'])
  // A new placement use cannot appear without the upload approving it too.
  assert.deepEqual([...studioPhotoUses].sort(), [...new Set(photoUses.map(use => use.value))].sort())
})

test('a Story/Reel request is composed and delivered at Story/Reel pixels', async () => {
  const sharp = require('sharp')
  const uploads = []
  const storyRender = await sharp({ create: { width: 864, height: 1536, channels: 3, background: '#20304A' } }).jpeg().toBuffer()
  const fixture = await setup({
    fetch: async (url, options) => {
      if (url.includes('image/upload')) {
        const file = options.body.get('file')
        uploads.push(Buffer.from(await file.arrayBuffer()))
        return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: `stored-${uploads.length}`, format: 'jpg', resource_type: 'image', type: 'authenticated' }))
      }
      // The provider is asked for a 9:16 canvas and composes the whole frame.
      assert.equal(options.body.get('size'), '864x1536')
      return new Response(JSON.stringify({ data: [{ b64_json: storyRender.toString('base64') }] }))
    },
  })
  // Story/Reel on Instagram: the placement offers 9:16, and the provider composes 9:16.
  const output = { platform: 'instagram', size: 'vertical' }
  const response = await fixture.post({ output })
  assert.equal(response.status, 200)
  const result = await response.json()
  const delivered = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).metadata()
  assert.deepEqual([delivered.width, delivered.height], [1080, 1920], 'the delivered artwork matches the selected dimensions')
  const sizes = await Promise.all(uploads.map(upload => sharp(upload).metadata()))
  // Master and branded artwork are 9:16; only the raw provider file keeps the fixture's size.
  const story = sizes.filter(size => size.width === 1080 && size.height === 1920)
  assert.equal(story.length, 1, 'the master is the selected size')
  assert.equal(sizes.length, 2)
})

test('the master and raw output are never published and never publicly delivered', async () => {
  const { draft, harness } = await setup()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const { photoPaths, visiblePhotoPaths } = harness.load('lib/student-photos.ts')
  const master = `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`
  const raw = `/api/website-content/assets?tenant=${HEAD}&id=${ids.reference}`
  const branded = `/api/website-content/assets?tenant=${HEAD}&id=${ids.draft}`
  const publishable = { ...draft, kind: 'announcement', artwork: 'upload', title: 'Open house', image: branded,
    artworkImage: branded, artworkAlt: 'Students playing drums', imageAlt: 'Students playing drums',
    artworkMaster: master, artworkRaw: raw, artworkAttempt: ids.attempt }
  const published = contentCommand({ item: publishable, action: 'publish', revision: 0 }, HEAD).item
  // Nothing private travels into the published snapshot.
  assert.equal(published.artworkMaster, undefined)
  assert.equal(published.artworkRaw, undefined)
  assert.equal(published.artworkAttempt, undefined)
  assert.equal(published.artworkImage, branded)
  // And no public reader can name them, because they are not pictures the item shows.
  for (const path of [master, raw]) assert.ok(!visiblePhotoPaths(published).includes(path))
  assert.ok(!photoPaths(published).includes(master))
  assert.ok(!photoPaths(published).includes(raw))
  // A working record may not be stored as the delivered picture either.
  assert.throws(() => contentCommand({ item: { ...publishable, artworkImage: master }, action: 'save', revision: 0 }, HEAD),
    /not a Studio working file/)
})

test('a public asset request cannot deliver a master or raw file', async () => {
  const image = await require('sharp')({ create: { width: 40, height: 50, channels: 3, background: '#20304A' } }).jpeg().toBuffer()
  const harness = createHarness()
  const scenario = (assetId, publicId) => ({
    fixtures: {
      website_content: [{ tenant_id: HEAD, id: ids.draft, slug: 'open-house', published_at: new Date().toISOString(),
        published: { kind: 'announcement', title: 'Open house', artworkImage: `/api/website-content/assets?tenant=${HEAD}&id=${assetId}`, image: '', bodyImages: [] } }],
      website_content_assets: [{ tenant_id: HEAD, id: assetId, cloudinary_asset_id: 'stored', cloudinary_public_id: publicId }],
    },
    env: { WEBSITE_CONTENT_READ_TOKEN: 'x'.repeat(40), WEBSITE_CONTENT_TENANT_ID: HEAD,
      CLOUDINARY_CLOUD_NAME: 'synthetic', CLOUDINARY_API_KEY: 'synthetic', CLOUDINARY_API_SECRET: 'synthetic' },
    syntheticFetch: async () => new Response(image, { headers: { 'content-type': 'image/jpeg' } }),
  })
  // The environment is read when a module loads, so set it before loading the route.
  harness.setScenario(scenario(ids.attempt, `odeon/studio/${HEAD}/${ids.attempt}`))
  const route = harness.load('app/api/website-content/public/assets/route.ts')
  // A file in the private folder is refused even when a published record points at it.
  assert.equal((await route.GET(new Request(`https://school.invalid/api/website-content/public/assets?id=${ids.attempt}`))).status, 404)
  // The delivered artwork of the same item is still served, so the refusal is specific.
  harness.setScenario(scenario(ids.reference, `odeon/website/${HEAD}/${ids.reference}`))

  const allowed = await route.GET(new Request(`https://school.invalid/api/website-content/public/assets?id=${ids.reference}`))
  assert.equal(allowed.status, 200, await allowed.clone().text())
})

test('a Studio upload answers to Studio access, not Brand Settings, and only adds photos', async () => {
  const sharp = require('sharp')
  const image = await sharp({ create: { width: 60, height: 80, channels: 3, background: '#20304A' } }).jpeg().toBuffer()
  const upload = (harness, extra = []) => {
    const form = new FormData()
    form.set('image', new Blob([image], { type: 'image/jpeg' }), 'studio.jpg')
    form.set('title', 'Studio upload')
    for (const [key, value] of extra) form.set(key, value)
    return harness.load('app/api/student-photos/route.ts').POST(new Request(
      `https://school.invalid/api/student-photos?tenant=${HEAD}&action=studio`,
      { method: 'POST', headers: { Origin: 'https://school.invalid' }, body: form }))
  }
  const harnessWithRole = roleKey => {
    const harness = createHarness()
    harness.setScenario({
      authUser: { id: 'auth' },
      fixtures: {
        tenant_memberships: [{ id: 'mine', tenant_id: HEAD, auth_user_id: 'auth', role_id: roleKey, status: 'active' }],
        roles: [{ id: roleKey, tenant_id: HEAD, key: roleKey }],
        // No Brand Settings permission at all: Studio access is what authorises this upload.
        role_permissions: [],
      },
      env: {},
    })
    return harness
  }
  const admin = harnessWithRole('admin')
  const created = await upload(admin, [['approved_uses', 'website']])
  assert.equal(created.status, 201)
  const write = admin.getWrites().find(entry => entry.table === 'tenant_student_photos' && entry.operation === 'insert')
  // The approval is recorded by the server for every Studio use, whatever the caller sent.
  assert.deepEqual([...write.payload.approved_uses].sort(), ['advertising', 'print', 'social', 'website'])
  assert.equal(write.payload.approval_note, 'Uploaded in Studio and approved for website, print, social and advertising use.')
  assert.deepEqual([...write.payload.tags], [])
  // Editing an existing record stays a Brand Settings action.
  assert.equal((await upload(harnessWithRole('admin'), [['revision', ids.revision]])).status, 400)
  const staff = await upload(harnessWithRole('staff'))
  assert.equal(staff.status, 403)
  assert.match((await staff.json()).error, /Owner or Admin/)
})

test('a photo restricted to website use is still refused when a design asks for another placement', async () => {
  const sharp = require('sharp')

  const image = await sharp({ create: { width: 120, height: 150, channels: 3, background: '#FF2244' } }).jpeg().toBuffer()
  let providerCalls = 0
  const fixture = await setup({
    fixtures: { tenant_student_photos_eligible: [{ tenant_id: HEAD, id: ids.photo, image_base64: image.toString('base64'), effective_uses: ['website'] }] },
    fetch: async (url, options) => {
      if (url.includes('image/upload')) {
        return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: `stored-${Math.random()}`, format: 'jpg', resource_type: 'image', type: 'authenticated' }))
      }
      providerCalls++
      return new Response(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
    },
  })
  // Instagram is a social placement, which this record does not approve.
  const refused = await fixture.post({ output: { platform: 'instagram', size: 'feed' } })
  assert.equal(refused.status, 409)
  assert.match((await refused.json()).error, /approved for this placement/)
  assert.equal(providerCalls, 0)
  // The same record still works for the use it does approve.
  assert.equal((await fixture.post({ output: { platform: 'website', size: 'feed' } })).status, 200)
  assert.equal(providerCalls, 1)
})

test('the artwork is delivered at exactly the requested pixels, with nothing cropped or filled', async () => {
  const sharp = require('sharp')
  const { renderArtworkToOutput } = createHarness().load('lib/studio-artwork-server.ts')
  // Four corner markers on a 4:5 render prove the whole picture survives the scale.
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1088" height="1360">'
    + '<rect width="1088" height="1360" fill="#FBF4EB"/>'
    + '<rect x="0" y="0" width="48" height="48" fill="#E20234"/><rect x="1040" y="0" width="48" height="48" fill="#E20234"/>'
    + '<rect x="0" y="1312" width="48" height="48" fill="#E20234"/><rect x="1040" y="1312" width="48" height="48" fill="#E20234"/></svg>')
  const render = await sharp(svg).jpeg({ quality: 95 }).toBuffer()
  const delivered = await renderArtworkToOutput(render, { width: 1080, height: 1350 })
  const meta = await sharp(delivered).metadata()
  assert.deepEqual([meta.width, meta.height], [1080, 1350], 'exactly the requested pixels')
  const { data, info } = await sharp(delivered).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x, y) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]] }
  const red = ([r, g, b]) => r > 150 && g < 90 && b < 90
  for (const [x, y] of [[3, 3], [1076, 3], [3, 1346], [1076, 1346]]) {
    assert.ok(red(at(x, y)), 'the artwork reaches the corner at ' + x + ',' + y + ', so no band was added')
  }
  const square = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#20304A' } }).jpeg().toBuffer()
  await assert.rejects(() => renderArtworkToOutput(square, { width: 1080, height: 1350 }), /different shape/)
})

test('the provider canvas keeps the output ratio and is divisible by sixteen', () => {
  const { providerCanvas } = createHarness().load('lib/provider-canvas.ts')
  const same = (value, expected) => assert.deepEqual(JSON.parse(JSON.stringify(value)), expected)
  same(providerCanvas({ width: 1080, height: 1350 }), { width: 1088, height: 1360 })
  same(providerCanvas({ width: 1080, height: 1920 }), { width: 864, height: 1536 })
  for (const [width, height] of [[1080, 1350], [1080, 1920], [1080, 1080], [1200, 675], [2550, 3300]]) {
    const canvas = providerCanvas({ width, height })
    assert.equal(canvas.width % 16, 0, `${width}x${height} width is divisible by 16`)
    assert.equal(canvas.height % 16, 0, `${width}x${height} height is divisible by 16`)
    assert.ok(Math.abs(canvas.width / canvas.height - width / height) < 1e-9, `${width}x${height} keeps its exact ratio`)
    assert.ok(canvas.width * canvas.height <= 1_600_000, `${width}x${height} stays inside the pixel budget`)
  }
})


test('a possible top-edge mark returns reviewable artwork when logo placement is clear', async () => {
  const marked = await sharp({ create: { width: 1088, height: 1360, channels: 3, background: '#FBF4EB' } })
    .composite([{ input: { create: { width: 70, height: 50, channels: 3, background: '#E20234' } }, left: 500, top: 0 }]).jpeg().toBuffer()
  const logo = await sharp({ create: { width: 200, height: 80, channels: 4, background: '#FF0000' } }).png().toBuffer()
  let calls = 0
  const fixture = await setup({
    fixtures: { tenant_settings: [{ tenant_id: HEAD, logo_on_white_url: 'https://logo.invalid/red.png', logo_on_dark_url: null }] },
    fetch: async (url, options) => {
      if (url === 'https://logo.invalid/red.png') return new Response(logo, { headers: { 'content-type': 'image/png' } })
      if (url.includes('image/upload')) return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: 'stored', format: 'jpg', resource_type: 'image', type: 'authenticated' }))
      calls++
      return new Response(JSON.stringify({ data: [{ b64_json: marked.toString('base64') }] }))
    },
  })
  const response = await fixture.post()
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(calls, 1)
  assert.equal(result.reviewTopEdge, true)
  assert.equal(result.error, undefined)
  assert.ok(result.master && result.raw && result.attempt)
  assert.match(result.image, /^data:image\/jpeg;base64,/)
  const image = sharp(Buffer.from(result.image.split(',')[1], 'base64'))
  const { width, height } = await image.metadata()
  assert.deepEqual([width, height], [1080, 1350])
  assert.equal(fixture.harness.getWrites().filter(write => write.table === 'website_content').length, 0)
})

test('placing the logo locally refuses a busy rectangle instead of covering it', async () => {
  const letters = Buffer.from('<svg width="500" height="400"><rect width="100%" height="100%" fill="#FBF4EB"/><text x="10" y="60" font-family="Helvetica" font-size="52" fill="#1E120E">REHEARSAL</text></svg>')
  const busy = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: '#FBF4EB' } })
    .composite([{ input: letters, left: 20, top: 20 }]).jpeg().toBuffer()
  let imageCalls = 0
  const fixture = await setup({
    fixtures: { website_content_assets: [{ tenant_id: HEAD, id: ids.attempt, cloudinary_asset_id: 'saved-master', cloudinary_public_id: 'odeon/studio/x/y', format: 'jpg', content_type: 'image/jpeg', source_photo_crop_id: ids.crop }] },
    fetch: async url => {
      if (String(url).includes('asset/download')) return new Response(busy, { headers: { 'content-type': 'image/jpeg' } })
      imageCalls += 1
      return new Response(JSON.stringify({ data: [{ b64_json: busy.toString('base64') }] }))
    },
  })
  const response = await fixture.post({ action: 'brand', master: `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}` })
  assert.equal(response.status, 409)
  const result = await response.json()
  assert.equal(result.placed, false)
  assert.match(result.error, /no clear space for the logo/)
  assert.match(result.error, /design is unchanged/)
  assert.equal(result.master, `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`, 'the master stays available to inspect')
  assert.equal(imageCalls, 0, 'no model call')
  assert.equal(fixture.harness.getWrites().length, 0, 'nothing is written')
})

test('website content keeps a recovered picture on publish, and a standalone Studio design is never publishable', async () => {
  const h = createHarness()
  const { contentCommand } = h.load('lib/website-content.ts')
  const assets = { artworkImage: `/api/website-content/assets?tenant=${HEAD}&id=${ids.photo}`,
    artworkMaster: `/api/website-content/assets?tenant=${HEAD}&id=${ids.attempt}`, artworkAttempt: ids.attempt }
  // Context one: a published website announcement. The delivered picture is kept; the private
  // working records are stripped from the snapshot.
  const published = contentCommand({ action: 'publish', revision: 1, item: { id: ids.draft, kind: 'announcement', title: 'Rocklin news',
    imageAlt: 'A band rehearsing', artworkAlt: 'A band rehearsing', artwork: 'upload', ...assets } }, HEAD)
  assert.equal(published.item.artworkImage, assets.artworkImage)
  assert.equal(published.item.artworkMaster, undefined)
  assert.equal(published.item.artworkRaw, undefined)
  assert.equal(published.item.artworkAttempt, undefined)
  // Context two: a standalone Studio design has no website page, so publish is refused outright.
  assert.throws(() => contentCommand({ action: 'publish', revision: 1, item: { id: ids.draft, kind: 'design', title: 'Little Rockers', ...assets } }, HEAD),
    /Download your design from Studio/)
})

test('logo-only changes reuse the original master at three bounded sizes, without a provider request', async () => {
  const bytes = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: '#ffffff' } }).jpeg().toBuffer()
  const logo = await sharp({ create: { width: 400, height: 100, channels: 4, background: '#111111' } }).png().toBuffer()
  let model = 0
  const { post, harness, draft } = await setup({ fixtures: {
    website_content_assets: [{ tenant_id: HEAD, id: ids.reference, cloudinary_asset_id: 'master', source_photo_crop_id: ids.crop }],
    tenant_settings: [{ tenant_id: HEAD, logo_on_white_url: 'https://logo.invalid/official.png' }],
  }, fetch: async url => {
    if (String(url).includes('asset/download')) return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } })
    if (url === 'https://logo.invalid/official.png') return new Response(logo)
    model++
    throw new Error('Unexpected provider call')
  } })
  const body = { action: 'brand', master: `/api/website-content/assets?tenant=${HEAD}&id=${ids.reference}` }
  const { logoArea, standardLogoShare, largeLogoShare, maximumLogoShare } = harness.load('lib/logo-area.ts')
  const format = { width: 1080, height: 1350 }
  const standard = logoArea(format)
  const large = logoArea(format, largeLogoShare)
  assert.equal(standard.width, Math.round(1080 * standardLogoShare))
  assert.equal(large.width, Math.round(1080 * largeLogoShare))
  assert.deepEqual(logoArea(format, 0.9), logoArea(format, maximumLogoShare), 'no reserve exceeds the ceiling')
  const width = async result => (await sharp(Buffer.from(result.image.split(',')[1], 'base64')).trim({ threshold: 40 }).toBuffer({ resolveWithObject: true })).info.width
  let previous = 0
  for (const logoSize of ['smaller', 'standard']) {
    const result = await (await post({ ...body, logoSize })).json()
    const drawn = await width(result)
    assert.ok(drawn > previous && drawn <= standard.width)
    assert.equal(result.logoReserve, 22)
    previous = drawn
  }
  // A legacy artwork stores no reserve. Asking for a larger logo grows into the extra band
  // only because this master is empty there; nothing is regenerated and nothing is charged.
  const larger = await post({ ...body, logoSize: 'larger' })
  assert.equal(larger.status, 200)
  const grown = await larger.json()
  assert.equal(grown.logoReserve, 30)
  const drawn = await width(grown)
  assert.ok(drawn > standard.width && drawn <= large.width)
  const saved = harness.load('lib/website-content.ts').contentCommand({ item: { ...draft, logoSize: 'larger', logoReserve: grown.logoReserve }, action: 'save', revision: 0 }, HEAD)
  assert.equal(saved.item.logoReserve, 30)
  assert.equal((await (await post({ ...body, includeLogo: false })).json()).image, 'data:image/jpeg;base64,' + bytes.toString('base64'))
  assert.equal((await post({ ...body, logoSize: 'huge' })).status, 400)
  assert.equal((await post({ ...body, photo: 'wrong' })).status, 409)
  assert.equal(model, 0)
})

test('a larger logo is refused when the extra reserve is already occupied, without charging', async () => {
  const letters = Buffer.from('<svg width="300" height="200"><rect width="100%" height="100%" fill="#ffffff"/><text x="0" y="70" font-family="Helvetica" font-size="54" fill="#1E120E">REHEARSAL</text></svg>')
  const bytes = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: '#ffffff' } })
    .composite([{ input: letters, left: 310, top: 55 }]).jpeg().toBuffer()
  const logo = await sharp({ create: { width: 400, height: 100, channels: 4, background: '#111111' } }).png().toBuffer()
  let model = 0
  const { post } = await setup({ fixtures: {
    website_content_assets: [{ tenant_id: HEAD, id: ids.reference, cloudinary_asset_id: 'master', source_photo_crop_id: ids.crop }],
    tenant_settings: [{ tenant_id: HEAD, logo_on_white_url: 'https://logo.invalid/official.png' }],
  }, fetch: async url => {
    if (String(url).includes('asset/download')) return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } })
    if (url === 'https://logo.invalid/official.png') return new Response(logo)
    model++
    throw new Error('Unexpected provider call')
  } })
  const body = { action: 'brand', master: `/api/website-content/assets?tenant=${HEAD}&id=${ids.reference}`, includeLogo: true }
  assert.equal((await post({ ...body, logoSize: 'standard' })).status, 200, 'the stored 22% reserve is still clear')
  const refused = await post({ ...body, logoSize: 'larger' })
  assert.equal(refused.status, 409)
  const result = await refused.json()
  assert.match(result.error, /no unoccupied room for a larger logo/)
  assert.equal(result.logoReserve, 22)
  assert.equal(model, 0)
})

test('logo-only updates keep the 22% standard and grow to 30% across formats without a provider call', async () => {
  const logo = await sharp({ create: { width: 400, height: 100, channels: 4, background: '#111111' } }).png().toBuffer()
  const formats = [{ width: 1080, height: 1350, label: 'portrait' }, { width: 1170, height: 780, label: 'landscape' },
    { width: 1080, height: 1080, label: 'square' }, { width: 1080, height: 1920, label: 'story' }]
  for (const format of formats) {
    // Photo-led: a busy picture fills everything below the top third; reference-style: a flat cream field.
    const photo = await sharp({ create: { width: format.width, height: format.height, channels: 3, background: '#FBF4EB' } })
      .composite([{ input: { create: { width: format.width, height: Math.round(format.height * 0.7), channels: 3, background: '#C2410C' } },
        left: 0, top: Math.round(format.height * 0.3) }]).jpeg().toBuffer()
    const reference = await sharp({ create: { width: format.width, height: format.height, channels: 3, background: '#FBF4EB' } })
      .composite([{ input: Buffer.from(`<svg width="${format.width}" height="200"><text x="40" y="120" font-family="Helvetica" font-size="72" fill="#1E120E">REHEARSAL</text></svg>`),
        left: 0, top: Math.round(format.height * 0.4) }]).jpeg().toBuffer()
    for (const [kind, bytes] of [['photo-led', photo], ['reference', reference]]) {
      let model = 0
      const fixture = await setup({
        fixtures: { tenant_settings: [{ tenant_id: HEAD, logo_on_white_url: 'https://logo.invalid/official.png' }],
          website_content_assets: [{ tenant_id: HEAD, id: ids.reference, cloudinary_asset_id: 'master', source_photo_crop_id: ids.crop }] },
        fetch: async url => {
          if (String(url).includes('asset/download')) return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } })
          if (url === 'https://logo.invalid/official.png') return new Response(logo)
          model++
          throw new Error('Unexpected provider call')
        },
      })
      const body = { action: 'brand', master: `/api/website-content/assets?tenant=${HEAD}&id=${ids.reference}`,
        output: { platform: 'custom', width: format.width, height: format.height, use: 'social' } }
      // The logo is the only difference between the master and the delivered artwork.
      const master = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
      const drawn = async result => {
        const output = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true })
        let x0 = output.info.width, y0 = output.info.height, x1 = -1, y1 = -1
        for (let y = 0; y < output.info.height; y++) for (let x = 0; x < output.info.width; x++) {
          const index = (y * output.info.width + x) * output.info.channels
          if (Math.abs(master.data[index] - output.data[index]) + Math.abs(master.data[index + 1] - output.data[index + 1])
            + Math.abs(master.data[index + 2] - output.data[index + 2]) > 30) {
            if (x < x0) x0 = x
            if (y < y0) y0 = y
            if (x > x1) x1 = x
            if (y > y1) y1 = y
          }
        }
        return { width: x1 - x0 + 1, height: y1 - y0 + 1 }
      }
      const standardResponse = await fixture.post({ ...body, logoSize: 'standard' })
      const standard = await standardResponse.json()
      assert.equal(standardResponse.status, 200, JSON.stringify(standard))
      assert.equal(standard.logoReserve, 22, `${kind} ${format.label} keeps the 22% standard`)
      const standardPixels = await drawn(standard)
      // Standard renders across the 22% band; the reserve and the visible width match.
      assert.ok(Math.abs(standardPixels.width - Math.round(format.width * 0.22)) <= 2,
        `${kind} ${format.label} standard renders at 22% (${standardPixels.width}px)`)
      const larger = await fixture.post({ ...body, logoSize: 'larger' })
      if (larger.status === 409) {
        // A busy photo cannot give up more room; the design is untouched and nothing was charged.
        assert.match((await larger.json()).error, /no unoccupied room for a larger logo/)
      } else {
        const grown = await larger.json()
        assert.equal(grown.logoReserve, 30)
        const grownPixels = await drawn(grown)
        assert.ok(Math.abs(grownPixels.width - Math.round(format.width * 0.3)) <= 2,
          `${kind} ${format.label} larger renders at 30% (${grownPixels.width}px)`)
        assert.ok(grownPixels.width > standardPixels.width)
      }
      assert.equal(model, 0, `${kind} ${format.label} never asks the provider`)
    }
  }
})

test('oversized brand context fits the final provider prompt without cutting copy, direction or rules', async () => {
  const notes = 'Keep the headline together. '.repeat(80)
  let prompt = ''
  const fixture = await setup({ fixtures: {
    tenant_settings: [{ tenant_id: HEAD, brand_voice: 'Warm and clear. '.repeat(550),
      brand_markdown: 'Rules "🎸"\n'.repeat(2300) + 'Always keep the headline legible.', brand_writing_examples: 'Example' }],
    tenant_brand_design: [{ tenant_id: HEAD, design: { primaryColor: '#E20234' } }],
  }, fetch: async (url, options) => {
    if (url.includes('image/upload')) return Response.json({ public_id: options.body.get('public_id'), asset_id: 'stored', format: 'jpg', resource_type: 'image', type: 'authenticated' })
    prompt = options.body.get('prompt')
    return Response.json({ data: [{ b64_json: fixture.image.toString('base64') }] })
  } })
  assert.equal((await fixture.post({ prompt: notes })).status, 200)
  assert.ok(Buffer.byteLength(prompt.replace(/\r\n|\r|\n/g, '\r\n'), 'utf8') < 6000)
  assert.match(prompt, /Do not draw any logo/)
  const brief = JSON.parse(prompt.split('\n').at(-1))
  assert.equal(brief.request, notes)
  assert.equal(brief.copy.headline, 'Little Rockers')
  assert.equal(brief.copy.callToAction, 'Join us')
  assert.equal(brief.brand.design.primaryColor, '#E20234')
  assert.equal(brief.brand.writingExamples, 'Example')
  assert.equal(brief.brand.guidelines, 'Rules "🎸"\nAlways keep the headline legible.')
  assert.equal(brief.brand.voice, 'Warm and clear.')
  assert.match(brief.templateGuidance, /Tightly set/)
})

test('primary and adapted artwork use just the selected school scheme and reject a stale selection before dispatch', async () => {
  const colors = ['#144420', '#BBAAFF', '#DD2288']
  const palette = { name: 'Garden', program: 'Keys', colors, roles: ['dominant', 'secondary', 'accent'].map((key, i) =>
    ({ key, color: colors[i], pct: [65, 25, 10][i], application: 'Garden use' })) }
  const palettes = [palette, { name: 'Unrelated', program: 'Strings', colors: ['#884400', '#AABB33', '#442233'] }]
  const prompts = []
  const fixture = await setup({
    fixtures: { tenant_brand_design: [{ tenant_id: HEAD, design: { palettes } }] },
    fetch: async (url, options) => {
      prompts.push(options.body.get('prompt'))
      return new Response('{}', { status: 500 })
    },
  })
  const paletteKey = JSON.stringify([palette.name, palette.program, ...colors])
  assert.equal((await fixture.post({ paletteKey: 'missing' })).status, 409)
  assert.equal(prompts.length, 0)
  await fixture.post({ paletteKey })
  await fixture.post({ paletteKey, adaptLayout: true, styleReference: 'data:image/jpeg;base64,' + fixture.image.toString('base64') })
  assert.equal(prompts.length, 2)
  for (const prompt of prompts) {
    assert.match(prompt, /Garden use/)
    assert.match(prompt, /#DD2288 10%/)
    assert.doesNotMatch(prompt, /Unrelated|#884400/)
  }
})

test('copy edits send only the selected area, recheck photo approval and return a cropped patch', async () => {
  const master = '/api/website-content/assets?tenant=' + HEAD + '&id=' + ids.attempt
  const assets = [{ id: ids.attempt, tenant_id: HEAD, source_photo_crop_id: ids.crop }]
  const area = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#225544' } }).png().toBuffer()
  const input = { master, copyArea: 'data:image/png;base64,' + area.toString('base64'), oldText: 'Original',
    replacement: 'Final', layoutStyle: 'auto', templateId: undefined }
  let calls = 0
  const fetch = async (url, options) => {
    calls++
    assert.deepEqual(options.body.getAll('image[]').map(file => file.name), ['lettering.png'])
    assert.match(options.body.get('prompt'), /Final/)
    const image = Buffer.from(await options.body.get('image[]').arrayBuffer())
    return new Response(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
  }
  const fixture = await setup({ fixtures: { website_content_assets: assets }, fetch })
  assert.equal((await fixture.post({ ...input, master: master.replace(HEAD, DEMO) })).status, 400)
  const stale = await setup({ fixtures: { website_content_assets: assets, tenant_student_photos_eligible: [] }, fetch })
  assert.equal((await stale.post(input)).status, 409)
  assert.equal(calls, 0)
  const result = await fixture.post(input)
  assert.equal(result.status, 200)
  const meta = await sharp(Buffer.from((await result.json()).image.split(',')[1], 'base64')).metadata()
  assert.equal(meta.width, 3 * meta.height)
  assert.equal(calls, 1)
})
