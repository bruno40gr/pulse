/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic rendering; no server or data access. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const root = path.resolve(__dirname, '../..')

function load(file) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const requireLocal = id => {
    if (['react', 'react/jsx-runtime', 'lucide-react'].includes(id)) return require(id)
    if (id === '@/beta-source/components/ui') return {
      StatusBadge: load('beta-source/components/ui/StatusBadge.tsx').StatusBadge,
      ResponsiveDataTable: ({ rows, columns }) => React.createElement('table', null, React.createElement('tbody', null, rows.map(row => React.createElement('tr', { key: row.id, 'data-id': row.id }, columns.map(column => React.createElement('td', { key: column.id }, column.render(row))))))),
      Avatar: () => null, PageHeader: () => null, Input: () => null,
    }
    if (id.endsWith('/ControlButton')) return { ControlButton: ({ children }) => React.createElement('button', null, children) }
    if (id.endsWith('/academy-family-preview')) return { accountStudents: (data, account) => data.students.filter(student => account.studentIds.includes(student.id)) }
    if (id.endsWith('/academy-student-preview')) return { previewStudentName: student => `${student.firstName} ${student.lastName}` }
    const resolved = id.startsWith('@/') ? id.slice(2) : path.posix.join(path.posix.dirname(file), id)
    for (const extension of ['.ts', '.tsx']) if (fs.existsSync(path.join(root, resolved + extension))) return load(resolved + extension)
    throw new Error(`Unexpected import ${id}`)
  }
  vm.runInNewContext(code, { module: loaded, exports: loaded.exports, require: requireLocal }, { filename: file })
  return loaded.exports
}
const { enrollmentFreezeStatus } = load('lib/enrollment-freeze-status.ts')
const state = rows => JSON.parse(JSON.stringify(enrollmentFreezeStatus(rows)))
const active = { status: 'active' }
const frozen = { status: 'active', lifecycle: 'frozen' }
const cancelled = { status: 'active', lifecycle: 'cancelled' }

test('explicit freeze is distinct from cancellation, pending and inactive', () => {
  assert.deepEqual(state([frozen]), { status: 'Frozen', hasFrozen: true })
  assert.deepEqual(state([cancelled]), { status: 'Inactive', hasFrozen: false })
  assert.deepEqual(state([]), { status: 'Inactive', hasFrozen: false })
  assert.deepEqual(state([{ status: 'pending' }]), { status: 'Pending', hasFrozen: false })
  assert.deepEqual(state([{ status: 'ended', lifecycle: 'frozen' }]), { status: 'Inactive', hasFrozen: false })
})

test('mixed family stays active and resuming or cancelling removes the freeze indicator', () => {
  assert.deepEqual(state([active, frozen]), { status: 'Active', hasFrozen: true })
  assert.deepEqual(state([active, cancelled]), { status: 'Active', hasFrozen: false })
  assert.deepEqual(state([active]), { status: 'Active', hasFrozen: false })
  assert.deepEqual(state([frozen, cancelled]), { status: 'Frozen', hasFrozen: true })
})

test('canonical and preview status badges share an accessible snowflake only for Frozen', () => {
  for (const file of ['components/ui/StatusBadge.tsx', 'beta-source/components/ui/StatusBadge.tsx']) {
    const { StatusBadge } = load(file)
    const html = renderToStaticMarkup(React.createElement(StatusBadge, { status: 'Frozen' }))
    assert.match(html, /role="img" aria-label="Frozen subscription"/)
    assert.match(html, /lucide-snowflake/)
    assert.match(html, /aria-hidden="true"/)
    assert.match(html, />Frozen</)
    for (const status of ['Active', 'Pending', 'Cancelled', 'Inactive']) {
      assert.doesNotMatch(renderToStaticMarkup(React.createElement(StatusBadge, { status })), /lucide-snowflake/)
    }
  }
})

test('account list aggregates frozen subscriptions without marking active siblings frozen', () => {
  const { ContactsTable } = load('beta-source/app/content-studio-prototype/students/ContactsTable.tsx')
  const student = (id, enrollments) => ({ id, firstName: id, lastName: 'Synthetic', enrollments: enrollments.map(enrollment => ({ ...enrollment, program: 'Piano', teacher: 'Synthetic Teacher' })) })
  const data = {
    accounts: [{ id: 'account', holderId: 'holder', studentIds: ['frozen', 'active', 'cancelled'], holderName: 'Synthetic Holder', name: 'Synthetic Family', email: '' }],
    students: [student('frozen', [frozen]), student('active', [active]), student('cancelled', [cancelled])],
  }
  const html = renderToStaticMarkup(React.createElement(ContactsTable, { data, search: '', onSearch() {}, onOpen() {} }))
  const row = id => html.match(new RegExp(`<tr data-id="${id}">(.*?)</tr>`))[1]
  assert.match(row('account'), /Contains a frozen subscription/)
  assert.match(row('account'), />Active</)
  assert.match(row('frozen'), /Frozen subscription/)
  assert.match(row('frozen'), />Frozen</)
  assert.doesNotMatch(row('active'), /lucide-snowflake/)
  assert.doesNotMatch(row('cancelled'), /lucide-snowflake/)
  assert.match(row('cancelled'), />Inactive</)
})