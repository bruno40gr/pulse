/* eslint-disable @typescript-eslint/no-require-imports -- Offline teaching profile permission regressions. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const source = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

async function studentContext({ read = false, manage = false, assigned = true, context = true } = {}) {
  const h = createHarness()
  const keys = [...(context ? ['students.context.read'] : []), ...(read ? ['notes.read'] : []), ...(manage ? ['notes.manage'] : [])]
  // Use the canonical key rather than guessing the student-context spelling.
  const permission = h.load('lib/permissions.ts').PERMISSIONS.studentContextRead
  if (context) keys[0] = permission
  h.setScenario({ actor: { personId: 'teacher', displayName: 'Teacher' }, fixtures: {
    people: [{ id: 'teacher', tenant_id: HEAD }],
    tenant_memberships: [{ id: 'membership', tenant_id: HEAD, person_id: 'teacher', role_id: 'role', legacy_access_enabled: true, status: 'unclaimed' }],
    roles: [{ id: 'role', tenant_id: HEAD, key: 'teacher' }],
    permissions: keys.map(key => ({ id: key, key })),
    role_permissions: keys.map(key => ({ role_id: 'role', permission_id: key })),
    students: [{ id: 'student-record', tenant_id: HEAD, person_id: 'student', account_id: null, person: {
      id: 'student', first_name: 'Alex', last_name: 'Example', email: null, phone: null,
      notes_history: [{ id: 'private', text: 'Internal content', timestamp: '2026-12-15T10:00:00Z' }],
      student_notes_history: [{ id: 'shared', text: 'Shared content', timestamp: '2026-12-15T10:00:00Z' }],
    } }],
  }, rpcResults: { read_school_calendar_occurrences: [{ teacher_person_id: assigned ? 'teacher' : 'other', student_person_ids: ['student'] }] } })
  const response = await h.load('app/api/academy/teacher-day/student/route.ts').GET(new Request(`https://synthetic.invalid/api/academy/teacher-day/student?tenant=${HEAD}&student_person_id=student`))
  return { response, body: await response.json(), h }
}

test('teacher context with no note-read permission never serializes either note lane', async () => {
  const { response, body } = await studentContext()
  assert.equal(response.status, 200)
  assert.equal(body.canReadNotes, false)
  assert.equal(body.canWriteNotes, false)
  assert.deepEqual(body.contact.notes_history, [])
  assert.deepEqual(body.contact.student_notes_history, [])
  assert.doesNotMatch(JSON.stringify(body), /Internal content|Shared content/)
})

test('assigned teachers receive the shared profile shape with independent read and write capabilities', async () => {
  const { response, body } = await studentContext({ read: true })
  assert.equal(response.status, 200)
  assert.equal(body.contact.id, 'student')
  assert.equal(body.contact.notes_history[0].text, 'Internal content')
  assert.equal(body.canReadNotes, true)
  assert.equal(body.canWriteNotes, false)
  assert.equal(body.contact.profile_enrollments, undefined)
  assert.equal(body.contact.family_account_id, undefined)
  const writable = await studentContext({ read: true, manage: true })
  assert.equal(writable.body.canWriteNotes, true)
})

test('missing context permission and another teacher’s student are denied', async () => {
  assert.equal((await studentContext({ context: false })).response.status, 403)
  assert.equal((await studentContext({ read: true, assigned: false })).response.status, 403)
})

test('Teaching day reuses the complete shared panel and never mounts the old notes workspace', () => {
  const day = source('components/academy/odeon-demo/TeacherExperience.tsx')
  assert.match(day, /<TeachingContactPanel/)
  assert.doesNotMatch(day, /StudentWorkspaceV3|onAddTeacherNote|saveStudentNote/)
  assert.match(day, /group && !cancelled \? null/)
  assert.match(day, /<AttendanceChoices joined/)
  const panel = source('components/contacts/TeachingContactPanel.tsx')
  assert.match(panel, /<LiveContactPanel/)
  assert.match(panel, /detail\.status === 403 \|\| list\.status === 403/)
  assert.match(panel, /X-Contacts-Can-Read-Notes/)
  assert.match(panel, /teacherScoped=\{loaded.scoped\}/)
  const shared = source('components/contacts/LiveContactPanel.tsx')
  assert.match(shared, /items=\{teacherScoped \? \[\{ key: 'account', label: 'Account' \}, \{ key: 'notes', label: 'Notes' \}\]/)
  assert.match(shared, /side=\{teacherScoped \? null/)
})