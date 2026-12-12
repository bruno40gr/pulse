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
    assert.deepEqual(images.map(image => image.name), ['source-photo.jpg', 'selected-template.jpg'])
    assert.match(options.body.get('prompt'), /Tightly set bold type/)
    assert.match(options.body.get('prompt'), /Little Rockers/)
    assert.match(options.body.get('prompt'), /never rigid photo slots/)
    return new Response(JSON.stringify({ data: [{ b64_json: fixture.image.toString('base64') }] }))
  } })
  const response = await fixture.post()
  assert.equal(response.status, 200)
  const result = await response.json()
  const metadata = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).metadata()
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
          ? ['source-photo.jpg', 'previous-artwork.jpg', 'selected-template.jpg'] : ['source-photo.jpg', 'selected-template.jpg'])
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

test('a differently shaped artwork fills the frame instead of leaving white strips', async () => {
  const sharp = require('sharp')
  const { fillArtworkFrame, placeBrandLogo } = createHarness().load('lib/studio-artwork-server.ts')
  const tall = await sharp({ create: { width: 1024, height: 1536, channels: 3, background: '#20304a' } }).jpeg().toBuffer()
  const framed = await fillArtworkFrame(tall, { width: 1080, height: 1350 })
  const meta = await sharp(framed).metadata()
  assert.equal(meta.width, 1080)
  assert.equal(meta.height, 1350)
  const { data } = await sharp(framed).raw().toBuffer({ resolveWithObject: true })
  const px = (x, y) => { const i = (y * 1080 + x) * 3; return [data[i], data[i + 1], data[i + 2]] }
  // The added area is a blurred copy of the artwork, never a white bar.
  assert.ok(!px(2, 675).every(v => v > 245))
  assert.ok(!px(1077, 675).every(v => v > 245))
  assert.deepEqual(await placeBrandLogo(framed, { width: 1080, height: 1350 }, {}), framed)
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

test('framing keeps the whole artwork at every supported output ratio', async () => {
  const sharp = require('sharp')
  const { fillArtworkFrame } = createHarness().load('lib/studio-artwork-server.ts')
  // Distinct markers in all four corners plus a centre marker and edge text.
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536">'
    + '<rect width="1024" height="1536" fill="#FBF4EB"/>'
    + '<rect x="0" y="0" width="70" height="70" fill="#E20234"/>'
    + '<rect x="954" y="0" width="70" height="70" fill="#E20234"/>'
    + '<rect x="0" y="1466" width="70" height="70" fill="#E20234"/>'
    + '<rect x="954" y="1466" width="70" height="70" fill="#E20234"/>'
    + '<text x="8" y="760" font-family="Arial" font-size="72" fill="#1E120E">JOIN</text>'
    + '<text x="8" y="1200" font-family="Arial" font-size="72" fill="#1E120E">CALL</text>'
    + '<circle cx="512" cy="768" r="56" fill="#20304A"/></svg>')
  const raw = await sharp(svg).jpeg({ quality: 95 }).toBuffer()
  const targets = [
    { width: 1080, height: 1350 }, // 4:5
    { width: 1080, height: 1920 }, // 9:16
    { width: 1080, height: 1080 }, // square
    { width: 1920, height: 1080 }, // landscape
    { width: 1024, height: 1530 }, // near-matching ratio
  ]
  for (const target of targets) {
    const framed = await fillArtworkFrame(raw, target)
    const meta = await sharp(framed).metadata()
    assert.deepEqual([meta.width, meta.height], [target.width, target.height], 'exact output size ' + target.width + 'x' + target.height)
    const fittedBuffer = await sharp(raw).resize({ width: target.width, height: target.height, fit: 'inside' }).png().toBuffer()
    const fittedMeta = await sharp(fittedBuffer).metadata()
    const fitted = { width: fittedMeta.width, height: fittedMeta.height }
    const left = Math.max(0, Math.floor((target.width - fitted.width) / 2))
    const top = Math.max(0, Math.floor((target.height - fitted.height) / 2))
    const inner = await sharp(framed).extract({ left, top, width: fitted.width, height: fitted.height }).removeAlpha()
    const { data, info } = await inner.raw().toBuffer({ resolveWithObject: true })
    const at = (x, y) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]] }
    const red = ([r, g, b]) => r > 150 && g < 90 && b < 90
    // All four corner markers survive the fit, so nothing was cropped away.
    for (const [x, y] of [[6, 6], [fitted.width - 7, 6], [6, fitted.height - 7], [fitted.width - 7, fitted.height - 7]]) {
      assert.ok(red(at(x, y)), 'corner marker kept at ' + x + ',' + y + ' for ' + target.width + 'x' + target.height)
    }
    // The edge text starts at the very left edge, which is where clipping showed up.
    let dark = 0
    for (let y = Math.round(fitted.height * 0.45); y < Math.round(fitted.height * 0.82); y++) {
      for (let x = 1; x < Math.round(fitted.width * 0.03); x++) {
        const [, g] = at(x, y)
        if (g < 120) { dark++; break }
      }
    }
    assert.ok(dark > 0, 'edge text present on the left edge for ' + target.width + 'x' + target.height)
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

test('framing scales the whole artwork and loses no content', async () => {
  const sharp = require('sharp')
  const { fillArtworkFrame } = createHarness().load('lib/studio-artwork-server.ts')
  // A 2:3 source with a distinct marker in each corner and the middle.
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536"><rect width="1024" height="1536" fill="#FBF4EB"/><rect x="0" y="0" width="80" height="80" fill="#E20234"/><rect x="944" y="0" width="80" height="80" fill="#E20234"/><rect x="0" y="1456" width="80" height="80" fill="#1E120E"/><rect x="944" y="1456" width="80" height="80" fill="#1E120E"/><circle cx="512" cy="768" r="60" fill="#20304a"/></svg>')
test('generation stores a private logo-free master and the raw provider output beside the branded artwork', async () => {
  const sharp = require('sharp')
  // A flat artwork and a solid logo make it plain which file carries the logo.
  const artwork = await sharp({ create: { width: 1024, height: 1536, channels: 3, background: '#20304A' } }).jpeg().toBuffer()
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
  // The raw output keeps the provider's own dimensions; the master matches the output size.
  const raw = uploads[sizes.findIndex(meta => meta.width === 1024 && meta.height === 1536)]
  const master = uploads[sizes.findIndex(meta => meta.width === 1080 && meta.height === 1350)]
  assert.ok(raw.equals(artwork), 'the raw output is the provider bytes, untouched')
  assert.ok(master, 'a framed master exists at the output size')
  const at = async (buffer, x, y) => {
    const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
    const index = (y * info.width + x) * info.channels
    return [data[index], data[index + 1], data[index + 2]]
  }
  const [mr, mg, mb] = await at(master, 70, 70)
  assert.ok(!(mr > 150 && mg < 90 && mb < 90), 'the master carries no composited logo')
  // The delivered artwork does carry it, so the two files really are different.
  const branded = Buffer.from(result.image.split(',')[1], 'base64')
  const [br, bg, bb] = await at(branded, 70, 70)
  assert.ok(br > 150 && bg < 90 && bb < 90, 'the branded artwork carries the logo')
  const writes = fixture.harness.getWrites().filter(write => write.table === 'website_content_assets' && write.operation === 'insert')
  assert.equal(writes.length, 2)
  // Both private records are bound to the approved source crop of the same request.
  assert.ok(writes.every(write => write.payload.tenant_id === HEAD && write.payload.source_photo_crop_id === ids.crop))
})

  const raw = await sharp(svg).jpeg().toBuffer()
  const framed = await fillArtworkFrame(raw, { width: 1080, height: 1350 })
  const meta = await sharp(framed).metadata()
  assert.deepEqual([meta.width, meta.height], [1080, 1350])
  // The artwork occupies 900x1350 inside the frame, so every source pixel survives.
  const inner = await sharp(framed).extract({ left: 90, top: 0, width: 900, height: 1350 }).removeAlpha().resize(128, 192, { fit: 'fill' }).raw().toBuffer()
  const original = await sharp(raw).resize(128, 192, { fit: 'fill' }).raw().toBuffer()
  let diff = 0
  for (let i = 0; i < original.length; i += 3) diff += Math.abs(inner[i] - original[i])
  assert.ok(diff / (original.length / 3) < 12, 'framing preserves the artwork content')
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
  // Designs generated before masters existed still revise from their stored artwork.
  assert.equal(artworkRevision({ ...generated, artworkMaster: undefined }), branded)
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

test('each dimension changes the pixel size only and keeps the chosen placement and use', () => {
  const { flyerDimension, flyerOutputForDimension, flyerFormat } = createHarness().load('lib/flyer-formats.ts')
  // Values cross a module sandbox, so compare their data rather than their prototype.
  const same = (value, expected) => assert.deepEqual(JSON.parse(JSON.stringify(value)), expected)
  // A placement that offers the shape keeps its own placement.
  same(flyerOutputForDimension({ platform: 'website', size: 'feed' }, 'portrait'), { platform: 'website', size: 'feed' })
  assert.equal(flyerDimension({ platform: 'website', size: 'feed' }), 'portrait')
  same(flyerOutputForDimension({ platform: 'instagram', size: 'feed' }, 'square'), { platform: 'instagram', size: 'square' })
  // A placement without that shape becomes custom at the same intended use. It never
  // switches platform, so the promised use and its approvals stay exactly as chosen.
  same(flyerOutputForDimension({ platform: 'website', size: 'feed' }, 'story'),
    { platform: 'custom', width: 1080, height: 1920, use: 'website' })
  same(flyerOutputForDimension({ platform: 'print', size: 'letter' }, 'square'),
    { platform: 'custom', width: 1080, height: 1080, use: 'print' })
  same(flyerOutputForDimension({ platform: 'tiktok', size: 'vertical' }, 'square'),
    { platform: 'custom', width: 1080, height: 1080, use: 'social' })
  assert.equal(flyerDimension({ platform: 'custom', width: 1080, height: 1920, use: 'website' }), 'story')
  // Custom keeps the current pixel size so the width and height fields stay meaningful.
  const custom = flyerOutputForDimension({ platform: 'instagram', size: 'square' }, 'custom')
  same(custom, { platform: 'custom', width: 1080, height: 1080, use: 'social' })
  assert.equal(flyerDimension(custom), 'square')
  same(flyerFormat({ platform: 'custom', width: 1080, height: 1080, use: 'social' }), { width: 1080, height: 1080, use: 'social', label: 'Custom' })
  // Sizes outside the three shapes read as Custom rather than as a wrong shape.
  assert.equal(flyerDimension({ platform: 'print', size: 'letter' }), 'custom')
  assert.equal(flyerDimension({ platform: 'website', size: 'banner' }), 'custom')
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

test('a photo restricted to website use is still refused when a design asks for another placement', async () => {
  const sharp = require('sharp')

test('a Story/Reel request is delivered at Story/Reel pixels, not at the provider size', async () => {
  const sharp = require('sharp')
  const uploads = []
  const fixture = await setup({
    fetch: async (url, options) => {
      if (url.includes('image/upload')) {
        const file = options.body.get('file')
        uploads.push(Buffer.from(await file.arrayBuffer()))
        return new Response(JSON.stringify({ public_id: options.body.get('public_id'), asset_id: `stored-${uploads.length}`, format: 'jpg', resource_type: 'image', type: 'authenticated' }))
      }
      // The provider only offers its own three sizes, here a 2:3 image.
      assert.equal(options.body.get('size'), '1024x1536')
      return new Response(JSON.stringify({ data: [{ b64_json: fixture.image.toString('base64') }] }))
    },
  })
  // Story/Reel on Instagram: the placement offers 9:16, and the provider answers with 2:3.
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

  const allowed = await route.GET(new Request(`https://school.invalid/api/website-content/public/assets?id=${ids.reference}`))
  assert.equal(allowed.status, 200, await allowed.clone().text())
})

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
  assert.match((await refused.json()).error, /approved for the selected placement/)
  assert.equal(providerCalls, 0)
  // The same record still works for the use it does approve.
  assert.equal((await fixture.post({ output: { platform: 'website', size: 'feed' } })).status, 200)
  assert.equal(providerCalls, 1)
})

