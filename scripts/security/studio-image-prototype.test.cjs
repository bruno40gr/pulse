/* eslint-disable @typescript-eslint/no-require-imports -- Offline prototype contract and brand-agnostic verification. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')

const load = () => createHarness().load('lib/studio-image-prototype.ts')
const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('prompt-first brief allows zero-photo and zero-template generation while validating dimensions, copy, and photo requirements', () => {
  const { newPrototypeBrief, validatePrototypeBrief, resolvePrototypeFormat, requiredPhotosForBrief } = load()
  const empty = newPrototypeBrief()
  assert.equal(empty.logoSize, 'larger')
  assert.ok(validatePrototypeBrief(empty).length > 0)

  const promptOnly = { ...empty, prompt: 'Summer Rock Camp for ages 8 to 14, June 15–19' }
  assert.deepEqual(Array.from(validatePrototypeBrief(promptOnly)), [])
  assert.equal(resolvePrototypeFormat(promptOnly).width, 1080)
  assert.equal(resolvePrototypeFormat(promptOnly).height, 1350)

  const onePhoto = [{ id: 'p1', url: 'blob:1', title: 'Photo 1', source: 'upload' }]
  const twoPhotos = [...onePhoto, { id: 'p2', url: 'blob:2', title: 'Photo 2', source: 'upload' }]

  assert.equal(requiredPhotosForBrief({ layoutStyle: 'full-photo', reference: null }), 1)
  assert.ok(validatePrototypeBrief({ ...promptOnly, layoutStyle: 'full-photo' }).length > 0)
  assert.deepEqual(Array.from(validatePrototypeBrief({ ...promptOnly, layoutStyle: 'full-photo', photos: onePhoto })), [])

  assert.equal(requiredPhotosForBrief({ layoutStyle: 'photo-panel', reference: null }), 1)
  assert.ok(validatePrototypeBrief({ ...promptOnly, layoutStyle: 'photo-panel' }).length > 0)
  assert.deepEqual(Array.from(validatePrototypeBrief({ ...promptOnly, layoutStyle: 'photo-panel', photos: onePhoto })), [])

  assert.equal(requiredPhotosForBrief({ layoutStyle: 'photo-collage', reference: null }), 2)
  assert.ok(validatePrototypeBrief({ ...promptOnly, layoutStyle: 'photo-collage', photos: onePhoto }).length > 0)
  assert.deepEqual(Array.from(validatePrototypeBrief({ ...promptOnly, layoutStyle: 'photo-collage', photos: twoPhotos })), [])

  const invalidCustom = { ...promptOnly, formatId: 'custom', customWidth: 50, customHeight: 50 }
  assert.equal(resolvePrototypeFormat(invalidCustom), null)
  assert.ok(validatePrototypeBrief(invalidCustom).length > 0)
})

test('draftCopyFromPrompt produces concise verbatim headline, supporting text, and fitting CTA', () => {
  const { draftCopyFromPrompt } = load()
  const camp = draftCopyFromPrompt('Promote Summer Rock Camp, June 15–19 for ages 8–14. Early bird ends May 1.')
  assert.equal(camp.headline, 'Summer Rock Camp')
  assert.match(camp.supportingText, /June 15–19/)
  assert.equal(camp.ctaLabel, 'Save your spot')

  const closure = draftCopyFromPrompt('Announce Labor Day holiday closure, studio closed Monday September 7.')
  assert.equal(closure.ctaLabel, '')

  const trial = draftCopyFromPrompt('Create an ad for free trial piano lessons for beginners.')
  assert.equal(trial.ctaLabel, 'Book a free trial')
})

test('polishMarketingCopy cleans broken phrasing, typos, casing, and exclamation marks in the Brief stage', () => {
  const { polishMarketingCopy } = load()

  const rough = polishMarketingCopy({
    headline: 'GUITR LESONS FOR BEGINEERS!!!',
    supportingText: 'hey we doing free trial clases w/ flexible times plz come check it out',
    ctaLabel: '',
  })
  assert.equal(rough.changed, true)
  assert.equal(rough.headline, 'Guitar lessons for beginners')
  assert.doesNotMatch(rough.headline, /!/)
  assert.match(rough.supportingText, /free trial classes with flexible times/i)
  assert.equal(rough.ctaLabel, 'Book a free trial')

  const longHeadline = polishMarketingCopy({
    headline: 'Summer Rock Camp for ages 8-14, June 15 to 19 early bird saves $50',
    supportingText: '',
    ctaLabel: '',
  })
  assert.equal(longHeadline.headline, 'Summer Rock Camp for ages 8-14')
  assert.match(longHeadline.supportingText, /June 15 to 19/)
  assert.equal(longHeadline.ctaLabel, 'Save your spot')
})

test('wireframe auto-resolution handles zero photos, single photos, photo collage, and style reference precedence', () => {
  const { newPrototypeBrief, resolveEffectiveLayout, maxPhotosForBrief } = load()
  const base = newPrototypeBrief()

  assert.deepEqual({ ...resolveEffectiveLayout({ ...base, prompt: 'Closed for Memorial Day' }) }, {
    layout: 'solid-type',
    drivenByReference: false,
  })
  assert.deepEqual({ ...resolveEffectiveLayout({ ...base, prompt: 'Modern illustrated music camp promo' }) }, {
    layout: 'graphic-vector',
    drivenByReference: false,
  })
  assert.deepEqual(
    {
      ...resolveEffectiveLayout({
        ...base,
        photos: [{ id: '1', url: 'blob:1', title: 'P1', source: 'upload' }],
        prompt: 'Weekly lessons',
      }),
    },
    { layout: 'photo-panel', drivenByReference: false },
  )
  assert.deepEqual(
    {
      ...resolveEffectiveLayout({
        ...base,
        photos: [
          { id: '1', url: 'blob:1', title: 'P1', source: 'upload' },
          { id: '2', url: 'blob:2', title: 'P2', source: 'upload' },
        ],
      }),
    },
    { layout: 'photo-collage', drivenByReference: false },
  )

  const withReference = {
    ...base,
    layoutStyle: 'solid-type',
    reference: { id: 'ref-1', url: 'blob:ref', title: 'Spring Poster', source: 'past-design', layoutStyle: 'full-photo' },
  }
  assert.deepEqual({ ...resolveEffectiveLayout(withReference) }, {
    layout: 'full-photo',
    drivenByReference: true,
  })
  assert.equal(maxPhotosForBrief({ layoutStyle: 'photo-collage', reference: null }), 4)
  assert.equal(maxPhotosForBrief({ layoutStyle: 'full-photo', reference: null }), 1)
})

test('prototype brand palette resolves from any school configuration with zero hardcoded school constants', () => {
  const { resolveBrandPalette } = load()
  const cedarCreek = {
    design: {
      primaryColor: '#1B4332',
      secondaryColor: '#F4EFE6',
      accentColor: '#D97706',
      headingFont: 'Georgia',
      bodyFont: 'DM Sans',
      palettes: [
        { name: 'Strings Ensemble', program: 'Strings', colors: ['#2D3A3A', '#F4EFE6', '#C2410C'] },
      ],
    },
    logos: {},
    references: [],
  }
  const metroBrass = {
    design: {
      primaryColor: '#1D4ED8',
      secondaryColor: '#F8FAFC',
      accentColor: '#F43F5E',
      headingFont: 'Archivo',
      bodyFont: 'Asap',
      palettes: [],
    },
    logos: {},
    references: [],
  }

  const cedarDefault = resolveBrandPalette(cedarCreek)
  assert.equal(cedarDefault.dominant, '#1B4332')
  assert.equal(cedarDefault.accent, '#D97706')
  assert.equal(cedarDefault.headingFont, 'Georgia')

  const stringsKey = JSON.stringify(['Strings Ensemble', 'Strings', '#2D3A3A', '#F4EFE6', '#C2410C'])
  const cedarProgram = resolveBrandPalette(cedarCreek, stringsKey)
  assert.equal(cedarProgram.dominant, '#2D3A3A')
  assert.equal(cedarProgram.accent, '#C2410C')

  const metroDefault = resolveBrandPalette(metroBrass)
  assert.equal(metroDefault.dominant, '#1D4ED8')
  assert.equal(metroDefault.accent, '#F43F5E')
  assert.equal(metroDefault.headingFont, 'Archivo')

  for (const file of [
    'lib/studio-image-prototype.ts',
    'components/content-studio/ImageStudioPrototype.tsx',
    'app/dashboard/website-content/studio/image/page.tsx',
    'app/dashboard/website-content/studio/image-prototype/page.tsx',
  ]) {
    const source = read(file)
    assert.doesNotMatch(source, /headliner/i, `${file} must remain brand-agnostic`)
  }
  assert.match(read('app/dashboard/website-content/studio/image/page.tsx'), /<ImageStudioPrototype connected \/>/)
})

test('Studio artwork payload helpers satisfy parseComposition and parseFlyerOutput contracts', () => {
  const harness = createHarness()
  const { emptyComposition, parseComposition } = harness.load('lib/studio-composition.ts')
  const { parseFlyerOutput } = harness.load('lib/flyer-formats.ts')
  const { prototypeFormatPresets } = load()

  assert.doesNotThrow(() => parseComposition(emptyComposition()))
  assert.doesNotThrow(() => parseComposition({
    ...emptyComposition(),
    flyerBackgroundColor: '#112233',
    flyerAccentColor: '#AA5500',
  }))

  for (const preset of prototypeFormatPresets) {
    assert.doesNotThrow(() => parseFlyerOutput({
      platform: 'custom',
      width: preset.width,
      height: preset.height,
      use: preset.use,
    }))
  }
})

test('saved program schemes preserve the accent after a second secondary color and stay school-specific', () => {
  const { imagePaletteSettings, resolveBrandPalette } = load()
  const { studioPaletteChoices } = createHarness().load('lib/studio-refinement.ts')
  const colors = ['#FFEEDD', '#FAFAFA', '#EDCB00', '#BA6262', '#006655']
  const roles = ['dominant', 'secondary', 'secondary2', 'accent', 'accent2'].map((key, i) =>
    ({ key, color: colors[i], pct: [40, 25, 20, 10, 5][i], application: '' }))
  const school = { design: { palettes: [{ name: 'Buds', program: 'Junior', colors, roles }] } }
  const choices = studioPaletteChoices(school)
  assert.equal(choices.length, 1)
  assert.equal(imagePaletteSettings(choices[0]).accent, colors[3])
  assert.equal(resolveBrandPalette(school, choices[0].key).accent, colors[3])
  assert.equal(resolveBrandPalette({ design: { primaryColor: '#003355' } }, choices[0].key).dominant, '#003355')
})

test('the picker keeps six distinct leads and reopens any saved scheme without changing the library', () => {
  const { imageSchemeShortlist, resolveBrandPalette } = load()
  const { studioPaletteChoices } = createHarness().load('lib/studio-refinement.ts')
  const palettes = ['#227744', '#FAFAFA', '#227744', '#7844AA', '#DD9944', '#110022', '#BBAAFF', '#FF5555'].map((lead, i) =>
    ({ name: 'Scheme ' + i, program: '', colors: [lead, '#EEEEEE', '#124578'] }))
  const choices = studioPaletteChoices({ design: { palettes } })
  const indices = list => Array.from(list, item => choices.indexOf(item))
  assert.deepEqual(indices(imageSchemeShortlist(choices)), [0, 1, 3, 4, 5, 6])
  const restored = resolveBrandPalette({ design: { palettes } }, choices[7].key)
  assert.equal(restored.name, choices[7].name)
  assert.equal(restored.dominant, '#FF5555')
  assert.deepEqual(indices(imageSchemeShortlist(choices)), [0, 1, 3, 4, 5, 6])
  assert.deepEqual(indices(imageSchemeShortlist(choices.slice(0, 3))), [0, 1, 2])
  assert.deepEqual(indices(imageSchemeShortlist(choices.slice(0, 6))), [0, 1, 2, 3, 4, 5])
  assert.equal(choices.length, 8)
})
