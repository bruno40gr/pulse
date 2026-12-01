const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.resolve(__dirname, '../../components/enrollment/NativeEnrollmentHost.tsx'), 'utf8')
const tree = ts.createSourceFile('host.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
function invoke(name, context, ...args) {
  let declaration
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) declaration = node
    ts.forEachChild(node, visit)
  }
  visit(tree)
  assert.ok(declaration, `${name} exists`)
  const code = ts.transpileModule(declaration.getText(tree), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return vm.runInNewContext(`${code}\n${name}`, context)(...args)
}
function scenario(overrides = {}) {
  const baseline = { id: 'draft', draft: { contact: { firstName: 'Saved' } }, step: 1, reviewedSteps: [0] }
  const state = { approval: {}, discardReview: true, confirmed: true, error: 'Old error', contactEmail: 'unsaved@example.test', draftSaved: true, editorVersion: 0 }
  const context = {
    structuredClone, gate: { current: false }, busy: false, ambiguous: false,
    loaded: { record: baseline }, latest: { current: { draft: { contact: { firstName: 'Unsaved' } } } },
    lessonIds: { current: { lesson: { enrollment: 'old' } } }, pending: { current: {} },
    ...overrides,
  }
  for (const key of Object.keys(state)) context[`set${key[0].toUpperCase()}${key.slice(1)}`] = value => { state[key] = typeof value === 'function' ? value(state[key]) : value }
  return { baseline, state, context }
}

test('discard restores the saved baseline, remounts the editor and clears review state without storage writes', () => {
  const { baseline, state, context } = scenario()
  invoke('discardChanges', context)
  assert.deepEqual(context.latest.current, baseline)
  assert.notEqual(context.latest.current, baseline)
  assert.equal(state.editorVersion, 1)
  assert.equal(state.approval, null)
  assert.equal(state.discardReview, false)
  assert.equal(state.confirmed, false)
  assert.equal(state.error, '')
  assert.equal(state.contactEmail, '')
  assert.equal(context.pending.current, null)
  assert.equal(Object.keys(context.lessonIds.current).length, 0)
  assert.equal(baseline.draft.contact.firstName, 'Saved')
})

test('discard resets a new enrollment to its empty starting record', () => {
  const { context } = scenario({ loaded: { record: { id: 'new', draft: { contact: null, lessons: [] }, step: 0, reviewedSteps: [] } } })
  invoke('discardChanges', context)
  assert.equal(context.latest.current.draft.contact, null)
  assert.equal(context.latest.current.step, 0)
  assert.equal(context.latest.current.draft.lessons.length, 0)
})

test('discard cannot clear an in-flight or unverified booking', () => {
  for (const guard of [{ busy: true }, { ambiguous: true }, { gate: { current: true } }]) {
    const { context, state } = scenario(guard)
    const previous = context.latest.current
    invoke('discardChanges', context)
    assert.equal(context.latest.current, previous)
    assert.equal(state.editorVersion, 0)
    assert.equal(state.discardReview, true)
  }
})

test('a verified draft save advances the baseline used by discard', async () => {
  const { context } = scenario()
  const value = { id: 'draft', draft: { contact: { firstName: 'Newly saved' } }, step: 2, reviewedSteps: [0, 1] }
  Object.assign(context, {
    record: () => value, endpoint: '/fixture', draftId: { current: 'draft' }, draftRevision: { current: 1 },
    request: async () => ({ revision: 2 }), setLoaded: update => { context.loaded = update(context.loaded) },
  })
  await invoke('saveDraft', context, value.draft, 2, [0, 1])
  context.latest.current = { draft: { contact: { firstName: 'Unsaved edit' } } }
  invoke('discardChanges', context)
  assert.deepEqual(context.latest.current, value)
  assert.equal(context.draftRevision.current, 2)
})

test('confirmation uses approved copy and existing modal/footer primitives', () => {
  for (const text of ['Discard unsaved changes?', 'Your unsaved enrollment changes will be lost.', 'Keep editing', 'Discard changes']) assert.ok(source.includes(text))
  assert.match(source, /<StaffEnrollment key=\{editorVersion\}/)
  assert.match(source, /variant="destructive" disabled=\{busy \|\| ambiguous\} onClick=\{discardChanges\}/)
  assert.ok(!source.includes('Closing the review keeps your choices'))
})