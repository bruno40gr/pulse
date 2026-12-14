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

test('standard is the default logo size and the reserve is stored with the artwork', () => {
  const { studio, refinement } = load()
  assert.equal(refinement.logoSizeOf({}), 'standard')
  assert.deepEqual(Array.from(refinement.logoSizes, size => size.key), ['smaller', 'standard', 'larger'])
  assert.equal(refinement.logoSizeOf({ logoSize: 'standard' }), 'standard')
  assert.equal(refinement.logoSizeOf({ logoSize: 'larger' }), 'larger')
  // Existing artwork stores its reserve; legacy artwork keeps the 22% standard.
  assert.equal(refinement.logoReserveOf({}), 22)
  assert.equal(refinement.logoReserveOf({ logoReserve: 30 }), 30)
  assert.equal(studio.newStudioDraft('design').logoSize, undefined)
})

test('creative shortcuts toggle independently, resolving only direct conflicts', () => {
  const { refinement: r, studio, composition } = load()
  const current = generated(studio, composition)
  const before = JSON.stringify(current)
  const notes = 'Keep playful shapes but use restrained type.'
  for (const label of r.suggestionLabels) {
    const active = r.toggleSuggestion([], label)
    const req = r.refinementRequest(current, { ...r.emptyRefinement, active }, current)
    assert.ok(req.prompt.includes(r.suggestions[label]))
    assert.ok(req.pending && !req.logoOnly)
    assert.equal(r.toggleSuggestion(active, label).length, 0)
  }
  assert.equal(r.suggestionLabels.length, 8)
  assert.equal(r.emptyRefinement.active.length, 0, 'nothing is selected by default')
  for (const [first, second] of r.suggestionPairs) {
    const chosen = r.toggleSuggestion(r.toggleSuggestion([], first), second)
    assert.deepEqual([...chosen], [second], `${first} and ${second} are mutually exclusive`)
    assert.deepEqual([...r.toggleSuggestion(chosen, second)], [], 'choosing the active option clears the pair')
    assert.deepEqual([...r.toggleSuggestion(chosen, first)], [first], 'the other half replaces it')
  }
  const active = ['More playful', 'More contrast', 'Larger headline', 'More serious'].reduce(r.toggleSuggestion, [])
  assert.deepEqual([...active], ['More contrast', 'Larger headline', 'More serious'])
  const combined = r.refinementRequest(current, { ...r.emptyRefinement, notes, active, color: '#ABCDEF' }, current)
  assert.ok(combined.prompt.endsWith(notes))
  assert.match(combined.prompt, /Written directions override conflicting suggestions/)
  assert.match(combined.prompt, /#ABCDEF/)
  assert.equal(combined.current.flyerBackgroundColor, current.flyerBackgroundColor)
  assert.equal(combined.current.flyerAccentColor, current.flyerAccentColor)
  assert.equal(JSON.stringify(current), before)
})

test('a colour palette guides the model without forcing styling fields', () => {
  const { refinement: r, studio, composition } = load()
  const current = generated(studio, composition)
  const before = JSON.stringify(current)
  const palette = { name: 'Early Childhood', colors: ['#AABBCC', '#BBCCDD', '#CCDDEE'] }
  const request = r.refinementRequest(current, { ...r.emptyRefinement, palette }, current)
  // The palette is instruction, not a forced background/accent field, and the model chooses
  // how to distribute the colours.
  assert.match(request.prompt, /school colour palette/)
  assert.match(request.prompt, /Decide how to distribute/)
  for (const hex of palette.colors) assert.ok(request.prompt.includes(hex), hex)
  assert.equal(request.current.flyerBackgroundColor, current.flyerBackgroundColor)
  assert.equal(request.current.flyerAccentColor, current.flyerAccentColor)
  assert.equal(JSON.stringify(current), before)
  assert.equal(request.pending, true)
  assert.equal(request.logoOnly, false)
  // A palette with too few valid colours changes nothing.
  const unknown = r.refinementRequest(current, { ...r.emptyRefinement, palette: { name: 'Broken', colors: ['#123456'] } }, current)
  assert.ok(!unknown.prompt.includes('school colour palette'))
  assert.equal(unknown.pending, false)
})

test('brand swatches only expose unique usable saved colors', () => {
  const { refinement: r } = load()
  assert.equal(r.brandSwatches().length, 0)
  const swatches = r.brandSwatches({ design: { primaryColor: '#abcdef', secondaryColor: '', accentColor: 'blue',
    extraColors: [{ name: 'Also blue', hex: '#ABCDEF' }, { name: 'Ink', hex: '#112233' }] } })
  assert.deepEqual(Array.from(swatches, c => c.hex), ['#ABCDEF', '#112233'])
})

test('freedom controls reference selection and only isolated logo changes use the compositor', () => {
  const { refinement: r, studio, composition } = load()
  const original = generated(studio, composition)
  const build = (patch, direction) => r.refinementRequest({ ...original, ...patch }, { ...r.emptyRefinement, ...direction }, original)
  assert.equal(build({}).pending, false)
  const prompts = new Set()
  for (const { key } of r.freedomOptions) {
    const request = build({}, { freedom: key, notes: 'Emphasize the date' })
    assert.ok(request.pending)
    prompts.add(request.prompt)
    assert.equal(request.previous, key === 'Reimagine' ? undefined : original.artworkMaster)
  }
  assert.equal(prompts.size, 3)
  assert.equal(build({ flyerTemplate: 'events' }).previous, undefined)
  assert.equal(build({ image: 'different' }).previous, undefined)
  assert.equal(build({ artworkMaster: undefined }, { notes: 'Revise' }).previous, undefined)
  assert.equal(build({ logoSize: 'smaller' }).logoOnly, true)
  assert.equal(build({ includeLogo: false }).logoOnly, true)
  assert.equal(build({ includeLogo: false, location: 'New footer' }).logoOnly, false)
  assert.equal(build({ logoSize: 'smaller' }, { active: ['More contrast'] }).logoOnly, false)
})

test('a revision can be undone to the artwork, master, raw output and copy that produced it', () => {
  const { composition, studio, harness } = load()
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


test('legacy artwork with no brief still treats new content as pending', () => {
  const { studio, refinement: r } = load()
  const base = designDraft(studio)
  for (const patch of [{ title: 'New' }, { image: 'new' }, { flyerTemplate: 'events' }, { ctaLabel: 'Join' }]) {
    assert.equal(r.refinementRequest({ ...base, ...patch }, r.emptyRefinement, base).pending, true)
  }
})

test('generated drafts stay resumable, and a new revision preserves the approved ID and artwork', () => {
  const { composition, studio, harness } = load()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const approved = { ...generated(studio, composition), designReview: 'approved' }
  const next = studio.nextDesignVersion(approved, [approved])
  assert.notEqual(next.id, approved.id)
  assert.equal(next.designVersion.originalId, approved.id)
  assert.equal(next.artworkImage, approved.artworkImage)
  assert.equal(composition.isApprovedDesign(approved), true)
  assert.equal(composition.isApprovedDesign(next), false)
  assert.equal(composition.hasGeneratedDesign(next), true)
  for (const designReview of ['approved', 'draft']) {
    const item = { ...designDraft(studio), flyerGenerated: true, designReview }
    const saved = contentCommand({ action: 'save', revision: 0, item }, HEAD).item
    assert.equal(saved.designReview, designReview)
    assert.equal(composition.isApprovedDesign(saved), designReview === 'approved')
  }
})

test('saved program palettes guide setup and revisions without making unchanged artwork stale', () => {
  const { harness, studio, composition, refinement: r } = load()
  const { contentCommand } = harness.load('lib/website-content.ts')
  const school = (name, headingFont, colors) => ({ name, design: { headingFont, palettes: [{ name: 'Spring', program: 'Choir', colors }] } })
  const [choice] = r.studioPaletteChoices(school('North', 'Georgia', ['#112200', '#334400', '#556600']))
  const other = r.studioPaletteChoices(school('South', 'Arial', ['#000033', '#8888ff', '#ffffff']))
  assert.equal(other.some(p => p.key === choice.key), false)
  assert.equal(r.studioPaletteChoices({ design: { extraColors: [{ name: 'Red', hex: '#ff0000' }] } }).length, 0)
  const input = { ...r.emptyRefinement, palette: choice }
  const draft = designDraft(studio, { id: attempt, studioPaletteKey: choice.key })
  const saved = contentCommand({ action: 'save', revision: 1, item: draft }, HEAD).item
  assert.equal(saved.studioPaletteKey, choice.key)
  const setup = r.refinementRequest(saved, input)
  for (const text of [choice.name, ...choice.colors]) assert.ok(setup.prompt.includes(text))
  const current = generated(studio, { ...composition }, { studioPaletteKey: saved.studioPaletteKey })
  assert.equal(r.refinementRequest(current, input, current).pending, false)
  assert.equal(r.refinementRequest({ ...current, logoSize: 'larger' }, input, current).logoOnly, true)
  const cleared = { ...current, studioPaletteKey: undefined }
  assert.equal(r.refinementRequest(cleared, r.emptyRefinement, current).pending, true)
  assert.equal(composition.artworkRestorePoint(cleared).studioPaletteKey, choice.key)
})
