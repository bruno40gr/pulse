/* eslint-disable @typescript-eslint/no-require-imports -- Native UI contract tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const root = path.resolve(__dirname, '../..')
const staff = fs.readFileSync(path.join(root, 'components/enrollment/StaffEnrollment.tsx'), 'utf8')
const host = fs.readFileSync(path.join(root, 'components/enrollment/NativeEnrollmentHost.tsx'), 'utf8')
const schedule = fs.readFileSync(path.join(root, 'components/enrollment/LessonSchedule.tsx'), 'utf8')
function load(file) {
  const output = {}
  const localRequire = name => {
    if (name.endsWith('.module.css')) return new Proxy({}, { get: (_, key) => key === '__esModule' ? false : String(key) })
    if (name === './ButtonBase' || name.endsWith('/ButtonBase')) return { ButtonBase: 'button' }
    if (name.startsWith('@/') || name.startsWith('.')) {
      const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name)
      return load(['.ts', '.tsx'].map(ext => base + ext).find(candidate => fs.existsSync(candidate)))
    }
    return require(name)
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, { exports: output, require: localRequire, structuredClone, crypto: require('node:crypto').webcrypto }, { filename: file, timeout: 2000 })
  return output
}


test('native enrollment saves a draft without claiming to close', () => {
  assert.ok(staff.includes("saved ? 'Close' : native ? 'Save draft' : 'Save & close'"))
  assert.ok(staff.includes("if (await persist(() => onSaveAndClose(draft, step, reviewedSteps))) { initialDraft.current = structuredClone(draft); setDraftSaved(true) }"))
  const saveDraft = host.match(/async function saveDraft[\s\S]*?(?=\n  function discardChanges)/)[0]
  assert.doesNotMatch(saveDraft, /location\.|router\.|history\./)
  assert.ok(host.includes('Resume from this page’s URL'))
})

test('draft status clears only when the draft changes and survives a confirmed save', () => {
  assert.match(staff, /useEffect\(\(\) => \{ setDraftSaved\(false\) \}, \[draft\]\)/)
  assert.match(staff, /role="status"[\s\S]{0,150}draftSaved \? 'Draft saved' : ''/)
})

test('the account-holder decision stays inside the selected contact card', () => {
  assert.match(staff, /footer=\{contactReady \? <Switch inline label="Classes are for this person"/)
  assert.ok(staff.indexOf('footer={contactReady') < staff.indexOf('Classes are for this person'))
})

test('native enrollment keeps one balanced wizard width', () => {
  assert.ok(staff.includes("width={saved ? 'focused' : 'balanced'}"))
  assert.ok(!staff.includes("'expanded'"))
})

test('a selected enrollment slot stays in place instead of becoming a booked block', () => {
  assert.match(schedule, /const activeSelected = enrollmentPicker \? planned\.find/)
  assert.match(schedule, /planned\.filter\(item => item\.id !== activeSelected\?\.id\)/)
  assert.match(schedule, /if \(activeSelected && overlap\(/)
  assert.match(schedule, /booked: false, selected: true/)
})

test('leaving native enrollment asks before discarding a dirty draft', () => {
  assert.ok(staff.includes("useSchoolNavigationGuard(dirty, false, 'Leave this enrollment without saving your draft?')"))
})

test('the native editor renders Save draft while the embedded editor keeps Save & close', () => {
  const domain = load(path.join(root, 'lib/enrollment/academy-staff-enrollment.ts'))
  const draft = { ...domain.newStaffEnrollment(), contact: domain.enrollmentPeople[0], contactIsStudent: true, student: domain.enrollmentPeople[0], lessons: [] }
  const initialRecord = { id: '11111111-1111-4111-8111-111111111111', draft, step: 0, reviewedSteps: [], started: true, updatedAt: '' }
  const Component = load(path.join(root, 'components/enrollment/StaffEnrollment.tsx')).default
  const native = renderToStaticMarkup(React.createElement(Component, { native: { levels: [], rooms: [], initialDate: '2026-12-01' }, initialRecord, onSaveAndClose() {} }))
  const embedded = renderToStaticMarkup(React.createElement(Component, { initialRecord, onSaveAndClose() {} }))
  assert.ok(native.includes('Save draft'))
  assert.ok(!native.includes('Save &amp; close'))
  assert.match(native, /data-width="balanced"/)
  assert.ok(embedded.includes('Save &amp; close'))
  assert.ok(!embedded.includes('Save draft'))
  assert.ok(embedded.includes('Classes are for this person'))
})

test('the final native step is a heading rather than explanatory notice copy', () => {
  assert.ok(staff.includes('native ? <h2>Pricing & payment</h2>'))
  assert.ok(!staff.includes('The next step previews the complete subscription'))
})
