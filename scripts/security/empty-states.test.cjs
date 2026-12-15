/* eslint-disable @typescript-eslint/no-require-imports -- Offline empty-state contracts; no network or database. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const root = path.join(__dirname, '../..')
const skip = /node_modules|\.next|headliner-beta-polish|odeon-beta|beta-source\//
function sources(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (skip.test(full)) continue
    if (entry.isDirectory()) sources(full, found)
    else if (full.endsWith('.tsx')) found.push(full)
  }
  return found
}
const live = [...sources(path.join(root, 'app')), ...sources(path.join(root, 'components'))]

const tokens = {
  colors: { text: '#111111', textSecondary: '#444444', textMuted: '#9CA3AF', border: '#dddddd', borderLight: '#eeeeee',
    surface: '#ffffff', surfaceMuted: '#f5f5f5', background: '#f8f8f8', error: '#cc0000', success: '#008800', link: '#0055cc' },
  radius: { sm: '4px', md: '8px', lg: '12px', xl: '16px', full: '999px' },
  spacing: { xs: '2px', sm: '4px', md: '8px', lg: '16px', xl: '24px', '2xl': '32px', '3xl': '48px', '4xl': '64px' },
  typography: { label: {}, helper: {}, body: {}, bodySmall: {}, h2: {}, sizeBase: 14, sizeSm: 12, sizeXs: 11, weightSemibold: 600, weightBold: 700, fontSans: 'arial' },
  interaction: {},
}

/** Loads these components with their chrome mocked, so the rendered markup is the real thing. */
function loader(overrides) {
  const cache = new Map()
  const resolve = (id, from) => {
    if (id in overrides) return overrides[id]
    if (id.endsWith('.css')) return { default: new Proxy({}, { get: (_, key) => String(key) }) }
    if (id === 'react/jsx-runtime') return require('react/jsx-runtime')
    if (id === 'lucide-react') return new Proxy({}, { get: () => () => React.createElement('svg', { 'data-icon': '' }) })
    if (id === 'next/link') return { default: ({ href, children }) => React.createElement('a', { href }, children) }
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
    }))
    return loaded.exports
  }
  return load
}

function renderTable(props) {
  const load = loader({
    react: React,
    '@/lib/tokens': tokens,
    '@/lib/useMediaQuery': { useIsMobile: () => false },
    './Checkbox': { CheckboxInput: () => null },
    '@/components/ui/ButtonBase': { ButtonBase: () => null },
  })
  const { ResponsiveDataTable } = load(path.join(root, 'components/ui/DataGridTable.tsx'))
  return renderToStaticMarkup(React.createElement(ResponsiveDataTable, props))
}

const columns = [{ id: 'name', header: 'Name', width: '1fr', render: () => null }]

test('every table speaks with the shared empty state, in a status region', () => {
  const html = renderTable({ rows: [], columns, getRowKey: () => '', emptyContent: 'No staff found' })
  assert.match(html, /role="status"/, 'the empty result is announced when a filter leaves nothing')
  assert.match(html, /No staff found/)
  assert.match(html, /font-weight:600/, 'a plain-text empty is the shared title, not bare text')

  const node = renderTable({ rows: [], columns, getRowKey: () => '', emptyContent: React.createElement('p', null, 'Nothing to show') })
  assert.match(node, /Nothing to show/, 'a node empty keeps its own description and action')

  const silent = renderTable({ rows: [], columns, getRowKey: () => '', emptyContent: '' })
  assert.doesNotMatch(silent, /role="status"/, 'an empty string renders no region at all')
  const none = renderTable({ rows: [], columns, getRowKey: () => '', emptyContent: null })
  assert.doesNotMatch(none, /role="status"/, 'a null empty renders no region at all')
})

test('every table empty is the shared component, not a local paragraph', () => {
  const offenders = []
  for (const file of live) {
    const source = fs.readFileSync(file, 'utf8')
    for (const match of source.matchAll(/emptyContent=\{<\s*([A-Za-z]+)/g)) {
      if (match[1] !== 'EmptyState') offenders.push(`${path.relative(root, file)}: <${match[1]}>`)
    }
  }
  assert.deepEqual(offenders, [])
})


test('empty-state titles are labels: sentence case, no trailing full stop', () => {
  const offenders = []
  for (const file of live) {
    const source = fs.readFileSync(file, 'utf8')
    for (const match of source.matchAll(/<EmptyState[^>]*?title="([^"]*)"/g)) {
      if (match[1].trim().endsWith('.')) offenders.push(`${path.relative(root, file)}: ${match[1]}`)
    }
    for (const match of source.matchAll(/emptyContent="([^"]*)"/g)) {
      if (match[1].trim().endsWith('.')) offenders.push(`${path.relative(root, file)}: emptyContent "${match[1]}"`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('small sections use one muted line instead of inventing a second empty treatment', () => {
  const emptyState = fs.readFileSync(path.join(root, 'components/ui/EmptyState.tsx'), 'utf8')
  assert.match(emptyState, /export const emptyTextStyle/)
  for (const index of ['components/ui/index.ts', 'components/academy/ui/index.ts']) {
    assert.match(fs.readFileSync(path.join(root, index), 'utf8'), /EmptyState, emptyTextStyle/, index)
  }
  for (const file of ['components/contacts/LiveContactPanel.tsx', 'components/ui/NotesSection.tsx',
    'components/follow-ups/ContactFollowUps.tsx', 'components/settings/brand/BrandReferencesEditor.tsx',
    'components/funding/FundingContactDetails.tsx', 'components/calendar/AdminDutyCalendar.tsx']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    assert.match(source, /emptyTextStyle/, file)
    assert.doesNotMatch(source, /color: colors\.textSecondary }>No /, `${file} uses the shared muted line`)
  }
})

test('every empty state names its record with one icon', () => {
  const offenders = []
  for (const file of live) {
    if (file.endsWith('components/ui/DataGridTable.tsx')) continue // E3: the title-only table empty
    const source = fs.readFileSync(file, 'utf8')
    for (const match of source.matchAll(/<EmptyState\b[\s\S]*?\/>/g)) {
      if (/\bicon=/.test(match[0])) continue
      const title = (match[0].match(/title=(?:"([^"]*)"|\{([^}]*)\})/) || []).slice(1).filter(Boolean).join(' ').slice(0, 70)
      offenders.push(`${path.relative(root, file)}: ${title}`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('an empty-state icon is decorative, muted and sized by the component', () => {
  const load = loader({ react: React, '@/lib/tokens': tokens })
  const { EmptyState } = load(path.join(root, 'components/ui/EmptyState.tsx'))
  const Icon = ({ size = 24, ...props }) => React.createElement('svg', { width: size, height: size, ...props })
  const page = renderToStaticMarkup(React.createElement(EmptyState, { title: 'No events yet', icon: React.createElement(Icon) }))
  assert.match(page, /aria-hidden="true"/, 'the icon is decorative')
  assert.match(page, /<svg[^>]*width="28"[^>]*height="28"/, 'a page empty sizes its icon at 28px')
  assert.match(page, /#9CA3AF/, 'the icon is muted, not an accent colour')
  const compact = renderToStaticMarkup(React.createElement(EmptyState, { density: 'compact', title: 'No allocations yet', icon: React.createElement(Icon) }))
  assert.match(compact, /<svg[^>]*width="24"[^>]*height="24"/, 'a compact panel sizes its icon at 24px')
})

test('the design page shows every empty-state pattern with the real components', () => {
  const load = loader({ react: React, '@/lib/tokens': tokens })
  const { EmptyStateShowcase } = load(path.join(root, 'components/design-system/EmptyStateShowcase.tsx'))
  const html = renderToStaticMarkup(React.createElement(EmptyStateShowcase))
  for (const pattern of ['E1 · Page empty', 'E2 · Panel empty', 'E3 · Table empty, title',
    'E4 · Table empty, next step', 'E5 · Filtered result', 'E6 · Inline line', 'E7 · Add slot', 'E8 · Not an empty state']) {
    assert.ok(html.includes(pattern), pattern)
  }
  // The examples are the shared components, not pictures of them.
  for (const rendered of ['No funding programs yet', 'Add funding program', 'No allocations yet', 'No contacts found',
    'No enrolments yet', 'No matching contacts', 'Clear filters', 'No follow-up scheduled.', 'No siblings added yet.',
    'Loading templates', 'Content could not be loaded.']) {
    assert.ok(html.includes(rendered), rendered)
  }
  assert.match(html, /role="status"/, 'the table example keeps the announced empty region')
  assert.ok((html.match(/aria-hidden="true"/g) || []).length >= 4, 'the pattern icons are decorative')
  assert.ok(html.includes('Do') && html.includes('Don&#x27;t'), 'the rule is shown beside the patterns')

  const page = fs.readFileSync(path.join(root, 'app/dashboard/design/page.tsx'), 'utf8')
  assert.match(page, /<EmptyStateShowcase \/>/)
  const doc = fs.readFileSync(path.join(root, 'docs/empty-states.md'), 'utf8')
  for (const code of ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8']) assert.match(doc, new RegExp(`\\| \\*\\*${code}\\*\\* \\|`), code)
})

