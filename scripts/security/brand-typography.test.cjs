/* eslint-disable @typescript-eslint/no-require-imports -- Pure design parsing; no network, database or credentials. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const lib = () => createHarness().load('lib/brand-portal.ts')

const legacy = {
  primaryColor: '#1A130F', secondaryColor: '#FAF6F0', accentColor: '#FF0044',
  headingFont: 'Baloo 2', bodyFont: 'DM Sans', layoutRules: '', voiceExamples: '',
  extraColors: [], palettes: [], website: '',
}

test('a design saved before typography keeps working and gains the display faces', () => {
  const { parseBrandDesign } = lib()
  const design = parseBrandDesign(legacy)
  assert.equal(design.typography.faces.expressive, 'Baloo 2')
  assert.equal(design.typography.faces.body, 'DM Sans')
  assert.equal(design.typography.faces.serious, '', 'no serious face is invented')
  assert.deepEqual(Array.from(design.typography.roles), [])
  assert.equal(design.typography.kerning, '')
  assert.equal(design.headingFont, 'Baloo 2')
  assert.equal(design.bodyFont, 'DM Sans')
})

test('expressive and serious display faces stay separate', () => {
  const { parseBrandDesign, brandTypographyFaces } = lib()
  const design = parseBrandDesign({ ...legacy, typography: {
    kerning: 'normal',
    faces: { expressive: 'Baloo 2', serious: 'Archivo', body: 'DM Sans' },
    roles: [],
  } })
  assert.deepEqual({ ...design.typography.faces }, { expressive: 'Baloo 2', serious: 'Archivo', body: 'DM Sans' })
  assert.equal(design.headingFont, 'Baloo 2', 'the existing heading alias keeps the expressive face')
  assert.equal(brandTypographyFaces(design).serious, 'Archivo')
})

test('Archivo is a supported face with a loaded CSS variable', () => {
  const { brandFonts, brandFontStack } = lib()
  assert.ok(Array.from(brandFonts).includes('Archivo'))
  assert.equal(brandFontStack('Archivo', 'sans-serif'), 'var(--font-archivo), sans-serif')
})

test('six typography roles keep weight, tracking, leading and capitalisation', () => {
  const { parseBrandDesign } = lib()
  const design = parseBrandDesign({ ...legacy, typography: {
    kerning: 'none',
    faces: { expressive: 'Baloo 2', serious: 'Archivo', body: 'DM Sans' },
    roles: [
      { key: 'display', face: 'expressive', weight: 800, tracking: -0.04, leading: 0.9, transform: 'uppercase', purpose: 'Hero headlines' },
      { key: 'heading', face: 'serious', weight: 700, tracking: -0.02, leading: 1.05, transform: 'none', purpose: 'Section headings' },
      { key: 'subheading', face: 'expressive', weight: 400, tracking: -0.01, leading: 1.1, transform: 'none', purpose: 'Supporting lines' },
      { key: 'body', face: 'body', weight: 400, tracking: 0, leading: 1.75, transform: 'none', purpose: 'Paragraphs' },
      { key: 'eyebrow', face: 'body', weight: 700, tracking: 0.14, leading: 1, transform: 'uppercase', purpose: 'Labels above headings' },
      { key: 'caption', face: 'body', weight: 400, tracking: 0, leading: 1.5, transform: 'none', purpose: 'Photo captions' },
    ],
  } })
  assert.equal(design.typography.roles.length, 6)
  const eyebrow = design.typography.roles.find(role => role.key === 'eyebrow')
  assert.deepEqual({ ...eyebrow }, { key: 'eyebrow', face: 'body', weight: 700, tracking: 0.14, leading: 1, transform: 'uppercase', purpose: 'Labels above headings' })
  assert.equal(design.typography.kerning, 'none')
})

test('typography rejects values the renderer cannot honour', () => {
  const { parseBrandDesign } = lib()
  const role = { key: 'body', face: 'body', weight: 400, tracking: 0, leading: 1.75, transform: 'none', purpose: '' }
  const withRoles = roles => ({ ...legacy, typography: { kerning: '', faces: { expressive: '', serious: '', body: '' }, roles } })
  assert.throws(() => parseBrandDesign(withRoles([role, { ...role }])), /once/)
  assert.throws(() => parseBrandDesign(withRoles([{ ...role, key: 'hero' }])), /typography role/)
  assert.throws(() => parseBrandDesign(withRoles([{ ...role, weight: 850 }])), /weight/)
  assert.throws(() => parseBrandDesign(withRoles([{ ...role, tracking: 0.5 }])), /tracking/)
  assert.throws(() => parseBrandDesign(withRoles([{ ...role, leading: 3 }])), /leading/)
  assert.throws(() => parseBrandDesign(withRoles([{ ...role, transform: 'lowercase' }])), /capitalisation/)
  assert.throws(() => parseBrandDesign({ ...legacy, typography: { kerning: 'tight' } }), /kerning/)
})

test('programme palettes keep roles, percentages and application instructions', () => {
  const { parseBrandDesign } = lib()
  const design = parseBrandDesign({ ...legacy, palettes: [{
    name: 'Band program', program: 'Bands',
    roles: [
      { key: 'dominant', color: '#1A130F', pct: 55, application: 'Hero and dark panels' },
      { key: 'secondary', color: '#FAF6F0', pct: 25, application: 'Text panels' },
      { key: 'accent', color: '#FF0044', pct: 12, application: 'Calls to action only' },
      { key: 'accent2', color: '#00A8C8', pct: 8, application: 'Labels and wayfinding' },
    ],
  }] })
  const palette = design.palettes[0]
  assert.equal(palette.roles.length, 4)
  assert.deepEqual(Array.from(palette.colors), ['#1A130F', '#FAF6F0', '#FF0044', '#00A8C8'], 'colours follow role order')
  assert.equal(palette.roles[2].pct, 12)
  assert.equal(palette.roles[2].application, 'Calls to action only')
})

test('percentages must total 100 when a distribution is set, and palettes without shares stay valid', () => {
  const { parseBrandDesign } = lib()
  const role = (key, pct) => ({ key, color: '#1A130F', pct, application: '' })
  const palette = roles => [{ name: 'Band program', program: 'Bands', roles }]
  assert.throws(() => parseBrandDesign({ ...legacy, palettes: palette([role('dominant', 60), role('secondary', 30), role('accent', 5)]) }), /add up to 100/)
  assert.equal(parseBrandDesign({ ...legacy, palettes: palette([role('dominant', 60), role('secondary', 40), role('accent', 0)]) }).palettes[0].roles.length, 3)
  assert.equal(parseBrandDesign({ ...legacy, palettes: palette([role('dominant', 0), role('secondary', 0), role('accent', 0)]) }).palettes[0].roles[0].pct, 0)
})

test('palettes saved before colour roles keep their plain colours', () => {
  const { parseBrandDesign } = lib()
  const design = parseBrandDesign({ ...legacy, palettes: [{ name: 'Early years', program: '', colors: ['#AABBCC', '#BBCCDD', '#CCDDEE'] }] })
  assert.deepEqual(Array.from(design.palettes[0].colors), ['#AABBCC', '#BBCCDD', '#CCDDEE'])
  assert.equal(design.palettes[0].roles, undefined)
})

test('colour roles reject bad counts, duplicate keys, bad hex and stray percentages', () => {
  const { parseBrandDesign } = lib()
  const role = (key, extra = {}) => ({ key, color: '#AABBCC', pct: 0, application: '', ...extra })
  const palette = roles => [{ name: 'Band', program: '', roles }]
  assert.throws(() => parseBrandDesign({ ...legacy, palettes: palette([role('dominant'), role('accent')]) }), /between 3 and 5/)
  assert.throws(() => parseBrandDesign({ ...legacy, palettes: palette([role('dominant'), role('dominant'), role('accent')]) }), /once/)
  assert.throws(() => parseBrandDesign({ ...legacy, palettes: palette([role('dominant'), role('accent'), role('accent2', { color: 'red' })]) }), /six-digit/)
  assert.throws(() => parseBrandDesign({ ...legacy, palettes: palette([role('dominant', { pct: 101 }), role('accent'), role('accent2')]) }), /percentage/)
})


test('generation requests receive type roles and colour distributions as guidance', () => {
  const { parseBrandDesign, brandTypographyDirection, brandPaletteDirection } = lib()
  const design = parseBrandDesign({ ...legacy,
    typography: {
      kerning: 'normal',
      faces: { expressive: 'Baloo 2', serious: 'Archivo', body: 'DM Sans' },
      roles: [{ key: 'display', face: 'expressive', weight: 800, tracking: -0.04, leading: 0.9, transform: 'uppercase', purpose: 'Hero headlines' }],
    },
    palettes: [{
      name: 'Band program', program: 'Bands',
      roles: [
        { key: 'dominant', color: '#1A130F', pct: 55, application: 'Hero and dark panels' },
        { key: 'secondary', color: '#FAF6F0', pct: 25, application: 'Text panels' },
        { key: 'accent', color: '#FF0044', pct: 12, application: 'Calls to action only' },
        { key: 'accent2', color: '#00A8C8', pct: 8, application: 'Labels and wayfinding' },
      ],
    }],
  })
  const type = brandTypographyDirection(design)
  assert.match(type, /expressive display Baloo 2; serious display Archivo; body DM Sans; kerning normal/)
  assert.match(type, /display 800, -0.04em tracking, leading 0.9, uppercase \(Hero headlines\)/)
  const palette = brandPaletteDirection(design)
  assert.match(palette, /creative guidance/)
  assert.match(palette, /Band program \(Bands\): dominant #1A130F 55% for Hero and dark panels/)
  assert.match(palette, /accent2 #00A8C8 8% for Labels and wayfinding/)
})

test('a school without saved guidance sends no empty direction text', () => {
  const { parseBrandDesign, brandTypographyDirection, brandPaletteDirection } = lib()
  const design = parseBrandDesign({ ...legacy, palettes: [{ name: 'Legacy', program: '', colors: ['#AABBCC', '#BBCCDD', '#CCDDEE'] }] })
  assert.equal(brandPaletteDirection(design), '')
  assert.match(brandTypographyDirection(design), /Typography: expressive display Baloo 2; body DM Sans\./)
})
