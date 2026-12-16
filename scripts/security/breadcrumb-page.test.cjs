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
    if (id === '@/lib/tokens') return require('./synthetic-harness.cjs').createHarness().load('lib/tokens.ts')
    return require(id)
  } })
  return exports
}

test('page breadcrumbs include a plain current crumb above one separate full-size heading', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  let clicked = false
  const page = Breadcrumbs({ current: 'Image Editor', items: [{ label: 'Studio', onClick: () => { clicked = true } }] })
  const [nav, heading] = page.props.children
  assert.equal(page.props.style.gap, 0)
  assert.equal(nav.props['aria-label'], 'Breadcrumb')
  assert.equal(heading.type, 'h1')
  assert.equal(heading.props.children, 'Image Editor')
  assert.equal(heading.props.style.fontSize, '1.6rem')
  assert.equal(heading.props.style.fontFamily, 'var(--font-baloo-2), sans-serif')
  assert.equal(heading.props.style.lineHeight, 1.05)
  const control = nav.props.children.props.children[0][0].props.children.flat().filter(Boolean).at(-1)
  control.props.onClick()
  assert.equal(control.props.style.fontFamily, 'var(--font-dm-sans), sans-serif')
  assert.equal(control.props.style.fontSize, '0.875rem')
  assert.equal(control.props.style.fontWeight, 400)
  assert.equal(control.props.style.color, '#6B7280')
  assert.equal(clicked, true)
  assert.equal(control.props.children, 'Studio')
  const current = nav.props.children.props.children[1].props.children[1]
  assert.equal(current.props['aria-current'], 'page')
  assert.equal(current.props.children, 'Image Editor')
  assert.doesNotMatch(JSON.stringify(page), /Chevron|BackControl/)
})

test('page variant preserves real links and roots, repeating the inferred current label separately', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  const page = Breadcrumbs({ variant: 'page', items: [{ label: 'Studio', href: '/studio' }, { label: 'Image Editor' }] })
  const link = page.props.children[0].props.children.props.children[0][0].props.children.flat().filter(Boolean).at(-1)
  assert.equal(link.type, 'a')
  assert.equal(link.props.href, '/studio')
  assert.equal(page.props.children[1].props.children, 'Image Editor')
  const root = Breadcrumbs({ variant: 'page', current: 'Studio', items: [] })
  assert.equal(root.props.children[0], false)
  assert.equal(root.props.children[1].props.children, 'Studio')
  assert.equal(root.props.children[1].props.style.gridRow, 2)
  assert.equal(root.props.style.gridTemplateRows, page.props.style.gridTemplateRows)
  assert.equal(root.props.style.gridTemplateRows, 'minmax(32px, auto) auto')
  const opener = { type: 'button', props: { children: 'Studio' } }
  const interactive = Breadcrumbs({ current: 'Studio', currentContent: opener, items: [] })
  assert.equal(interactive.props.children[1].type, 'h1')
  assert.equal(interactive.props.children[1].props.children, opener)
})

test('page containers reduce ceiling spacing without changing side insets or nesting', () => {
  const exports = {}
  let nested = false
  const file = path.resolve(__dirname, '../../components/ui/PageContainer.tsx')
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(code, { exports, require(id) {
    if (id === 'react') return { createContext: () => ({ Provider: 'Provider' }), useContext: () => nested }
    if (id === '@/lib/tokens') return require('./synthetic-harness.cjs').createHarness().load('lib/tokens.ts')
    return require(id)
  } })
  const root = exports.PageContainer({ children: 'Content' })
  assert.equal(root.props.style.padding, '28px')
  assert.equal(root.props.style.paddingTop, '14px')
  nested = true
  const child = exports.PageContainer({ children: 'Content' })
  assert.equal(child.props.style.padding, 0)
  assert.equal(child.props.style.paddingTop, 0)
  const override = exports.PageContainer({ children: 'Content', style: { paddingTop: 8 } })
  assert.equal(override.props.style.paddingTop, 8)
})

test('single-link limit really limits deep inline trails to one ancestor', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  const page = Breadcrumbs({ variant: 'inline', maxLinks: 1, current: 'Editor', items: ['A', 'B', 'C'].map(label => ({ label })) })
  assert.equal(page.props.children[0].length, 1)
})

test('page trails retain every meaningful ancestor despite a legacy link limit', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  const labels = ['Section', 'Record', 'Members', 'Selected people']
  const page = Breadcrumbs({ current: 'Compose', maxLinks: 1, items: labels.map(label => ({ label, href: `#${label}` })) })
  const [ancestors, current] = page.props.children[0].props.children.props.children
  assert.equal(ancestors.length, 4)
  assert.deepEqual(Array.from(ancestors, row => row.props.children.flat().filter(Boolean).at(-1).props.children), labels)
  assert.equal(current.props.children[1].props.children, 'Compose')
  assert.doesNotMatch(JSON.stringify(page), /Back to|…/)
})

test('full-page multi-parent trail retains parent destinations above the title', () => {
  const { Breadcrumbs } = loadBreadcrumbs()
  let selected = ''
  const page = Breadcrumbs({ variant: 'page', current: 'Compose message', items: [
    { label: 'BandOS', href: '/bands' }, { label: 'SunKast', onClick: () => { selected = 'SunKast' } },
  ] })
  const steps = page.props.children[0].props.children.props.children[0]
  assert.equal(steps.length, 2)
  const first = steps[0].props.children.flat().filter(Boolean).at(-1)
  const second = steps[1].props.children.flat().filter(Boolean).at(-1)
  assert.equal(first.props.children, 'BandOS')
  assert.equal(first.props.href, '/bands')
  assert.equal(second.props.children, 'SunKast')
  second.props.onClick()
  assert.equal(selected, 'SunKast')
  assert.equal(page.props.children[1].props.children, 'Compose message')
  assert.equal(page.props.children[1].props.style.fontFamily, 'var(--font-baloo-2), sans-serif')
})

test('PageHeader delegates existing trails to the page default and preserves actions and callbacks', () => {
  const exports = {}
  const file = path.resolve(__dirname, '../../components/ui/PageHeader.tsx')
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(code, { exports, require(id) {
    if (id === './Breadcrumbs') return { Breadcrumbs: 'Breadcrumbs' }
    if (id === './BackControl') return { BackControl: 'BackControl' }
    if (id === '@/lib/tokens') return require('./synthetic-harness.cjs').createHarness().load('lib/tokens.ts')
    return require(id)
  } })
  const action = { type: 'button', props: { children: 'Save' } }
  const onBack = () => {}
  const items = [{ label: 'Studio', onClick: onBack }]
  const header = exports.PageHeader({ title: 'Editor', breadcrumbs: items, right: action })
  const trail = header.props.children[0].props.children[0]
  assert.equal(trail.props.variant, 'page')
  assert.equal(trail.props.items, items)
  assert.equal(trail.props.items[0].onClick, onBack)
  assert.equal(header.props.children[1].props.children, action)
  const root = exports.PageHeader({ title: 'Studio' })
  const heading = root.props.children[0].props.children[1].props.children[0]
  assert.equal(heading.props.style.fontFamily, 'var(--font-baloo-2), sans-serif')
  assert.equal(heading.props.style.lineHeight, 1.05)
  assert.equal(heading.props.style.fontSize, '1.6rem')
  assert.equal(root.props.style.paddingTop, 32)
  const rootWithActions = exports.PageHeader({ title: 'Studio', right: action })
  assert.equal(rootWithActions.props.style.paddingTop, 32)
  const inlineRoot = exports.PageHeader({ title: 'Studio', breadcrumbVariant: 'inline' })
  assert.equal(inlineRoot.props.style.paddingTop, 0)
  const opener = { type: 'button', props: { children: 'Alex Example' } }
  const interactive = exports.PageHeader({ title: 'Alex Example', titleContent: opener, breadcrumbs: items })
  assert.equal(interactive.props.children[0].props.children[0].props.currentContent, opener)
  const interactiveRoot = exports.PageHeader({ title: 'Alex Example', titleContent: opener })
  assert.equal(interactiveRoot.props.children[0].props.children[1].props.children[0].props.children, opener)
})