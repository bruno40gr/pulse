/* eslint-disable @typescript-eslint/no-require-imports -- Offline shared UI contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const tokens = { spacing: { xs: '4px', sm: '8px', lg: '14px', xl: '18px' }, radius: { sm: '4px' }, colors: {}, typography: { h2: {} } }
function load(file) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, require(id) {
    if (id === '@/lib/tokens') return tokens
    if (id.endsWith('ControlButton')) return { ControlButton: 'button' }
    if (id.endsWith('BackControl')) return { BackControl: 'back' }
    return require(id)
  } })
  return exports
}

test('attendance controls retain separated defaults and join only when requested', () => {
  const { AttendanceChoices } = load('components/ui/AttendanceChoices.tsx')
  const props = { label: 'Attendance', value: '', onChange() {} }
  const separated = AttendanceChoices(props)
  const joined = AttendanceChoices({ ...props, joined: true })
  assert.equal(separated.props.style.gap, '4px')
  assert.equal(joined.props.style.gap, 0)
  assert.equal(joined.props.style.flexWrap, 'nowrap')
  assert.equal(joined.props.children[1].props.style.marginLeft, -1)
  assert.equal(joined.props.children[0].props['aria-pressed'], false)
  assert.equal(joined.props.children[1].props['aria-pressed'], false)
})

test('breadcrumb header keeps one restrained page heading and actionable parent', () => {
  const { PageHeader } = load('components/ui/PageHeader.tsx')
  let navigated = false
  const header = PageHeader({ title: 'Workshop', breadcrumbs: [{ label: 'Events', onClick() { navigated = true } }] })
  const nav = header.props.children[0]
  assert.equal(nav.props['aria-label'], 'Breadcrumb')
  const heading = nav.props.children[1]
  assert.equal(heading.type, 'h1')
  assert.equal(heading.props.children, 'Workshop')
  nav.props.children[0][0].props.children[0].props.onClick()
  assert.equal(navigated, true)
})

test('Events uses grouped session surfaces and individual delivery without replacing other messaging workflows', () => {
  const attendance = read('components/events/EventAttendance.tsx')
  assert.match(attendance, /<GroupedList /)
  assert.doesNotMatch(attendance, /LessonCard/)
  assert.match(attendance, /AttendanceChoices joined/)
  assert.match(read('components/events/EventAttendance.module.css'), /justify-self: start/)
  const communication = read('components/bands/BandCommunications.tsx')
  const eventBranch = communication.slice(communication.indexOf('  if (inlineComposer)'), communication.indexOf('  return <>'))
  assert.match(eventBranch, /audience === 'event' \? 'Event communication recipients'/)
  assert.doesNotMatch(eventBranch, /Email delivery|Message channel/)
  assert.match(eventBranch, /TableResultsSlot inset/)
  assert.doesNotMatch(eventBranch, /appearance="soft"/)
  assert.match(eventBranch, /open\(selectedIds, 'email'\)/)
  assert.match(communication, /ContactGroupEmailComposer/)
})

test('Events keeps the page canvas continuous and SMS reuses the reference composition', () => {
  const events = read('components/events/OperationalEvents.tsx')
  const selected = events.slice(events.indexOf('if (selected) return'), events.indexOf('const hasSetup'))
  assert.doesNotMatch(selected, /background: colors.surfaceMuted|padding: spacing.xl/)
  const sms = read('components/campaigns/ComposePanel.tsx')
  assert.match(sms, /compact \? styles.recipientList/)
  assert.match(sms, /compact \? styles.messageEditor/)
  assert.match(sms, /height: compact \? '200px' : '120px'/)
  assert.match(sms, /width: compact \? 'min\(320px, 100%\)' : '240px'/)
  assert.match(sms, /compact \? 'minmax\(0, 1fr\) minmax\(0, 1fr\)'/)
})

test('seat and waitlist tables use the same complete column definition', () => {
  const seats = read('components/events/EventSessionSeats.tsx')
  assert.equal((seats.match(/columns=\{columns\}/g) || []).length, 2)
  assert.equal((seats.match(/minDesktopWidth=\{960\}/g) || []).length, 2)
  assert.match(seats, /waiting.map\(\(person, index\) => \(\{ id: person.id, number: index \+ 1, person \}\)\)/)
  for (const id of ['seat', 'person', 'age', 'email', 'phone', 'actions']) assert.match(seats, new RegExp(`id: '${id}'`))
  assert.match(read('components/events/EventParticipants.tsx'), /<Badge[^>]*>\{participantLabels\[student.status\]\}<\/Badge>/)
})

test('event composer participates in browser history and adds a breadcrumb level', () => {
  const communication = read('components/bands/BandCommunications.tsx')
  assert.match(communication, /window.history.pushState/)
  assert.match(communication, /window.addEventListener\('popstate', restore\)/)
  assert.match(communication, /composeChange.current\?\.\(!!next\)/)
  assert.match(read('components/events/OperationalEvents.tsx'), /title=\{composing \? 'Compose message' : selected.name\}/)
})

test('Events tabs share contact tracks and row shortcuts reuse Communications', () => {
  const seats = read('components/events/EventSessionSeats.tsx')
  const prospects = read('components/events/EventParticipants.tsx')
  for (const track of ['seat', 'person', 'status', 'age', 'email', 'phone', 'enroll', 'actions']) {
    assert.ok(seats.includes(`width: widths.${track}`))
    assert.ok(prospects.includes(`width: widths.${track}`))
  }
  for (const source of [seats, prospects]) {
    assert.match(source, /label: 'Send SMS'/)
    assert.match(source, /label: 'Send email'/)
  }
  assert.match(prospects, /onViewChange\('communications'\)/)
  assert.match(prospects, /composeRequest=\{composeRequest\}/)
  assert.match(read('components/events/EventAttendance.tsx'), /eventTableWidths.seat/)
})