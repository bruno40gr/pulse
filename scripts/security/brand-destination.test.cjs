/* eslint-disable @typescript-eslint/no-require-imports -- Isolated brand rendering; no network, database, or credentials. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const root = path.join(__dirname, '../..')
const brandPortal = createHarness().load('lib/brand-portal.ts')

const tokens = {
  colors: { text: '#111111', textSecondary: '#444444', textMuted: '#777777', border: '#dddddd', borderLight: '#eeeeee',
    surface: '#ffffff', surfaceMuted: '#f5f5f5', error: '#cc0000', success: '#008800', link: '#0055cc' },
  radius: { md: '8px', lg: '12px', xl: '16px' },
  spacing: { xs: '2px', sm: '4px', md: '8px', lg: '16px', xl: '24px', '3xl': '48px' },
  typography: { h1: {}, h2: {}, label: {}, helper: {}, body: {}, bodySmall: {}, sizeLg: 18, weightSemibold: 600 },
  interaction: {},
}

const wrap = tag => {
  const Wrapped = props => React.createElement(tag, props, props.children)
  Wrapped.displayName = `Mock(${tag})`
  return Wrapped
}
const omit = (props, keys) => Object.fromEntries(Object.entries(props).filter(([key]) => !keys.includes(key) && key !== 'children'))
const Section = props => React.createElement('section', null,
  props.title ? React.createElement('h2', null, props.title) : null, props.actions, props.children)
const Field = props => React.createElement('label', null, props.label, props.children, props.hint)
const Disclosure = props => React.createElement('details', null, React.createElement('summary', null, props.summary), props.children)
const primitives = {
  Button: props => React.createElement('button', omit(props, ['variant', 'size', 'kind', 'loading', 'loadingLabel']), props.children),
  Badge: wrap('span'),
  DenseSectionPanel: Section,
  Disclosure,
  FieldGrid: wrap('div'), Modal: wrap('div'), ModalBody: wrap('div'), ModalFooter: wrap('div'),
  ModalHeader: props => React.createElement('header', null, props.title),
  Input: Field, MultiSelect: Field, Select: Field, Textarea: Field,
  PageContainer: wrap('main'), PageHeader: props => React.createElement('header', null, props.title),
  LoadingSkeleton: props => React.createElement('div', { role: 'status', 'aria-busy': true }, props.label),
}

/** Loads these components with the shared primitives mocked, so the sections themselves are real. */
function render(file, { states = [], overrides = {}, exportName } = {}) {
  let stateIndex = 0
  const cache = new Map()
  const react = { ...React, useState: initial => {
    const position = stateIndex++
    return React.useState(position < states.length ? states[position] : initial)
  } }
  const resolve = (id, from) => {
    if (id in overrides) return overrides[id]
    if (id === 'react') return react
    if (id === 'react/jsx-runtime') return require('react/jsx-runtime')
    if (id === 'next/link') return { default: ({ href, children }) => React.createElement('a', { href }, children) }
    if (id === '@/lib/tokens') return tokens
    if (id === '@/lib/brand-portal') return brandPortal
    if (id === '@/components/settings/BrandWebsiteImport') return { default: () => null, BrandSwatch: ({ name }) => React.createElement('span', null, name) }
    if (id === '@/components/ui') return primitives
    if (id.startsWith('@/components/ui/')) {
      const name = id.slice('@/components/ui/'.length)
      const names = name === 'Modal' ? ['Modal', 'ModalBody', 'ModalFooter', 'ModalHeader'] : [name]
      return Object.fromEntries(names.map(key => [key, primitives[key] || (() => null)]))
    }
    const candidate = id.startsWith('@/') ? path.join(root, id.slice(2)) : path.resolve(path.dirname(from), id)
    for (const suffix of ['', '.ts', '.tsx', '/index.ts']) {
      if (fs.existsSync(candidate + suffix) && fs.statSync(candidate + suffix).isFile()) return load(candidate + suffix)
    }
    throw new Error(`Unexpected dependency: ${id}`)
  }
  const load = resolved => {
    const key = path.resolve(resolved)
    if (cache.has(key)) return cache.get(key).exports
    const loaded = { exports: {} }
    cache.set(key, loaded)
    const code = ts.transpileModule(fs.readFileSync(key, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText
    new vm.Script(code, { filename: key }).runInContext(vm.createContext({
      module: loaded, exports: loaded.exports, require: id => resolve(id, key), process: { env: {} }, console,
      setTimeout, clearTimeout, URL, URLSearchParams,
      fetch: async () => ({ ok: false, json: async () => ({ error: 'Offline' }) }),
    }))
    return loaded.exports
  }
  const entry = load(path.resolve(root, file))
  const Component = exportName ? entry[exportName] : entry.default
  return renderToStaticMarkup(React.createElement(Component))
}

/* ── the payload the Brand page needs ─────────────────────────────────── */

const design = { primaryColor: '#C8102E', secondaryColor: '#17324D', accentColor: '#DCFA38', headingFont: 'Baloo 2',
  bodyFont: 'DM Sans', layoutRules: 'Bold headline, generous space.', voiceExamples: 'Start with the student.',
  extraColors: [], palettes: [], website: '' }
const reference = { tenant_id: HEAD, id: '10000000-0000-0000-0000-000000000005', revision: '10000000-0000-0000-0000-000000000006',
  title: 'Drum showcase poster', formats: ['banner', 'flyer'], notes: 'Bold red headline.',
  observations: 'Neutral ground, red type.', retired: false }
const settingsRow = { tenant_id: HEAD, logo_on_white_url: 'https://cdn.test/logo-on-white.png',
  logo_on_dark_url: 'https://cdn.test/logo-on-dark.png', brand_voice: 'Warm and plain.', brand_markdown: 'Voice guide.',
  brand_source: '', brand_writing_examples: 'Come play with us.' }

function ownerScenario(brandDesign = [{ tenant_id: HEAD, design, revision: reference.revision }]) {
  return { authUser: { id: 'auth' }, fixtures: {
    tenant_memberships: [{ id: 'membership', tenant_id: HEAD, person_id: 'staff', auth_user_id: 'auth', role_id: 'role', status: 'active' }],
    roles: [{ id: 'role', tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
    tenant_brand_design: brandDesign,
    tenant_brand_references: [reference],
    tenant_settings: [settingsRow],
  } }
}

test('the brand portal payload arrives for an owner', async () => {
  const harness = createHarness()
  harness.setScenario(ownerScenario())
  const response = await harness.load('app/api/brand-settings/portal/route.ts').GET(
    new Request(`https://school.test/api/brand-settings/portal?tenant=${HEAD}`))
  assert.equal(response.status, 200)
  const portal = await response.json()
  assert.equal(portal.design.primaryColor, design.primaryColor)
  assert.equal(portal.design.headingFont, design.headingFont)
  assert.equal(portal.revision, reference.revision)
  assert.deepEqual(portal.references.map(row => row.title), [reference.title])

  const brand = await harness.load('app/api/brand-settings/route.ts').GET(
    new Request(`https://school.test/api/brand-settings?tenant=${HEAD}&view=portal`))
  assert.equal(brand.status, 200)
  const identity = await brand.json()
  assert.equal(identity.logo_on_white_url, settingsRow.logo_on_white_url)
  assert.equal(identity.brand_voice, settingsRow.brand_voice)
})

test('a school with no saved design still gets the whole panel, not a failing payload', async () => {
  const harness = createHarness()
  harness.setScenario(ownerScenario([]))
  const response = await harness.load('app/api/brand-settings/portal/route.ts').GET(
    new Request(`https://school.test/api/brand-settings/portal?tenant=${HEAD}`))
  assert.equal(response.status, 200)
  const portal = await response.json()
  for (const key of ['primaryColor', 'secondaryColor', 'accentColor', 'headingFont', 'bodyFont', 'layoutRules', 'voiceExamples']) {
    assert.equal(portal.design[key], brandPortal.emptyBrandDesign[key], key)
  }
  assert.deepEqual(portal.design.extraColors, [])
  assert.deepEqual(portal.design.palettes, [])
})

/* ── the page and its panels ─────────────────────────────────────────── */

const pageOverrides = {
  '@/lib/tenant': { getActiveTenantId: () => HEAD },
  '@/lib/account-context-client': { loadAccountContext: async () => ({ canManageBrand: true, canAccessDesignSystem: false }) },
  '@/components/settings/BrandTab': { BrandTab: ({ tenantId }) => React.createElement('section', { 'data-panel': 'BrandTab' }, tenantId) },
}

test('an owner opens the brand destination on the brand panels, a stranger is told why not', () => {
  const owner = render('app/dashboard/content/brand/page.tsx', { states: [true, false], overrides: pageOverrides })
  assert.match(owner, /data-panel="BrandTab"/)
  assert.ok(owner.includes(HEAD), 'the active school reaches the brand panels')
  const loading = render('app/dashboard/content/brand/page.tsx', { overrides: pageOverrides })
  assert.match(loading, /Loading brand/)
  const stranger = render('app/dashboard/content/brand/page.tsx', { states: [false, false], overrides: pageOverrides })
  assert.match(stranger, /You do not have access to brand settings\./)
  assert.doesNotMatch(stranger, /data-panel="BrandTab"/)
})

/** The book is covered by brand-book.test.cjs; here it reports the data it received. */
const brandBookOverrides = {
  '@/components/settings/brand/BrandBook': {
    BrandBook: props => React.createElement('div', null,
      JSON.stringify(props.data.logos), props.data.writing.voice,
      props.data.references.map(item => item.title).join(' ')),
  },
  '@/components/settings/brand/BrandEditors': { LogosEditor: () => null, ColorsEditor: () => null, PalettesEditor: () => null,
    TypographyEditor: () => null, VisualEditor: () => null, WritingEditor: () => null },
  '@/components/settings/brand/BrandReferencesEditor': { BrandReferencesEditor: () => null },
  '@/components/settings/brand/BrandSourceDialog': { BrandSourceDialog: () => null },
  '@/components/ui/LoadingSkeleton': { LoadingSkeleton: () => React.createElement('div', { role: 'status' }, 'Loading') },
  '@/components/ui/Notice': { Notice: props => React.createElement('div', null, props.title, props.children) },
}

test('the Brand tab passes saved logos, writing and references to the brand book', () => {
  const html = render('components/settings/BrandTab.tsx', {
    exportName: 'BrandTab',
    states: [{ light: settingsRow.logo_on_white_url, dark: '' },
      { voice: settingsRow.brand_voice, text: settingsRow.brand_markdown, source: '', examples: settingsRow.brand_writing_examples },
      { ...design, primaryColor: design.primaryColor }, reference.revision, [reference], false, '', false, '', null, null],
    overrides: brandBookOverrides,
  })
  assert.ok(html.includes(settingsRow.logo_on_white_url), 'saved logo reaches the book')
  assert.ok(html.includes(settingsRow.brand_voice), 'saved voice reaches the book')
  assert.ok(html.includes(reference.title), 'saved reference designs are listed')
  assert.doesNotMatch(html, /could not be loaded/)
})

test('a brand portal that does not arrive says so and keeps the rest of the page', () => {
  const html = render('components/settings/BrandTab.tsx', {
    exportName: 'BrandTab',
    states: [{ light: settingsRow.logo_on_white_url, dark: '' },
      { voice: settingsRow.brand_voice, text: '', source: '', examples: '' },
      { ...design, primaryColor: '' }, null, [], false, '', true, '', null, null],
    overrides: brandBookOverrides,
  })
  assert.match(html, /Visual identity unavailable/)
  assert.match(html, /Logos and writing guidelines are shown from their saved settings/)
  assert.ok(html.includes(settingsRow.logo_on_white_url))
  assert.ok(html.includes(settingsRow.brand_voice))
})


