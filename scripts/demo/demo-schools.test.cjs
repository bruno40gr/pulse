/* eslint-disable @typescript-eslint/no-require-imports -- Pure demo data generator test. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { SCHOOLS, buildDemoSchool, createLoader } = require('./demo-schools.cjs')

const { validAcademyWorkspace } = createLoader()('beta-source/lib/academy-workspace-storage')

test('each demo school builds a workspace the app accepts', () => {
  for (const kind of ['martial', 'tutoring']) {
    const { tenantId, state } = buildDemoSchool(kind)
    assert.equal(tenantId, SCHOOLS[kind].tenantId)
    assert.equal(validAcademyWorkspace(state), true, kind)
    assert.equal(state.snapshot.data.demoSchool, true)
    assert.equal(state.setup.school[0].values.name, SCHOOLS[kind].schoolName)
    assert.ok(state.snapshot.data.students.length > 20)
    assert.ok(state.snapshot.data.accounts.length > 10)
    assert.ok(state.snapshot.data.lessons.length > 100)
  }
})

test('a school sells only its own catalogue and never the sample music programmes', () => {
  const martial = buildDemoSchool('martial').state
  const tutoring = buildDemoSchool('tutoring').state
  for (const state of [martial, tutoring]) {
    for (const record of state.setup.services) {
      assert.ok(!/^(Piano|Guitar|Voice & Vocals|Drums|Bass|Tiny Keys|Little Rockers)$/.test(record.values.name), record.values.name)
    }
    const text = JSON.stringify(state.snapshot)
    for (const music of ['Tiny Keys', 'Little Rockers', 'Band Program', 'Tiny Keys and Little Rockers']) assert.ok(!text.includes(music), music)
  }
  assert.deepEqual(martial.setup.groupTypes.map(type => type.values.name), ['Practice team'])
  assert.deepEqual(martial.setup.eventTypes.map(type => type.values.name), ['Tournament', 'Training camp', 'Grading event'])
  assert.deepEqual(tutoring.setup.groupTypes.map(type => type.values.name), ['Study group'])
  assert.deepEqual(tutoring.setup.eventTypes.map(type => type.values.name), ['Workshop', 'Challenge day', 'Assessment'])
})

test('people, levels and notes read like the school they belong to', () => {
  const martial = buildDemoSchool('martial').state
  const tutoring = buildDemoSchool('tutoring').state
  assert.equal(martial.setup.school[0].values.level1, 'White belt')
  assert.equal(tutoring.setup.school[0].values.level1, 'Level A')
  for (const state of [martial, tutoring]) {
    for (const teacher of state.setup.teachers) assert.match(teacher.values.email, /@example\.invalid$/)
    for (const student of state.snapshot.data.students) {
      assert.ok(student.notes.every(note => !/Practice a little each day/.test(note.text)))
      for (const enrollment of student.enrollments) assert.ok(!/@example\.invalid/.test(enrollment.program))
    }
  }
  assert.match(martial.snapshot.data.students[0].notes[0].text, /kata/i)
  assert.match(tutoring.snapshot.data.students[0].notes[0].text, /worksheet/i)
})

test('the generator is deterministic so a reseed does not churn revisions', () => {
  for (const kind of ['martial', 'tutoring']) {
    assert.equal(JSON.stringify(buildDemoSchool(kind)), JSON.stringify(buildDemoSchool(kind)))
  }
})
