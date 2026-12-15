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

/** Renders the real table with its chrome mocked, so the empty region itself is real. */
function renderTable(props) {
  const cache = new Map()
  const overrides = {
    react: React,
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@/lib/tokens': tokens,
    '@/lib/useMediaQuery': { useIsMobile: () => false },
    './Checkbox': { CheckboxInput: () => null },
    '@/components/ui/ButtonBase': { ButtonBase: () => null },
    './DataGridTable.module.css': {},
  }
  const resolve = (id, from) => {
    if (id in overrides) return overrides[id]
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
  assert.doesNotMatch(silent, /role="status"[\s\S]*?No /, 'an empty string renders no message')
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
    'components/follow-ups/ContactFollowUps.tsx', 'components/settings/BrandPortalPanels.tsx',
    'components/funding/FundingContactDetails.tsx', 'components/calendar/AdminDutyCalendar.tsx']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    assert.match(source, /emptyTextStyle/, file)
    assert.doesNotMatch(source, /color: colors\.textSecondary }>No /, `${file} uses the shared muted line`)
  }
})
