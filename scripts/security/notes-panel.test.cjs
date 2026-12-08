/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic component interaction tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')

function setup(props = {}) {
  const state = []; let cursor = 0
  const component = { exports: {} }
  const stub = name => name
  const react = {
    useState(initial) { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value }] },
    useRef(initial) { const i = cursor++; if (!(i in state)) state[i] = { current: initial }; return state[i] },
    useEffect() {},
  }
  const source = fs.readFileSync(path.join(root, 'components/ui/NotesSection.tsx'), 'utf8')
  // The real formatters, so a note stamp assertion tests what the app renders.
  const presentationDate = { exports: {} }
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(path.join(root, 'lib/presentation-date.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { module: presentationDate, exports: presentationDate.exports, require: id => { throw new Error(`Unexpected import in presentation-date: ${id}`) }, Date },
  )
  const imports = {
    '@/lib/presentation-date': presentationDate.exports,
    react,
    'react/jsx-runtime': require('react/jsx-runtime'),
    './TaskCompletionButton': { TaskCompletionButton: stub('TaskCompletionButton') },
    './DenseSectionPanel': { DenseSectionPanel: stub('DenseSectionPanel') },
    './FieldLabel': { FieldLabel: stub('FieldLabel') },
    './SectionTitle': { SectionTitle: stub('SectionTitle') },
    './NoteLinkPreview': { NoteLinkPreview: stub('NoteLinkPreview') },
    'lucide-react': { Shield: stub('Shield'), GraduationCap: stub('GraduationCap'), Link2: stub('Link2'), StickyNote: stub('StickyNote'), X: stub('X') },
    '@/components/ui': { Button: stub('Button'), Textarea: stub('Textarea'), Input: stub('Input') },
    '@/lib/note-links': {
      CURRICULUM_LINK: { url: 'curriculum', kind: 'link', label: 'Curriculum' },
      noteAttachmentLabel: (link) => link.label || link.url,
      toNoteAttachment: url => ({ url, kind: 'link', label: url }),
    },
    '@/components/notes/MentionTextarea': { __esModule: true, default: stub('MentionTextarea') },
    '@/lib/tokens': { colors: {}, typography: {}, radius: {}, spacing: {} },
    '@/lib/note-author': { getNoteAuthorInitials: () => '?' },
    './Avatar': { Avatar: stub('Avatar') },
    '@/lib/staff-avatars': { getStaffAvatarUrl: () => null },
    '@/lib/tenant': { getActiveTenantId: () => 'synthetic' },
    './NotesSection.module.css': { __esModule: true, default: new Proxy({}, { get: (_target, key) => String(key) }) },
  }
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, {
    module: component, exports: component.exports, require: id => { if (!(id in imports)) throw new Error(`Unexpected import: ${id}`); return imports[id] }, Date,
  })
  const render = () => { cursor = 0; return component.exports.NotesSection({ title: 'Notes', notes: [], avatarInitial: 'T', avatarBg: '', cardBg: '', panel: true, onSave: async () => true, ...props }) }
  return { render }
}
function find(node, predicate) {
  if (!node || typeof node !== 'object') return undefined
  if (predicate(node)) return node
  const children = [node.props?.actions, ...[node.props?.children].flat(Infinity)]
  for (const child of children) { const match = find(child, predicate); if (match) return match }
}
const button = (tree, label) => find(tree, node => node.type === 'Button' && node.props.children === label)

test('notes card uses header action; history scrolls independently from editor', () => {
  const { render } = setup()
  let tree = render()
  assert.equal(tree.type, 'DenseSectionPanel')
  assert.equal(tree.props.actions.props.children, 'Add a note')
  tree.props.actions.props.onClick()
  tree = render()
  assert.equal(tree.props.actions, undefined)
  const history = find(tree, node => node.props?.['aria-label'] === 'Note history')
  assert.equal(history.props.style.overflowY, 'auto')
  assert.equal(history.props.style.minHeight, 0)
  const editor = find(tree, node => node.props?.style?.order === -1)
  assert.ok(editor)
  assert.equal(editor.props.style.flexShrink, 0)
  assert.ok(find(editor, node => node.type === 'Textarea'))
})

test('mention control shares the existing save/cancel row and saves existing recipient IDs', async () => {
  const saved = []
  const { render } = setup({ mentionsEnabled: true, draft: 'Hello', onSave: async (...args) => { saved.push(args); return true } })
  render().props.actions.props.onClick()
  let editor = find(render(), node => node.type === 'MentionTextarea')
  assert.equal(editor.props.showMentionButton, true)
  editor.props.onMentionMembershipIdsChange(['cohen'])
  editor = find(render(), node => node.type === 'MentionTextarea')
  const actions = editor.props.renderActions('mention-control')
  button(actions, 'Save note').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(Array.from(saved[0][1]), ['cohen'])
  assert.ok(render().props.actions)
})

test('failed saves retain draft; success clears it; cancel does not save', async () => {
  let accepted = false; const saved = []; const drafts = []
  const { render } = setup({ draft: 'Keep this', onDraftChange: text => drafts.push(text), onSave: async text => { saved.push(text); return accepted } })
  let tree = render(); tree.props.actions.props.onClick(); tree = render()
  button(tree, 'Save note').props.onClick()
  // Flush async continuations across the isolated VM context.
  await new Promise(resolve => setImmediate(resolve))
  tree = render()
  assert.equal(find(tree, node => node.type === 'Textarea').props.value, 'Keep this')
  accepted = true
  button(tree, 'Save note').props.onClick(); await new Promise(resolve => setImmediate(resolve))
  tree = render()
  assert.ok(tree.props.actions)
  assert.equal(drafts.at(-1), '')
  tree.props.actions.props.onClick(); tree = render()
  find(tree, node => node.type === 'Textarea').props.onChange({ target: { value: 'Cancel me' } })
  tree = render(); button(tree, 'Cancel').props.onClick()
  assert.equal(saved.length, 2)
  assert.ok(render().props.actions)
  assert.equal(drafts.at(-1), '')
})

test('saving state disables the card action and lead drawer opts into panel layout', () => {
  assert.equal(setup({ saving: true }).render().props.actions.props.disabled, true)
  const source = fs.readFileSync(path.join(root, 'components/leads/LeadDetailPanel.tsx'), 'utf8')
  assert.match(source, /<NotesSection key=\{lead.id\} title="Notes" panel/)
})

test('edit preserves failed drafts, saves changes and allows cancellation', async () => {
  let accepted = false
  const calls = []
  const { render } = setup({ notes: [{ id: 'note', text: 'Original', timestamp: '2026-10-01', actor_avatar_url: '/author.png', editable: true }],
    onEdit: async (entry, text) => { calls.push([entry.id, text]); return accepted } })
  let tree = render()
  assert.equal(find(tree, node => node.type === 'Avatar').props.src, '/author.png')
  button(tree, 'Edit').props.onClick()
  tree = render()
  find(tree, node => node.props?.['aria-label'] === 'Edit note').props.onChange({ target: { value: 'Corrected' } })
  button(render(), 'Save changes').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(find(render(), node => node.props?.['aria-label'] === 'Edit note').props.value, 'Corrected')
  accepted = true
  button(render(), 'Save changes').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(button(render(), 'Edit'))
  assert.deepEqual(calls, [['note', 'Corrected'], ['note', 'Corrected']])
  button(render(), 'Edit').props.onClick()
  button(render(), 'Cancel edit').props.onClick()
  assert.ok(button(render(), 'Edit'))
})

test('notes without explicit author edit permission have no Edit button', () => {
  for (const editable of [false, undefined]) {
    const { render } = setup({ notes: [{ id: 'other', text: 'Another author', timestamp: '2026-10-01', editable }], onEdit: async () => true })
    assert.equal(button(render(), 'Edit'), undefined)
  }
})