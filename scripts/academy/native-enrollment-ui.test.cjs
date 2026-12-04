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
const nativeSource = fs.readFileSync(path.join(root, 'lib/enrollment/native-enrollment.ts'), 'utf8')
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
  // The switch sits beside the person picker, visible while the contact is chosen.
  assert.match(staff, /\{contactReady && <div className=\{styles\.selfToggle\}><Switch inline label="Classes are for this person"/)
  assert.ok(staff.indexOf('{contactReady &&') < staff.indexOf('Classes are for this person'))
  assert.doesNotMatch(staff, /footer=\{contactReady/)
})

test('native enrollment uses the dashboard width', () => {
  assert.ok(staff.includes("width={saved ? 'focused' : 'balanced'}"))
  assert.ok(staff.includes('fullWidth={Boolean(native) && !saved}'))
  assert.ok(!staff.includes("'expanded'"))
})

test('native lesson starts are on the hour or half hour', () => {
  assert.ok(staff.includes('halfHourStarts={Boolean(native)}'))
  assert.match(schedule, /const startTimes = halfHourStarts \? gridTimes\.filter/)
  assert.match(schedule, /for \(const time of startTimes\)/)
  assert.match(nativeSource, /start % 30 !== 0/)
})

test('a selected enrollment slot stays in place instead of becoming a booked block', () => {
  assert.match(schedule, /const activeSelected = enrollmentPicker \? planned\.find/)
  assert.match(schedule, /planned\.filter\(item => item\.id !== activeSelected\?\.id\)/)
  assert.match(schedule, /const selectedIndex = open\.findIndex\(item => item\.time === selectedBlock\.time\)/)
  assert.match(schedule, /open\[selectedIndex\] = selectedBlock/)
  assert.match(schedule, /const displayBlocks = layout\.blocks/)
  assert.match(schedule, /for \(const time of startTimes\)/)
  assert.ok(!schedule.includes('if (activeSelected && overlap('))
  assert.match(schedule, /picked=\{Boolean\(block\.selected\)/)
  assert.ok(!schedule.includes('selected={Boolean(block.selected)}'))
  assert.ok(!schedule.includes('data-disabled'))
  const slot = fs.readFileSync(path.join(root, 'components/enrollment/BookableSlot.tsx'), 'utf8')
  assert.ok(!slot.includes('data-disabled'))
  const css = fs.readFileSync(path.join(root, 'components/enrollment/enrollment.module.css'), 'utf8')
  assert.ok(!css.includes('[data-disabled]'))
})

test('leaving native enrollment asks before discarding a dirty draft', () => {
  assert.ok(staff.includes("useSchoolNavigationGuard(dirty, false, 'Leave this enrollment without saving your draft?', true)"))
  assert.ok(staff.includes('{navigationPrompt}'))
  const guard = fs.readFileSync(path.join(root, 'lib/use-school-navigation-guard.tsx'), 'utf8')
  assert.match(guard, /<ModalHeader title="Leave without saving\?"/)
  assert.ok(guard.includes('Keep editing'))
  assert.ok(guard.includes('Leave without saving'))
})

test('native enrollment shows a best-room outcome instead of a room picker', () => {
  assert.ok(staff.includes('<Input label="Room" value="Best available room" readOnly />'))
  assert.ok(!staff.includes('<Select label="Room"'))
})

test('native levels default to Level 1 and calendar scroll persists', () => {
  assert.ok(staff.includes('defaultNativeLevelId'))
  assert.ok(staff.includes('levelId: native ? defaultNativeLevelId(service.id)'))
  assert.ok(!staff.includes('key={`${activeLesson.id}'))
  assert.match(schedule, /useEffect\(\(\) => \{ setChoice\(null\) \}, \[lesson\.id\]\)/)
  const grid = fs.readFileSync(path.join(root, 'components/enrollment/CalendarTimeGrid.tsx'), 'utf8')
  assert.match(grid, /positioned\.current = true/)
  assert.ok(grid.indexOf('positioned.current = true') < grid.indexOf('if (!initialScrollTime)'))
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

test('native enrollment assigns the best room without a room choice', () => {
  const native = load(path.join(root, 'lib/enrollment/native-enrollment.ts'))
  const domain = load(path.join(root, 'lib/enrollment/academy-staff-enrollment.ts'))
  const teacherId = '11111111-1111-4111-8111-111111111111'
  const person = { id: '22222222-2222-4222-8222-222222222222', firstName: 'Jamie', lastName: 'Park', email: 'jamie@example.test', phone: '', birthday: '', activeTeacher: false }
  const school = {
    levels: [{ id: 'level1', name: 'Foundation' }], revision: 0, timezone: 'America/Los_Angeles', starts_on: '2026-12-01', through_date: '2026-12-31',
    people: [], services: [{ id: 'lesson', values: { name: 'Piano' } }], teachers: [{ id: teacherId, name: 'Teacher One', instruments: ['Piano'], values: { availability: JSON.stringify([{ day: 1, from: 600, to: 720 }]), availabilityWeeks: '[]', availabilityOverrides: '[]', timeOff: '[]' } }],
    rooms: [{ location_id: 'location', room_id: 'small', name: 'Small room', capacity: 2, service_ids: ['lesson'] }, { location_id: 'location', room_id: 'large', name: 'Large room', capacity: 8, service_ids: ['lesson'] }],
    occurrences: [], blocks: [], payerAccounts: [],
  }
  const lesson = { ...domain.newLesson('lesson-1'), serviceId: 'lesson', levelId: 'level1', teacher: 'Teacher One', start: '2026-12-01', time: '10:00', duration: '30' }
  assert.equal(native.nativeAvailability(school, '2026-12-01', '10:00', lesson, []).length, 1)
  assert.equal(native.nativeAvailability(school, '2026-12-01', '10:00', { ...lesson, id: 'lesson-2' }, [lesson]).length, 0)
  assert.equal(native.nativeAvailability(school, '2026-12-01', '10:00', lesson, [lesson]).length, 1)
  assert.equal(native.nativeAvailability(school, '2026-12-01', '10:15', lesson, []).length, 0)
  const cached = native.createNativeAvailability(school)
  const first = cached('2026-12-01', '10:00', lesson, [])
  const second = cached('2026-12-01', '10:00', { ...lesson, time: '13:00', teacher: 'Another teacher', start: '2026-12-08' }, [])
  assert.equal(second, first)
  assert.equal(native.nativeRoomFor(school, lesson).room_id, 'small')
  const blocked = { ...school, blocks: [{ start: '2026-12-08T10:00:00', end: '2026-12-08T10:30:00', location_id: 'location', room_id: 'small' }] }
  assert.equal(native.nativeRoomFor(blocked, lesson).room_id, 'large')
  const draft = { ...domain.newStaffEnrollment(), contact: person, student: person, payer: 'student', payment: 'later', lessons: [lesson] }
  const proposal = native.enrollmentProposal({ id: '33333333-3333-4333-8333-333333333333', updatedAt: '', started: true, step: 2, reviewedSteps: [0, 1], draft }, school, '44444444-4444-4444-8444-444444444444', { 'lesson-1': { enrollment: '55555555-5555-4555-8555-555555555555', series: '66666666-6666-4666-8666-666666666666' } })
  assert.equal(proposal.lessons[0].room_id, 'small')
  assert.equal(native.nativeProposal({ ...proposal, lessons: [{ ...proposal.lessons[0], lesson_time: '10:15:00' }] }), null)
})

test('the final native step is a heading rather than explanatory notice copy', () => {
  assert.ok(staff.includes('native ? <h2>Pricing & payment</h2>'))
  assert.ok(!staff.includes('The next step previews the complete subscription'))
})
