/* eslint-disable @typescript-eslint/no-require-imports -- Offline component interaction harness. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')

function component(file, fetch) {
  const values = []
  let cursor = 0
  const loaded = { exports: {} }
  const jsx = (type, props) => ({ type, props })
  const dependencies = {
    react: { useId: () => 'test-radio', useState: initial => {
      const index = cursor++
      if (!(index in values)) values[index] = initial
      return [values[index], next => { values[index] = typeof next === 'function' ? next(values[index]) : next }]
    } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/lib/tokens': { spacing: { md: 12, lg: 16 }, colors: {}, interaction: {}, typography: { label: {}, sizeSm: 13 } },
    '@/lib/tenant': { getActiveTenantId: () => 'test-tenant' },
  }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  vm.runInNewContext(code, { module: loaded, exports: loaded.exports, fetch, Set, require: name => dependencies[name] || new Proxy({}, { get: (_, key) => key }) })
  return props => { cursor = 0; return Object.values(loaded.exports)[0](props) }
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...[tree.props?.children, tree.props?.studentPicker].flat(Infinity).flatMap(nodes)]
}
const find = (tree, type) => nodes(tree).find(node => node.type === type)
const people = [{ id: 'a', name: 'Ada', detail: 'ada@example.test' }, { id: 'b', name: 'Bo', disabled: true }, { id: 'c', name: 'Cy', group: 'Seeking a band' }]
const base = { options: people, selectedIds: [], mode: 'existing', draft: { firstName: '', lastName: '', email: '', phone: '', birthday: '' }, onSelectionChange() {}, onModeChange() {}, onDraftChange() {} }

test('contact shows relationship underneath; Details stays at two words without exposing search metadata', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  const person = { id: 'parent', name: 'Sam Kim', relationship: 'Parent', status: 'Already added to family', statusReason: 'Already linked to this family', searchText: 'sam@example.invalid 5551234567' }
  let tree = render({ ...base, options: [person] })
  const table = find(tree, 'ResponsiveDataTable')
  assert.deepEqual(Array.from(table.props.columns, column => column.header), ['Select', 'Contact', 'Details'])
  const contact = table.props.columns[1].render(person)
  assert.equal(find(contact, 'PersonName').props.children, 'Sam Kim')
  assert.ok(nodes(contact).some(node => node.props?.children === 'Parent'))
  const details = table.props.columns[2].render(person)
  assert.equal(details.props.children, 'Already added')
  assert.equal(details.props.title, person.statusReason)
  assert.equal(table.props.columns[2].render({ ...person, status: undefined, disabled: true }).props.children, 'Unavailable')
  find(tree, 'Input').props.onChange({ target: { value: '5551234567' } })
  tree = render({ ...base, options: [person] })
  assert.equal(find(tree, 'ResponsiveDataTable').props.rows.length, 1)
  find(tree, 'Input').props.onChange({ target: { value: 'sam@' } })
  assert.equal(find(render({ ...base, options: [person] }), 'ResponsiveDataTable').props.rows.length, 1)
})

test('loading and failure never masquerade as an empty contact list; region remains bounded', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  const loading = render({ ...base, state: 'loading' })
  assert.equal(find(loading, 'ResponsiveDataTable'), undefined)
  const region = nodes(loading).find(node => node.props?.role === 'region')
  assert.equal(region.props['aria-busy'], true)
  assert.equal(region.props.style.overflow, 'auto')
  assert.match(region.props.style.maxHeight, /clamp/)
  assert.equal(region.props.style.height, undefined, 'short results must not reserve a fixed blank area')
  assert.equal(find(render(base), 'ResponsiveDataTable').props.stickyHeaderOffset, 0)
  const failed = render({ ...base, state: 'error', error: 'Network unavailable' })
  assert.equal(find(failed, 'Notice').props.children, 'Network unavailable')
  assert.equal(find(failed, 'ResponsiveDataTable'), undefined)
})

test('single-selection events use radios and cannot select an already registered person', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  let selected
  const table = find(render({ ...base, onSelectionChange: ids => { selected = ids } }), 'ResponsiveDataTable')
  assert.equal(table.props.selection, undefined)
  const radio = table.props.columns[0].render(people[0])
  assert.equal(radio.props.type, 'radio')
  radio.props.onChange()
  assert.deepEqual(Array.from(selected), ['a'])
  assert.equal(table.props.columns[0].render(people[1]).props.disabled, true)
})

test('existing-only relationship selection keeps searchable results without offering creation', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  let selected
  const props = { ...base, existingOnly: true, mode: 'new', onSelectionChange: ids => { selected = ids } }
  let tree = render(props)
  assert.equal(find(tree, 'RadioOptionGroup'), undefined)
  assert.equal(find(tree, 'ContactDetailsFields'), undefined)
  find(tree, 'Input').props.onChange({ target: { value: 'ADA@' } })
  tree = render(props)
  const table = find(tree, 'ResponsiveDataTable')
  assert.deepEqual(Array.from(table.props.rows, person => person.id), ['a'])
  table.props.columns[0].render(people[0]).props.onChange()
  assert.deepEqual(Array.from(selected), ['a'])
})

test('family selection reuses the event picker and searches the directory on the server', () => {
  const source = fs.readFileSync(path.join(root, 'components/contacts/LiveFamilyManagement.tsx'), 'utf8')
  assert.equal((source.match(/<ParticipantPicker/g) || []).length, 2)
  assert.match(source, /label="Students to add"/)
  assert.doesNotMatch(source, /selectedStudent|Choose dependent|label="Dependents"/)
  assert.match(source, /kind: managerMode === 'new' \? 'manager-create' : 'manager-link'/)
  assert.match(source, /label="Account holders"/)
  assert.match(source, /linkedIds\.map/)
  assert.match(source, /disabled: members\.some\(member => member\.id === person\.id\)/)
  assert.match(source, /kind: 'link-child', accountId: currentAccountId, personId: existingStudent/)
  assert.match(source, /birthday: ''/)
  // Opening a family no longer downloads the roster, and neither picker ships it.
  assert.doesNotMatch(source, /\/api\/contacts\?/)
  assert.equal((source.match(/serverSearch/g) || []).length >= 2, true)
  assert.match(source, /\/api\/contacts\/search\?/)
})

test('multi-selection respects disabled contacts and select-all only affects filtered matches', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  let selected
  const props = { ...base, multiple: true, selectedIds: ['c'], onSelectionChange: ids => { selected = ids } }
  let tree = render(props)
  find(tree, 'Input').props.onChange({ target: { value: 'ada@' } })
  tree = render(props)
  const table = find(tree, 'ResponsiveDataTable')
  assert.equal(table.props.rows.length, 1)
  table.props.selection.onToggleAll()
  assert.deepEqual(Array.from(selected), ['c', 'a'])
  assert.equal(table.props.selection.isSelectable(people[1]), false)
  table.props.selection.onToggle(people[1])
  assert.deepEqual(Array.from(selected), ['c', 'a'])
})

test('new-contact fields are inline and do not discard selected contacts', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  let draft
  const tree = render({ ...base, mode: 'new', selectedIds: ['a'], onDraftChange: value => { draft = value }, onCreate() {} })
  assert.equal(find(tree, 'Modal'), undefined)
  assert.equal(find(tree, 'ResponsiveDataTable'), undefined)
  const fields = find(tree, 'ContactDetailsFields')
  fields.props.onChange('firstName', 'New')
  assert.equal(draft.firstName, 'New')
  assert.equal(find(tree, 'RadioOptionGroup').props.layout, undefined)
  assert.equal(find(tree, 'Button').props.disabled, true)
})

test('existing and new modes share heading spacing; student wording is explicitly scoped', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  for (const mode of ['existing', 'new']) {
    const tree = render({ ...base, mode })
    const section = nodes(tree).find(node => node.props?.style?.paddingTop === 16)
    assert.equal(section.props.style.paddingTop, 16)
    assert.equal(section.props.style.gap, 12)
    // Searching is a field label; only the new-contact form keeps a section heading.
    if (mode === 'existing') {
      assert.equal(nodes(tree).some(node => node.props?.children === 'Search contacts' && node.type === 'span'), true)
      assert.equal(find(tree, 'SectionTitle'), undefined)
    } else {
      assert.equal(find(tree, 'SectionTitle').props.children, 'Contact details')
    }
  }
  assert.equal(find(render({ ...base, mode: 'new' }), 'SectionTitle').props.children, 'Contact details')
  assert.equal(find(render({ ...base, mode: 'new', newPersonHeading: 'Add student' }), 'SectionTitle').props.children, 'Add student')
  const band = component('components/bands/BandStudentPicker.tsx')
  const props = { ...base, state: 'ready', onCreated() {} }
  // The classes switch only appears once someone has been added.
  assert.equal(find(band(props), 'ParticipantPicker').props.onContactIsStudentChange, undefined)
  const withPerson = { ...props, selectedIds: ['person-1'] }
  let picker = find(band(withPerson), 'ParticipantPicker')
  assert.equal(picker.props.newPersonHeading, 'Add student')
  picker.props.onContactIsStudentChange(false)
  picker = find(band(withPerson), 'ParticipantPicker')
  assert.equal(picker.props.newPersonHeading, 'Contact details')
  assert.equal(find(picker.props.studentPicker, 'ParticipantPicker').props.newPersonHeading, 'Add student')
})

test('production new-contact adapter retains errors inline and selects canonical API identity', async () => {
  let fail = true
  const calls = []
  const render = component('components/bands/BandStudentPicker.tsx', async (url, request) => {
    calls.push({ url, body: JSON.parse(request.body) })
    return { ok: !fail, json: async () => fail ? { error: 'Contact already exists' } : { person: { id: 'canonical-person', name: 'New Student' } } }
  })
  let created
  const props = { ...base, state: 'ready', onCreated: person => { created = person } }
  // The adapter now composes the picker with the "Classes are for this person" switch, so the
  // picker is found in the tree rather than assumed to be the root element.
  const picker = (node = render(props)) => {
    if (!node || typeof node !== 'object') return null
    const nodeProps = node.props || {}
    if (typeof nodeProps.onModeChange === 'function' && typeof nodeProps.onCreate === 'function') return node
    for (const child of (Array.isArray(nodeProps.children) ? nodeProps.children : [nodeProps.children])) {
      const found = picker(child)
      if (found) return found
    }
    return null
  }
  let tree = picker()
  tree.props.onModeChange('new')
  tree.props.onDraftChange({ firstName: 'New', lastName: 'Student', email: 'new@example.test', phone: '5551234567', birthday: '2012-03-04' })
  tree = picker()
  await tree.props.onCreate()
  // onCreate is a click callback: flush the async request chain.
  await new Promise(resolve => setImmediate(resolve))
  tree = picker()
  assert.equal(tree.props.error, 'Contact already exists')
  assert.equal(tree.props.mode, 'new')
  assert.equal(created, undefined)
  fail = false
  tree.props.onCreate()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(created.id, 'canonical-person')
  assert.equal(picker().props.mode, 'existing')
  assert.equal(calls[1].body.tenant_id, 'test-tenant')
  assert.equal(calls[1].body.last_name, 'Student')
  assert.equal(calls[1].body.phone, '5551234567')
  assert.equal(calls[1].body.date_of_birth, '2012-03-04')
})

test('a contact added for a child enrols the student, never the contact', async () => {
  const calls = []
  const render = component('components/bands/BandStudentPicker.tsx', async (url, request) => {
    calls.push({ url, body: JSON.parse(request.body) })
    return { ok: true, json: async () => ({ person: { id: `person-${calls.length}`, name: `Person ${calls.length}` } }) }
  })
  const created = []
  const props = { ...base, selectedIds: ['person-1'], state: 'ready', onCreated: person => created.push(person) }
  const pickers = tree => nodes(tree).filter(node => typeof node.props?.onCreate === 'function' && typeof node.props?.onModeChange === 'function')
  let tree = render(props)
  pickers(tree)[0].props.onContactIsStudentChange(false)
  tree = render(props)
  pickers(tree)[0].props.onModeChange('new')
  pickers(tree)[0].props.onDraftChange({ firstName: 'Lorena', lastName: 'Rudha', email: 'l@example.test', phone: '5550001111', birthday: '' })
  tree = render(props)
  await pickers(tree)[0].props.onCreate()
  await new Promise(resolve => setImmediate(resolve))
  // The guardian is recorded as a contact only: the band must not gain a parent as a member.
  assert.equal(created.length, 0)
  assert.equal(calls[0].body.last_name, 'Rudha')
  assert.equal(calls[0].body.as_student, false)
  tree = render(props)
  const student = pickers(tree)[1]
  assert.ok(student, 'a student picker appears once the contact is a guardian')
  student.props.onModeChange('new')
  student.props.onDraftChange({ firstName: 'Mia', lastName: 'Rudha', email: '', phone: '', birthday: '2015-05-06' })
  tree = render(props)
  await pickers(tree)[1].props.onCreate()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(created.length, 1)
  assert.equal(created[0].id, 'person-2')
  assert.equal(calls[1].body.first_name, 'Mia')
  assert.equal(calls[1].body.as_student, true)
})

test('shared picker owns the self/student switch and matches search and contact headings', () => {
  const render = component('components/contacts/ParticipantPicker.tsx')
  let self
  const props = { ...base, searchLabel: 'Search students', contactIsStudent: true, onContactIsStudentChange: value => { self = value }, studentPicker: { type: 'SeparateStudent', props: {} } }
  const tree = render(props)
  assert.equal(nodes(tree).some(node => node.props?.children === 'Search students' && node.type === 'span'), true)
  assert.equal(find(tree, 'Input').props['aria-label'], 'Search students')
  assert.equal(find(tree, 'Switch').props.label, 'Classes are for this person')
  find(tree, 'Switch').props.onChange({ target: { checked: false } })
  assert.equal(self, false)
  assert.equal(find(tree, 'SeparateStudent'), undefined)
  assert.ok(find(render({ ...props, contactIsStudent: false }), 'SeparateStudent'))
  assert.equal(find(render({ ...props, existingOnly: true }), 'Switch'), undefined)
  assert.equal(find(render({ ...props, mode: 'new' }), 'SectionTitle').props.as, 'h2')
  assert.equal(find(render({ ...props, disabled: true }), 'Switch').props.disabled, true)
})

test('band self/student toggles restore separate student selections and drafts', () => {
  const render = component('components/bands/BandStudentPicker.tsx')
  let selected = ['a']
  const props = () => ({ ...base, state: 'ready', selectedIds: selected, onSelectionChange: ids => { selected = Array.from(ids) }, onCreated() {} })
  let picker = find(render(props()), 'ParticipantPicker')
  picker.props.onContactIsStudentChange(false)
  picker = find(render(props()), 'ParticipantPicker')
  const student = find(picker.props.studentPicker, 'ParticipantPicker')
  student.props.onSelectionChange(['c'])
  student.props.onDraftChange({ ...base.draft, firstName: 'Child' })
  picker = find(render(props()), 'ParticipantPicker')
  picker.props.onContactIsStudentChange(true)
  assert.deepEqual(selected, ['a'])
  find(render(props()), 'ParticipantPicker').props.onContactIsStudentChange(false)
  picker = find(render(props()), 'ParticipantPicker')
  assert.deepEqual(selected, ['c'])
  assert.equal(find(picker.props.studentPicker, 'ParticipantPicker').props.draft.firstName, 'Child')
})

test('shared contact details preserve the reference field order, types and changes', () => {
  const render = component('components/contacts/ContactDetailsFields.tsx')
  const changes = []
  const inputs = nodes(render({ value: base.draft, disabled: true, onChange: (...args) => changes.push(args) })).filter(node => node.type === 'Input')
  assert.deepEqual(inputs.map(node => node.props.label), ['First name', 'Last name', 'Email', 'Phone', 'Birthday'])
  assert.deepEqual(inputs.map(node => node.props.type), [undefined, undefined, 'email', 'tel', 'date'])
  for (const input of inputs) assert.equal(input.props.disabled, true)
  inputs[3].props.onChange({ target: { value: '123' } })
  assert.deepEqual(changes, [['phone', '123']])
})

test('events, band creation and existing-band additions share the actual composition', () => {
  const source = file => fs.readFileSync(path.join(root, file), 'utf8')
  assert.match(source('components/academy/content-studio-prototype/event-explorer/WorkflowEditor.tsx'), /<ParticipantPicker/)
  for (const file of ['CreateBandWizard', 'ProductionBandsWorkspace']) assert.match(source(`components/bands/${file}.tsx`), /<BandStudentPicker/)
  const workspace = source('components/bands/ProductionBandsWorkspace.tsx')
  assert.match(workspace, /<Modal isOpen layout="fixed" size="lg"/)
  assert.doesNotMatch(workspace, /Everyone in Contacts is already|No student is currently seeking/)
})