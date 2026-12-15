/* eslint-disable @typescript-eslint/no-require-imports -- Isolated brand-book rendering; no network or database. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const root = path.join(__dirname, '../..')

const tokens = {
  colors: { text: '#1A1A1A', textSecondary: '#6B7280', textMuted: '#9CA3AF', border: '#E5E7EB', borderLight: '#F3F4F6',
    surface: '#FFFFFF', surfaceMuted: '#f6f8f8', background: '#fbfdfc', error: '#DC2626', success: '#16A34A',
    link: '#2563EB', espresso: '#1A130F', teal: '#00A8C8' },
  radius: { sm: '4px', md: '8px', lg: '12px', xl: '16px', full: '999px' },
  spacing: { xs: '2px', sm: '4px', md: '8px', lg: '16px', xl: '24px', '2xl': '32px', '3xl': '48px', '4xl': '64px' },
  typography: { label: {}, helper: {}, body: {}, bodySmall: {}, h1: {}, h2: {}, size15: '0.9375rem', sizeBase: '0.875rem',
    sizeSm: '0.75rem', sizeMd: '0.9375rem', sizeLg: '1.125rem', size3xl: '2rem', weightSemibold: 600, weightBold: 700,
    fontSans: 'arial', fontDisplay: 'baloo', fontMono: 'monospace' },
  interaction: {}, shadows: { panel: 'none' },
}

function loader() {
  const cache = new Map()
  const overrides = {
    react: React,
    '@/lib/tokens': tokens,
    '@/lib/useMediaQuery': { useMediaQuery: () => false, useIsMobile: () => false },
  }
  const resolve = (id, from) => {
    if (id in overrides) return overrides[id]
    if (id.endsWith('.css')) return { default: new Proxy({}, { get: (_, key) => String(key) }) }
    if (id === 'react/jsx-runtime') return require('react/jsx-runtime')
    if (id === 'lucide-react') return new Proxy({}, { get: () => () => React.createElement('svg', { 'data-icon': '' }) })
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
      setTimeout, clearTimeout, URL, URLSearchParams, navigator: { clipboard: { writeText: async () => {} } },
    }))
    return loaded.exports
  }
  return load
}

const design = (over = {}) => ({
  primaryColor: '#E20234', secondaryColor: '#FBF4EB', accentColor: '#1E120E',
  headingFont: 'Baloo 2', bodyFont: 'DM Sans',
  layoutRules: '## Composition\n\nThe headline leads.\n\n- Keep margins generous\n- Photography is warm and candid\n',
  voiceExamples: '', extraColors: [{ name: 'Gold', hex: '#D4AF37' }],
  palettes: [
    { name: 'Early Childhood', program: 'Little Rockers', colors: ['#E20234', '#FBF4EB', '#1E120E', '#D4AF37'] },
    { name: 'Band Program', program: 'Bands', colors: ['#111111', '#222222', '#333333'] },
  ],
  website: '', ...over,
})

const writing = (over = {}) => ({
  voice: '## Voice\n\nWarm, plain and **human**.\n',
  text: '# Editorial\n\nWe say “you”.\n\n- No jargon\n- Short sentences\n',
  source: '', examples: '', ...over,
})

const data = (over = {}) => ({
  logos: { light: 'https://cdn.test/logo-light.png', dark: 'https://cdn.test/logo-dark.png' },
  design: design(), writing: writing(), references: [],
  ...over,
})

const renderBook = over => {
  const load = loader()
  const { BrandBook } = load(path.join(root, 'components/settings/brand/BrandBook.tsx'))
  return renderToStaticMarkup(React.createElement(BrandBook, {
    tenant: '00000000-0000-0000-0000-000000000001', data: data(over), onEdit: () => {},
  }))
}

test('markdown renders as content, never as raw source markers', () => {
  const { parseMarkdown, excerptMarkdown, markdownPlainText } = loader()(path.join(root, 'lib/markdown.ts'))
  const blocks = parseMarkdown('# Title\n\nA **bold** line with *emphasis* and [a link](https://example.test).\n\n- One\n- Two\n\n1. First\n')
  assert.deepEqual(Array.from(blocks, block => block.type), ['heading', 'paragraph', 'list', 'list'])
  assert.ok(blocks[1].inline.some(node => node.type === 'strong' && node.text === 'bold'))
  assert.ok(blocks[1].inline.some(node => node.type === 'link' && node.href === 'https://example.test'))
  assert.equal(blocks[2].ordered, false)
  assert.equal(blocks[3].ordered, true)
  assert.equal(markdownPlainText('# A\n\nB'), 'A B')
  assert.equal(excerptMarkdown('# One\n\n' + 'word '.repeat(300), 100).truncated, true)

  const { Markdown } = loader()(path.join(root, 'components/ui/Markdown.tsx'))
  const html = renderToStaticMarkup(React.createElement(Markdown, { text: '# Voice\n\n- Plain **language**\n' }))
  assert.ok(html.includes('Voice') && html.includes('Plain') && html.includes('language'))
  for (const marker of ['# Voice', '**', '- Plain']) assert.ok(!html.includes(marker), marker)
})

test('writing examples become the Instead-of / We-say comparison when saved that way', () => {
  const { writingExamples } = loader()(path.join(root, 'lib/brand-book.ts'))
  const parsed = writingExamples('Enrolment is now available. | Come make music with us.\nPrior experience is not required. | New to music? Start here.\nWe never say “utilise”.')
  assert.deepEqual(Array.from(parsed.comparisons, row => row.say), ['Come make music with us.', 'New to music? Start here.'])
  assert.deepEqual(Array.from(parsed.examples), ['We never say “utilise”.'])
})

test('source rows use only stored provenance', () => {
  const { githubSource, writingSourceRow, visualSourceRow } = loader()(path.join(root, 'lib/brand-book.ts'))
  assert.equal(githubSource('https://github.com/headliner/brand/blob/main/voice.md').name, 'voice.md')
  assert.equal(writingSourceRow('https://github.com/headliner/brand/blob/main/voice.md').kind, 'GitHub')
  assert.equal(writingSourceRow('voice-guide.md').kind, 'Uploaded document')
  assert.equal(writingSourceRow('Pasted text').kind, 'Pasted')
  assert.equal(writingSourceRow('https://headliner.example/voice').kind, 'Website')
  assert.equal(writingSourceRow(''), null)
  assert.equal(visualSourceRow({ website: 'https://headliner.example' }).name, 'headliner.example')
})


test('a configured school reads as a brand book, not a form', () => {
  const html = renderBook({ references: [{ id: 'r1', revision: 'v1', title: 'Gig poster', formats: ['banner'], notes: '', observations: '', retired: false }] })
  for (const heading of ['Logos', 'Brand colors', 'Color palettes', 'Typography', 'Visual guidelines',
    'Writing guidelines', 'Voice and tone', 'Editorial guidelines', 'Writing examples', 'Source documents', 'Reference designs']) {
    assert.ok(html.includes(heading), heading)
  }
  for (const value of ['#E20234', '#FBF4EB', '#1E120E', 'Primary', 'Secondary', 'Accent', 'Gold',
    'Early Childhood', 'Band Program', 'JOIN THE BAND', 'Expressive display · Baloo 2', 'Body · DM Sans',
    'The headline leads.', 'Warm, plain', 'Gig poster', 'Active']) assert.ok(html.includes(value), value)
  assert.ok(html.includes('<strong'), 'saved emphasis renders as emphasis')
  for (const raw of ['## Composition', '**human**', '# Editorial']) assert.ok(!html.includes(raw), raw)
  // The book never shows the old configuration forms or the AI action.
  for (const gone of ['Save guidelines', 'Voice guidance', 'Source material', 'Generate writing guidelines', 'Analyze with OpenAI']) {
    assert.ok(!html.includes(gone), gone)
  }
})

test('an unconfigured school sees honest empty states with the next step', () => {
  const html = renderBook({
    logos: { light: '', dark: '' },
    design: design({ primaryColor: '', secondaryColor: '', accentColor: '', headingFont: '', bodyFont: '',
      layoutRules: '', extraColors: [], palettes: [] }),
    writing: writing({ voice: '', text: '', examples: '' }),
  })
  for (const empty of ['Not added', 'No brand colors yet', 'Add color', 'No color palettes yet', 'Add palette',
    'No typography yet', 'Set typography', 'No visual guidelines yet', 'Add guidelines',
    'No voice and tone yet', 'No editorial guidelines yet', 'No writing examples yet',
    'No source documents yet', 'No reference designs yet']) assert.ok(html.includes(empty), empty)
  for (const invented of ['#E20234', 'JOIN THE BAND', 'Baloo 2', 'Early Childhood']) assert.ok(!html.includes(invented), invented)
})

test('a partially configured school keeps its logos and writing visible', () => {
  const html = renderBook({
    logos: { light: 'https://cdn.test/logo-light.png', dark: '' },
    design: design({ primaryColor: '', secondaryColor: '', accentColor: '', headingFont: '', bodyFont: '',
      layoutRules: '', extraColors: [], palettes: [] }),
    writing: writing({ source: 'https://github.com/headliner/brand/blob/main/voice.md' }),
  })
  assert.ok(html.includes('https://cdn.test/logo-light.png'))
  assert.ok(html.includes('Not added'), 'the missing dark logo is stated, not invented')
  assert.ok(html.includes('Warm, plain'), 'saved writing stays visible without a visual identity')
  assert.ok(html.includes('voice.md') && html.includes('GitHub · headliner/brand/voice.md'))
  assert.ok(html.includes('No brand colors yet'))
})

test('a second school renders its own identity, not Headliner’s', () => {
  const html = renderBook({
    design: design({ primaryColor: '#0057B8', secondaryColor: '#FFFFFF', accentColor: '#111111',
      headingFont: 'Georgia', bodyFont: 'Arial', palettes: [{ name: 'Concert Band', program: 'Ensembles', colors: ['#0057B8', '#FFFFFF', '#111111'] }] }),
  })
  for (const value of ['#0057B8', 'Concert Band', 'Expressive display · Georgia', 'Body · Arial']) assert.ok(html.includes(value), value)
  for (const foreign of ['#E20234', 'Baloo 2', 'Early Childhood']) assert.ok(!html.includes(foreign), foreign)
})

test('long guidance is excerpted with a way to read all of it', () => {
  const html = renderBook({ writing: writing({ text: '# Guide\n\n' + 'A long editorial instruction. '.repeat(60) }) })
  assert.ok(html.includes('View full guidelines'))
})

test('saved comparisons render as Instead of / We say', () => {
  const html = renderBook({ writing: writing({ examples: 'Enrolment is now available. | Come make music with us.\nWe never say utilise.' }) })
  assert.ok(html.includes('Instead of') && html.includes('We say'))
  assert.ok(html.includes('Come make music with us.') && html.includes('Enrolment is now available.'))
  assert.ok(html.includes('We never say utilise.'))
})


test('typography shows both display faces and the saved roles', () => {
  const html = renderBook({ design: design({ typography: {
    kerning: 'normal',
    faces: { expressive: 'Baloo 2', serious: 'Archivo', body: 'DM Sans' },
    roles: [
      { key: 'display', face: 'expressive', weight: 800, tracking: -0.04, leading: 0.9, transform: 'uppercase', purpose: 'Hero headlines' },
      { key: 'eyebrow', face: 'body', weight: 700, tracking: 0.14, leading: 1, transform: 'uppercase', purpose: 'Labels' },
    ],
  } }) })
  assert.ok(html.includes('Expressive display · Baloo 2'))
  assert.ok(html.includes('Serious display · Archivo'), 'the serious face is shown separately')
  assert.ok(html.includes('Body · DM Sans'))
  assert.ok(html.includes('Display · Hero headlines') && html.includes('Eyebrow · Labels'))
  assert.ok(html.includes('letter-spacing:-0.04em'))
  assert.ok(html.includes('text-transform:uppercase'))
  assert.ok(html.includes('Kerning · Normal'))
})

test('palette shares and colour roles are shown, including a distribution that does not add up', () => {
  const roles = [
    { key: 'dominant', color: '#1A130F', pct: 55, application: 'Hero and dark panels' },
    { key: 'secondary', color: '#FAF6F0', pct: 25, application: 'Text panels' },
    { key: 'accent', color: '#FF0044', pct: 12, application: 'Calls to action only' },
    { key: 'accent2', color: '#00A8C8', pct: 8, application: 'Labels and wayfinding' },
  ]
  const html = renderBook({ design: design({ palettes: [{ name: 'Band program', program: 'Bands', colors: roles.map(role => role.color), roles }] }) })
  for (const value of ['Band program', 'Dominant', '55%', 'Hero and dark panels', 'Calls to action only', 'Labels and wayfinding']) {
    assert.ok(html.includes(value), value)
  }
  assert.ok(html.includes('flex:55 1 0'), 'the strip follows the saved shares')
  assert.ok(!html.includes('not 100%'))
  const incomplete = renderBook({ design: design({ palettes: [{ name: 'Partial', program: '', colors: roles.map(role => role.color), roles: roles.map(role => ({ ...role, pct: 10 })) }] }) })
  assert.ok(incomplete.includes('Shares total 40%, not 100%'))
})
