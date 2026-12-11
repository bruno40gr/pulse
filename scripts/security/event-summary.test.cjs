/* eslint-disable @typescript-eslint/no-require-imports -- Offline read-only presentation checks. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { createHarness } = require('./synthetic-harness.cjs')
const root = path.resolve(__dirname, '../..')
const helpers = createHarness().load('lib/academy/event-explorer.ts')
const jsx = (type, props) => ({ type, props })
const loaded = { exports: {} }
const source = fs.readFileSync(path.join(root, 'components/events/EventSummary.tsx'), 'utf8')
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
  module: loaded, exports: loaded.exports, Intl,
  require: name => name === 'react/jsx-runtime' ? { jsx, jsxs: jsx }
    : name === '@/lib/academy/event-explorer' ? helpers
      : name === '@/lib/tokens' ? { spacing: {} }
        : new Proxy({}, { get: (_, key) => key }),
})
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)]
const event = { ...helpers.newExplorerEvent('event'), price: '125', deposit: '25', payment: 'Deposit', waiver: 'Policy XYZ\nBring your instrument.',
  questionChoices: ['Authorized pickup person'], activities: [{ id: 'one', name: 'Music', ages: '6–9', capacity: 8, teacher: 'Alex', room: 'Studio', schedule: 'Old schedule' }] }
const render = (change = {}, names = ['Alex']) => loaded.exports.EventSummary({ event: { ...event, ...change }, poster: 'poster', when: 'January 2nd, 2027', instructorNames: names })
const fields = tree => nodes(tree).filter(node => node.type === 'DetailField')
const field = (tree, label) => fields(tree).find(node => node.props.label === label)?.props.value

test('saved summary exposes exact deposit, policy text and selected questions without edit or acceptance controls', () => {
  const tree = render()
  assert.equal(field(tree, 'Price (USD)'), '$125.00')
  assert.equal(field(tree, 'Deposit (USD)'), '$25.00')
  const policy = nodes(tree).find(node => node.type === 'EventPolicyLink')
  assert.equal(policy.props.content, event.waiver)
  assert.equal(policy.props.onChange, undefined)
  assert.equal(policy.props.onAccept, undefined)
  assert.ok(nodes(tree).some(node => node.type === 'FieldValue' && node.props.children === 'Authorized pickup person'))
  assert.ok(!nodes(tree).some(node => ['Input', 'Select', 'Switch', 'Button', 'Textarea'].includes(node.type)))
  assert.equal(field(tree, 'Sign up for'), event.signup)
  assert.equal(field(tree, 'Access'), event.access)
  assert.equal(field(tree, 'Space hold'), '10 minutes')
})

test('free, upfront and empty configurations show applicable values without stale deposit or fabricated amounts', () => {
  const free = render({ price: '0' })
  assert.equal(field(free, 'Price (USD)'), 'Free')
  assert.equal(field(free, 'Deposit (USD)'), undefined)
  assert.equal(field(render({ payment: 'Full payment' }), 'Deposit (USD)'), 'No deposit required')
  assert.equal(field(render({ price: '' }), 'Price (USD)'), 'Not set')
  assert.equal(field(render({ hold: '0' }), 'Space hold'), 'No hold')
  const empty = render({ waiver: '', questionChoices: [] })
  assert.equal(nodes(empty).find(node => node.type === 'EventPolicyLink').props.content, '')
  assert.ok(nodes(empty).some(node => node.props?.children === 'No registration questions selected'))
})

test('session details preserve limits and rooms, use the shared schedule and omit stale instructor assignments', () => {
  const tree = render({}, [])
  assert.equal(field(tree, 'When'), 'January 2nd, 2027')
  assert.equal(field(tree, 'Room'), 'Studio')
  assert.equal(field(tree, 'Instructor'), 'To be assigned')
  assert.equal(field(tree, 'Capacity'), '8 participants')
  assert.equal(field(tree, 'Age range'), '6–9')
  const multi = render({ activities: [{ ...event.activities[0], multipleRooms: true, rooms: ['Studio', 'Hall'] }] })
  assert.equal(field(multi, 'Room'), 'Studio · Hall')
  assert.equal(field(render({ activities: [{ ...event.activities[0], room: '' }] }), 'Room'), 'To be assigned')
})

test('Details and final Review reuse the same read-only composition', () => {
  for (const file of ['EventDetails', 'EventDraftEditor']) {
    assert.match(fs.readFileSync(path.join(root, `components/events/${file}.tsx`), 'utf8'), /<EventSummary/)
  }
})

test('session pricing is derived consistently and long policies remain intact', () => {
  const waiver = 'Policy XYZ\n' + 'Keep this entire saved agreement. '.repeat(100)
  const tree = render({ signup: 'Sessions', start: '2027-01-02', end: '2027-01-03', waiver, paymentMethods: ['Cash', 'Zelle'] })
  assert.equal(field(tree, 'Price per session (USD)'), '$62.50')
  assert.equal(field(tree, 'Payment methods'), 'Cash, Zelle')
  assert.equal(nodes(tree).find(node => node.type === 'EventPolicyLink').props.content, waiver)
  assert.equal(field(render({ paymentMethods: [] }), 'Payment methods'), 'No payment methods enabled')
})

test('sessions share the poster outer panel and the settings use quieter metadata headings', () => {
  const tree = render()
  const posterColumn = nodes(tree).find(node => node.props?.['data-event-poster-column'] === '')
  assert.equal(posterColumn.props.children.type, 'DenseSectionPanel')
  assert.ok(nodes(posterColumn.props.children).some(node => node.props?.['aria-label'] === 'Sessions'))
  const sections = nodes(tree).filter(node => typeof node.type === 'function' && node.type.name === 'MetadataSection')
  assert.deepEqual(sections.map(node => node.props.title), ['Pricing', 'Registration', 'Policies', 'Registration questions'])
  for (const section of sections) {
    const panel = section.type(section.props)
    assert.equal(panel.props.tone, 'muted')
    assert.equal(panel.props.title.props.variant, 'metadata')
  }
})

test('agreement link opens the shared read-only fixed modal and preserves saved text', () => {
  let open = false
  const policyModule = { exports: {} }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root, 'components/events/EventPolicyLink.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { module: policyModule, exports: policyModule.exports, require: name => name === 'react/jsx-runtime' ? { jsx, jsxs: jsx }
    : name === 'react' ? { useState: () => [open, value => { open = value }] }
      : new Proxy({}, { get: (_, key) => key }) })
  const renderLink = content => policyModule.exports.EventPolicyLink({ id: 'policy', content })
  const closed = renderLink(event.waiver)
  assert.equal(nodes(closed).some(node => node.type === 'Modal'), false)
  nodes(closed).find(node => node.type === 'ControlButton').props.onClick()
  const opened = renderLink(event.waiver)
  const modal = nodes(opened).find(node => node.type === 'Modal')
  assert.equal(modal.props.layout, 'fixed')
  const policy = nodes(opened).find(node => node.type === 'ParticipationPolicies')
  assert.equal(policy.props.agreements[0].content, event.waiver)
  assert.equal(policy.props.onAccept, undefined)
  assert.equal(policy.props.onChange, undefined)
  nodes(opened).find(node => node.type === 'ModalHeader').props.onClose()
  assert.equal(nodes(renderLink(event.waiver)).some(node => node.type === 'Modal'), false)
  assert.equal(nodes(renderLink('  ')).some(node => node.type === 'ControlButton'), false)
})
