/* eslint-disable @typescript-eslint/no-require-imports -- Offline shared control contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')
function load() {
  const exports = {}
  const code = ts.transpileModule(source('components/ui/ContactProfileLink.tsx'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(code, { exports, require(id) {
    if (id === './ControlButton') return { ControlButton: 'button' }
    if (id === 'lucide-react') return { ArrowUpRight: 'icon' }
    if (id === '@/lib/tokens') return { spacing: { xs: '4px' } }
    return require(id)
  } })
  return exports.ContactProfileLink
}
test('button opener inherits name typography, preserves disabled and callback, and has one decorative icon', () => {
  let opened = 0
  const link = load()({ name: 'Alex Example', disabled: true, onClick: () => opened++ })
  assert.equal(link.type, 'button')
  assert.equal(link.props.type, 'button')
  assert.equal(link.props.disabled, true)
  assert.equal(link.props['aria-label'], 'View contact for Alex Example')
  assert.equal(link.props.style.font, 'inherit')
  assert.equal(link.props.style.color, 'inherit')
  const [name, icon] = link.props.children.props.children
  assert.equal(name.props.children, 'Alex Example')
  assert.equal(icon.props['aria-hidden'], 'true')
  link.props.onClick()
  assert.equal(opened, 1)
})
test('anchor opener retains href, modified-click handler, and native navigation attributes', () => {
  const onClick = () => {}
  const link = load()({ name: 'Alex Example', href: '/dashboard/contacts?contact=alex', onClick, target: '_blank', rel: 'noreferrer' })
  assert.equal(link.type, 'a')
  assert.equal(link.props.href, '/dashboard/contacts?contact=alex')
  assert.equal(link.props.onClick, onClick)
  assert.equal(link.props.target, '_blank')
  assert.equal(link.props.rel, 'noreferrer')
})
test('contextual entry points reuse the control while tables and explicit new-tab links remain distinct', () => {
  for (const file of ['components/inbox/Conversations.tsx', 'components/contacts/LiveContactPanel.tsx', 'components/contacts/AccountFamilyPanel.tsx', 'components/academy/odeon-demo/AcademyCalendar.tsx']) {
    assert.match(source(file), /<ContactProfileLink/)
  }
  assert.doesNotMatch(source('components/ui/TablePersonName.tsx'), /ContactProfileLink|ArrowUpRight/)
  assert.match(source('components/academy/odeon-demo/TeacherExperience.tsx'), /<PersonName><ContactProfileLink/)
  assert.match(source('components/leads/LeadsView.tsx'), /target="_blank" rel="noreferrer".*Open in Contacts/)
  const panel = source('components/contacts/LiveContactPanel.tsx')
  assert.match(panel, /event.metaKey \|\| event.ctrlKey \|\| event.shiftKey \|\| event.altKey/)
  assert.match(panel, /if \(canLeave\(\)\) onOpenPerson\(student.person_id\)/)
})