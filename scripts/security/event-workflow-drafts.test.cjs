/* eslint-disable @typescript-eslint/no-require-imports -- Pure local adapter tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createHarness } = require('./synthetic-harness.cjs')
const harness = createHarness()
const { createEventDraft, eventDraftState, restoreEventDraft, eventAcademy } = harness.load('lib/events/event-drafts.ts')
const catalogue = { school_name: 'School', event_types: [{ id: 'camp', name: 'Camp', description: 'Saved camp', minimum_staff: 2 }], locations: [{ id: 'school', name: 'School', rooms: [{ id: 'studio', name: 'Studio' }] }] }

test('Events drafts consume configured catalogues without sample people or event types', () => {
  const academy = eventAcademy(catalogue)
  assert.deepEqual(Array.from(academy.eventTypes, type => type.id), ['camp'])
  assert.equal(academy.groups.length, 0)
  const draft = createEventDraft(catalogue)
  assert.equal(draft.data.location, 'School')
  assert.equal(draft.data.published, false)
  assert.equal(draft.origin, 'events')
  assert.equal(createEventDraft({ ...catalogue, locations: [] }).data.location, '')
})

test('Events drafts retain all fields and wizard progress across save and resume', () => {
  const draft = createEventDraft(catalogue)
  draft.data.name = 'Winter Camp'
  draft.data.typeId = 'camp'
  draft.data.image = 'data:image/png;base64,aW1hZ2U='
  draft.data.activities[0].rooms = ['Studio', 'Hall']
  draft.data.activities[0].multipleRooms = true
  draft.data.dailySchedule.days = ['Monday', 'Wednesday']
  draft.step = 3
  draft.reviewedSteps = [0, 1, 2]
  const state = eventDraftState(draft)
  const restored = restoreEventDraft({ id: draft.id, revision: 2, state })
  assert.equal(JSON.stringify(restored.data), JSON.stringify(state))
  assert.equal(restored.step, 3)
  assert.equal(restored.reviewedSteps.join(), '0,1,2')
  assert.equal(restored.data.image, draft.data.image)
})

test('malformed draft responses fail before rendering controlled fields', () => {
  const draft = createEventDraft(catalogue)
  const saved = { id: draft.id, revision: 1, state: eventDraftState(draft) }
  for (const change of [
    { id: 'different' }, { published: true }, { activities: null }, { name: null },
    { activities: [{ id: 'activity' }] }, { dailySchedule: { days: null } },
    { workflow: { step: 8, reviewedSteps: [] } }, { paymentMethods: [null] },
  ]) assert.throws(() => restoreEventDraft({ ...saved, state: { ...saved.state, ...change } }), /could not be opened/)
  assert.throws(() => restoreEventDraft({ ...saved, revision: 0 }), /could not be opened/)
})

test('retired approval settings cannot survive invisibly in operational drafts', () => {
  const draft = createEventDraft(catalogue)
  draft.data.approval = true
  assert.equal(eventDraftState(draft).approval, false)
  const saved = { id: draft.id, revision: 1, state: { ...eventDraftState(draft), approval: true } }
  assert.equal(restoreEventDraft(saved).data.approval, false)
})

test('operational and Explorer callers share one Events workflow composition', () => {
  const read = file => fs.readFileSync(`${__dirname}/../../${file}`, 'utf8')
  const operational = read('components/events/EventDraftEditor.tsx')
  const workflow = read('components/academy/content-studio-prototype/event-explorer/WorkflowEditor.tsx')
  const shared = read('components/academy/content-studio-prototype/event-explorer/EventWorkflowEditor.tsx')
  assert.match(workflow, /initial.kind === 'event'.*<EventWorkflowEditor/)
  assert.match(operational, /<EventWorkflowEditor/)
  assert.match(operational, /publishingEnabled=\{false\}/)
  assert.match(shared, /<EventFields embedded/)
  assert.match(shared, /<EventReview/)
  assert.match(shared, /await \(complete \? onComplete\(updated\) : onSave\(updated\)\)/)
  assert.doesNotMatch(operational, /createExplorerState|usePortalQueue|write_operational_event|setInterval/)
})