/* eslint-disable @typescript-eslint/no-require-imports -- Offline shared header contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
function loadBreadcrumbs() {
  const exports = {}
  const file = path.resolve(__dirname, '../../components/ui/Breadcrumbs.tsx')
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(code, { exports, require(id) {
    if (id === './ControlButton') return { ControlButton: 'button' }
    if (id === '@/lib/tokens') return { colors: { text: '#171717' }, spacing: { sm: '8px' }, typography: { h1: { fontSize: '2rem' }, body: { fontFamily: 'var(--font-dm-sans), sans-serif', fontSize: '0.9375rem', fontWeight: 400 } } }
    return require(id)
  } })
  return exports
}

test('page breadcrumbs separate the explicit destination and one full-size current heading', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  let clicked = false
  const page = Breadcrumbs({ variant: 'page', current: 'Image Editor', items: [{ label: 'Studio', onClick: () => { clicked = true } }] })
  const [nav, heading] = page.props.children
  assert.equal(page.props.style.gap, 0)
  assert.equal(nav.props['aria-label'], 'Breadcrumb')
  assert.equal(heading.type, 'h1')
  assert.equal(heading.props.children, 'Image Editor')
  assert.equal(heading.props.style.fontSize, '1.8rem')
  const control = nav.props.children.props.children[0].props.children.flat().filter(Boolean).at(-1)
  control.props.onClick()
  assert.equal(control.props.style.fontFamily, 'var(--font-dm-sans), sans-serif')
  assert.equal(control.props.style.fontSize, '0.9375rem')
  assert.equal(control.props.style.fontWeight, 400)
  assert.equal(control.props.style.color, '#171717')
  assert.equal(clicked, true)
  assert.equal(control.props.children.join(''), 'Back to Studio')
  assert.doesNotMatch(JSON.stringify(page), /Chevron|BackControl/)
})

test('page variant preserves real links, handles roots and infers current page without repeating it', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  const page = Breadcrumbs({ variant: 'page', items: [{ label: 'Studio', href: '/studio' }, { label: 'Image Editor' }] })
  const link = page.props.children[0].props.children.props.children[0].props.children.flat().filter(Boolean).at(-1)
  assert.equal(link.type, 'a')
  assert.equal(link.props.href, '/studio')
  assert.equal(page.props.children[1].props.children, 'Image Editor')
  const root = Breadcrumbs({ variant: 'page', current: 'Studio', items: [] })
  assert.equal(root.props.children[0], false)
  assert.equal(root.props.children[1].props.children, 'Studio')
})

test('single-link limit really limits deep inline trails to one ancestor', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  const page = Breadcrumbs({ maxLinks: 1, current: 'Editor', items: ['A', 'B', 'C'].map(label => ({ label })) })
  assert.equal(page.props.children[0].length, 1)
})

test('full-page multi-parent trail retains parent destinations above the title', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  let selected = ''
  const page = Breadcrumbs({ variant: 'page', current: 'Compose message', items: [
    { label: 'BandOS', href: '/bands' }, { label: 'SunKast', onClick: () => { selected = 'SunKast' } },
  ] })
  const steps = page.props.children[0].props.children.props.children
  assert.equal(steps.length, 2)
  const first = steps[0].props.children.flat().filter(Boolean).at(-1)
  const second = steps[1].props.children.flat().filter(Boolean).at(-1)
  assert.equal(first.props.children.join(''), 'BandOS')
  assert.equal(first.props.href, '/bands')
  assert.equal(second.props.children.join(''), 'SunKast')
  second.props.onClick()
  assert.equal(selected, 'SunKast')
  assert.equal(page.props.children[1].props.children, 'Compose message')
  assert.equal(page.props.children[1].props.style.fontFamily.includes('--breadcrumb-heading-font'), true)
})