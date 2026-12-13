/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic harness fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const crop = `/api/website-content/assets?tenant=${HEAD}&crop=10000000-0000-0000-0000-000000000003`
const attempt = '10000000-0000-0000-0000-000000000007'

function load() {
  const harness = createHarness()
  return { harness, composition: harness.load('lib/studio-composition.ts'),
    refinement: harness.load('lib/studio-refinement.ts'), direction: harness.load('lib/flyer-direction.ts'),
    studio: harness.load('lib/content-studio.ts') }
}

function designDraft(studio, overrides = {}) {
  return { ...studio.newStudioDraft('design'), title: 'Spring recital', summary: 'An evening of music with our students.',
    location: 'Rocklin studio', ctaLabel: 'Book a seat', image: crop,
    flyerTemplate: '10000000-0000-0000-0000-000000000004', flyerOutput: { platform: 'instagram', size: 'feed' },
    flyerDirection: { composition: 'photo-led', panel: 'dark', headline: 'plain', cta: 'band' },
    flyerTypography: { lineSpacing: 100, letterSpacing: 0, textGap: 100 }, flyerStyle: 50,
    flyerBackgroundColor: '#FAF6F0', flyerAccentColor: '#FF0044', flyerPhotoShare: 50, flyerPhotoX: 50, flyerPhotoY: 20,
    ...overrides }
}

function generated(studio, composition, overrides = {}) {
  const draft = designDraft(studio, overrides)
  return { ...draft, artworkImage: 'https://res.cloudinary.com/demo/review-one.jpg',
    artworkMaster: 'https://res.cloudinary.com/demo/master-one.jpg', artworkRaw: 'https://res.cloudinary.com/demo/raw-one.jpg',
    artworkAttempt: attempt, artworkBrief: composition.studioArtworkBrief(draft), flyerGenerated: true }
}

test('style presets become generation instructions and leave every other setting alone', () => {
  const { refinement, direction, studio } = load()
  const draft = designDraft(studio)
  const before = JSON.stringify(draft)
  const baseline = refinement.refinementRequest(draft, {}).current
  const prompts = new Set()
  for (const preset of direction.flyerStylePresets) {
    const request = refinement.refinementRequest(draft, { style: preset.value })
    assert.equal(request.current.flyerStyle, preset.value)
    assert.ok(request.prompt.length > 0, preset.id)
    prompts.add(request.prompt)
    for (const key of Object.keys(baseline)) if (key !== 'flyerStyle') assert.deepEqual(request.current[key], baseline[key], key)
    assert.deepEqual({ ...refinement.refinementChanges({ style: preset.value }) }, { flyerStyle: preset.value })
  }
  // Straight, Balanced and Playful ask for three different things.
  assert.equal(prompts.size, direction.flyerStylePresets.length)
  assert.equal(JSON.stringify(draft), before)
})

test('spacing, colour and photo framing presets each raise the request they describe', () => {
  const { refinement, direction, studio } = load()
  const draft = designDraft(studio)
  const baseline = refinement.refinementRequest(draft, {}).current
  const prompts = new Set()
  for (const preset of direction.flyerSpacingPresets) {
    const request = refinement.refinementRequest(draft, { spacing: preset.typography })
    for (const [key, value] of Object.entries(preset.typography)) assert.equal(request.current[key], value, `${preset.id} ${key}`)
    prompts.add(request.prompt)
  }
  assert.equal(prompts.size, direction.flyerSpacingPresets.length)
  const palette = { name: 'Brand', background: '#faef16', accent: '#123456' }
  const coloured = refinement.refinementRequest(draft, { palette })
  assert.equal(coloured.current.flyerBackgroundColor, '#FAEF16')
  assert.equal(coloured.current.flyerAccentColor, '#123456')
  assert.match(coloured.prompt, /#FAEF16/)
  assert.match(coloured.prompt, /#123456/)
  const framing = new Map()
  for (const preset of refinement.photoFramingPresets) {
    const request = refinement.refinementRequest(draft, { framing: preset.id })
    assert.equal(request.current.flyerPhotoShare, preset.share)
    framing.set(preset.id, request.prompt)
  }
  assert.notEqual(framing.get('photo'), framing.get('text'))
  // Nothing selected means nothing written: the request still carries the whole current design.
  assert.deepEqual({ ...refinement.refinementChanges({}) }, {})
  assert.deepEqual({ ...refinement.refinementRequest(draft, {}).current }, { ...baseline })
  assert.equal(refinement.refinementRequest(draft, {}).prompt, '')
})


test('free text and pending draft changes join the summary beside one Regenerate request', () => {
  const { refinement, composition, studio } = load()
  const saved = generated(studio, composition)
  const revised = { ...saved, title: 'Spring showcase', flyerHeadline: 'Spring showcase', flyerStyle: 100 }
  const summary = refinement.refinementSummary(revised, { style: 100, notes: 'Less text in the corner', framing: 'text' })
  assert.match(summary, /Playful/)
  assert.match(summary, /More room for text/)
  assert.match(summary, /Updated wording/)
  assert.match(summary, /“Less text in the corner”/)
  assert.equal(refinement.refinementSummary(saved, {}), '')
  const long = refinement.refinementSummary(saved, { notes: 'x'.repeat(120) })
  assert.ok(long.length <= 66, long)
  const request = refinement.refinementRequest(saved, { style: 0, spacing: { lineSpacing: 116, letterSpacing: 2, textGap: 140 },
    palette: { name: 'Brand', background: '#000000', accent: '#FFFFFF' }, framing: 'photo', notes: 'y'.repeat(1200) })
  assert.ok(request.prompt.length > refinement.maxRefinementPrompt)
  assert.ok(request.prompt.endsWith('y'.repeat(1200)))
  assert.match(request.prompt, /straight and restrained/)
})


test('a revision can be undone to the artwork, master, raw output and copy that produced it', () => {
  const { composition, refinement, studio, harness } = load()
  const saved = generated(studio, composition)
  const revised = { ...saved, title: 'Summer showcase', flyerHeadline: 'Summer showcase', summary: 'A new line of copy.',
    flyerSupportingText: 'A new line of copy.', flyerStyle: 100, flyerPhotoShare: 62,
    flyerTypography: { lineSpacing: 116, letterSpacing: 2, textGap: 140 },
    flyerBackgroundColor: '#112233', flyerAccentColor: '#FFEE00',
    artworkImage: 'https://res.cloudinary.com/demo/review-two.jpg', artworkMaster: 'https://res.cloudinary.com/demo/master-two.jpg',
    artworkRaw: 'https://res.cloudinary.com/demo/raw-two.jpg', artworkAttempt: '10000000-0000-0000-0000-000000000008',
    artworkBrief: composition.studioArtworkBrief({ ...saved, title: 'Summer showcase', flyerHeadline: 'Summer showcase',
      summary: 'A new line of copy.', flyerSupportingText: 'A new line of copy.', flyerStyle: 100 }) }
  // Copy that has moved on since the picture was made is refused for export; restoring clears that.
  assert.equal(composition.studioArtworkNeedsRegeneration({ ...revised, artworkBrief: saved.artworkBrief }), true)
  assert.equal(refinement.refinementSummary(revised, {}), '')
  const restore = composition.artworkRestorePoint(saved)
  assert.ok(restore)
  // Local state only: no promise, no database write, no provider call.
  assert.equal(typeof restore.then, 'undefined')
  assert.equal(harness.getQueries().length, 0)
  assert.equal(restore.artworkImage, saved.artworkImage)
  assert.equal(restore.artworkMaster, saved.artworkMaster)
  assert.equal(restore.artworkRaw, saved.artworkRaw)
  assert.equal(restore.artworkAttempt, saved.artworkAttempt)
  assert.equal(restore.artworkBrief, saved.artworkBrief)
  const restored = { ...revised, ...restore }
  assert.equal(restored.title, 'Spring recital')
  assert.equal(restored.flyerHeadline, 'Spring recital')
  assert.equal(restored.summary, 'An evening of music with our students.')
  assert.equal(restored.flyerSupportingText, 'An evening of music with our students.')
  assert.equal(restored.ctaLabel, 'Book a seat')
  assert.equal(restored.location, 'Rocklin studio')
  assert.equal(restored.flyerStyle, 50)
  assert.equal(restored.flyerPhotoShare, 50)
  assert.equal(restored.flyerPhotoX, 50)
  assert.deepEqual({ ...restored.flyerDirection }, { ...saved.flyerDirection })
  assert.deepEqual({ ...restored.flyerTypography }, { ...saved.flyerTypography })
  assert.equal(restored.flyerBackgroundColor, '#FAF6F0')
  assert.equal(restored.flyerAccentColor, '#FF0044')
  assert.equal(restored.flyerTemplate, saved.flyerTemplate)
  assert.deepEqual({ ...restored.flyerOutput }, { ...saved.flyerOutput })
  assert.equal(restored.image, saved.image)
  // The restored design is complete, so it exports without regenerating anything.
  assert.equal(composition.studioArtworkNeedsRegeneration(restored), false)
})

test('restoring a design keeps its own artwork and clears settings the snapshot never had', () => {
  const { composition, studio } = load()
  const plain = generated(studio, composition, { includeLogo: false, flyerStyle: undefined, flyerBackgroundColor: undefined,
    flyerAccentColor: undefined, flyerPhotoShare: undefined, flyerTypography: undefined, flyerDirection: undefined })
  const restore = composition.artworkRestorePoint(plain)
  assert.ok(restore)
  assert.equal(restore.flyerStyle, undefined)
  assert.equal(restore.flyerPhotoShare, undefined)
  assert.equal(restore.flyerTypography, undefined)
  assert.equal(restore.flyerDirection, undefined)
  assert.equal(restore.flyerBackgroundColor, undefined)
  // A logo-free master is the artwork itself.
  assert.equal(restore.artworkMaster, plain.artworkMaster)
  assert.equal(composition.studioArtworkNeedsRegeneration({ ...plain, ...restore }), false)
})

test('there is nothing to restore without saved artwork or its input snapshot', () => {
  const { composition, studio } = load()
  assert.equal(composition.artworkRestorePoint(designDraft(studio)), null)
  assert.equal(composition.artworkRestorePoint({ ...designDraft(studio), artworkImage: 'https://example.invalid/a.jpg' }), null)
  assert.equal(composition.artworkRestorePoint({ ...designDraft(studio), artworkImage: 'https://example.invalid/a.jpg', artworkBrief: 'not json' }), null)
  assert.equal(composition.artworkBriefChanges(designDraft(studio)).length, 0)
})


test('pending photo, template, wording and logo edits are summarized even for a legacy design', () => {
  const { studio, refinement } = load()
  const base = designDraft(studio)
  const next = { ...base, title: 'New title', image: 'replacement', flyerTemplate: 'events', includeLogo: false }
  assert.equal(refinement.refinementSummary(next, {}, base), 'Updated wording · New photo · New template · Remove logo')
  assert.equal(refinement.refinementSummary(base, {}, base), '')
  assert.match(refinement.refinementRequest(next, {}, base).prompt, /Preserve everything else/)
})
