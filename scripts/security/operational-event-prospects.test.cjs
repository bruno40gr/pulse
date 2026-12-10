/* eslint-disable @typescript-eslint/no-require-imports -- Offline canonical-person opportunity fixtures. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const person = '00000000-0000-0000-0000-000000000013'
const event = '00000000-0000-0000-0000-000000000070'
function fixture() {
  const now = new Date().toISOString()
  return { lead_intakes: [{ id: 'event-interest', tenant_id: HEAD, person_id: person, contact_id: null,
    intake_type: 'service_inquiry', source_system: 'pulse-manual', source_form: 'contact-event-opportunity',
    service_label: 'Winter Camp', status: 'new', priority: 'normal', temperature: 'warm',
    payload: { student_name: 'Ada Student', service_type: 'event', event_id: event, event_name: 'Winter Camp', opportunity_origin: 'staff_initiated' },
    created_at: now, updated_at: now, crm_contacts: null }],
  people: [{ id: person, tenant_id: HEAD, first_name: 'Ada', last_name: 'Student', email: 'ada@example.invalid', phone: null }],
  students: [{ id: 'student', tenant_id: HEAD, person_id: person }],
  enrollments: [{ id: 'lessons', tenant_id: HEAD, student_id: 'student', status: 'active' }] }
}
function setup(fixtures = fixture(), extra = {}) {
  const h = createHarness()
  h.setScenario({ enforceRangeFilters: true, actor: { access: { kind: 'demo', tenantId: HEAD } }, fixtures, ...extra })
  const get = query => h.load('app/api/leads/route.ts').GET(new Request(`http://synthetic.invalid/api/leads?tenant=${HEAD}&${query}`))
  return { h, get, fixtures }
}
test('an enrolled student’s event interest appears as a person-linked service opportunity', async () => {
  const { h, get, fixtures } = setup()
  const before = JSON.stringify(fixtures)
  const response = await get('intake_type=service_inquiry&include_activity=0')
  assert.equal(response.status, 200)
  const [row] = await response.json()
  assert.equal(row.contact.full_name, 'Ada Student')
  assert.equal(row.contact.id, person)
  assert.equal(row.linked_person_id, person)
  assert.equal(row.opportunity_origin, 'existing_student')
  assert.equal(row.contact_id, null)
  assert.equal(row.service_label, 'Winter Camp')
  assert.equal(row.payload.event_id, event)
  assert.equal(JSON.stringify(fixtures), before)
  assert.equal(h.getWrites().length, 0)
})
test('event interests contribute to Service inquiries without counting existing students as net-new contacts', async () => {
  const { get } = setup()
  const summary = await (await get('summary_only=1')).json()
  assert.equal(summary.counts.service_inquiry, 1)
  assert.equal(summary.newCounts.service_inquiry, 0)
  assert.equal((await (await get('count_only=1')).json()).count, 0)
})
test('event opportunities retain separate event scopes and exclude other schools and closed opportunities', async () => {
  const fixtures = fixture(), original = fixtures.lead_intakes[0]
  fixtures.lead_intakes.push({ ...original, id: 'other-event', payload: { ...original.payload, event_id: 'different-event' } },
    { ...original, id: 'foreign', tenant_id: DEMO }, { ...original, id: 'closed', status: 'won' })
  const { get } = setup(fixtures)
  const rows = await (await get('intake_type=service_inquiry&include_activity=0')).json()
  assert.deepEqual(rows.map(row => row.id), ['event-interest', 'other-event'])
  assert.equal(rows[0].linked_person_id, rows[1].linked_person_id)
  assert.notEqual(rows[0].payload.event_id, rows[1].payload.event_id)
})
test('unverified identity cannot be presented as a verified existing student', async () => {
  const { get } = setup(fixture(), { errors: { people: { message: 'Unavailable' } } })
  const [row] = await (await get('intake_type=service_inquiry&include_activity=0')).json()
  assert.equal(row.opportunity_origin, 'unknown')
  assert.equal(row.linked_person_id, null)
})
test('opening the event opportunity resolves the canonical person without altering lesson enrollment', async () => {
  const { h, fixtures } = setup()
  const before = JSON.stringify(fixtures)
  const response = await h.load('app/api/leads/[id]/route.ts').GET(new Request(`http://synthetic.invalid/api/leads/event-interest?tenant=${HEAD}&intake_type=service_inquiry`), { params: Promise.resolve({ id: 'event-interest' }) })
  assert.equal(response.status, 200)
  const row = await response.json()
  assert.equal(row.contact.id, person)
  assert.equal(row.contact.full_name, 'Ada Student')
  assert.equal(row.payload.event_id, event)
  assert.equal(JSON.stringify(fixtures), before)
  assert.equal(h.getWrites().length, 0)
})