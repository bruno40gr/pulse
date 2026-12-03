/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic TypeScript VM harness. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
function load(name) {
  const exports = {}
  const source = fs.readFileSync(path.join(root, 'lib', `${name}.ts`), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, require: id => load(id.replace(/^@\/lib\//, '').replace('./', '')),
  })
  return exports
}
const { resolveServiceType, normalizeServiceTypeLabels, getLeadOpportunityValue } = load('lead-value')
const type = label => resolveServiceType(label)?.value || null

test('a received external category normalizes to one of our own service types', () => {
  for (const label of ['Recording and rehearsal studios', 'Recording & Rehearsal Studios', 'Recording/rehearsal studio']) {
    assert.equal(type(label), 'recording-studio', label)
  }
  assert.equal(resolveServiceType('Recording and rehearsal studios').label, 'Recording studio')
  assert.deepEqual([...normalizeServiceTypeLabels(['Recording and rehearsal studios'])], ['Recording studio'])
})

test('we keep our own service types and never carry a foreign near-synonym into them', () => {
  assert.equal(type('Recording studio'), 'recording-studio')
  assert.equal(type('Rehearsal room'), 'rehearsal-room')
  assert.equal(type('Rehearsal room booking'), 'rehearsal-room')
  assert.equal(type('Private events & parties'), 'private-events-parties')
  assert.equal(type('PA rental'), 'pa-rental')
  assert.equal(type('Instrument setup'), 'instrument-setup')
  assert.equal(type('Hiring the hall for a party'), 'private-events-parties')
  // Unknown wording stays unknown: it is not promoted into a service type.
  assert.equal(type('Jam space'), null)
  assert.equal(type('Podcast editing'), null)
  assert.equal(type(''), null)
  assert.equal(resolveServiceType(null), null)
  assert.deepEqual([...normalizeServiceTypeLabels(['Jam space', 'Recording studio', 'Jam space'])], ['Jam space', 'Recording studio'])
})

test('the normalized type drives the service opportunity value', () => {
  const lead = label => ({ intakeType: 'service_inquiry', payload: {}, serviceLabel: label })
  assert.equal(getLeadOpportunityValue(lead('Recording and rehearsal studios')), 240)
  assert.equal(getLeadOpportunityValue(lead('Rehearsal room')), 50)
  assert.equal(getLeadOpportunityValue(lead('Jam space')), 0)
  assert.equal(getLeadOpportunityValue({ intakeType: 'service_inquiry', payload: { session_value: 300 }, serviceLabel: 'Recording and rehearsal studios' }), 300)
  assert.equal(getLeadOpportunityValue(lead('')), 0)
})

test('a student program list requires its service first', () => {
  const { lessonProgramChoices } = load('lead-lesson-details')
  assert.deepEqual([...lessonProgramChoices('')], [])
  const source = fs.readFileSync(path.join(root, 'components/leads/LeadStudentsEditor.tsx'), 'utf8')
  assert.ok(source.includes('lessonProgramChoices(service)'))
  assert.ok(source.includes('disabled={!service}'))
})
