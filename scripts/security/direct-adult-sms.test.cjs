/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic contacts only. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const harness = createHarness()
const { resolveCommunicationRecipients: resolve } = harness.load('lib/communication-recipients.ts')
const { conversationContact } = harness.load('lib/conversations-directory.ts')
const holder = { id: 'h', first_name: 'Kit', phone: '+12025550102', email: 'kit@example.invalid' }
const adult = { id: 'a', first_name: 'Ari', phone: '+12025550101', students: [{ is_minor: false, message_routing: 'account_holder', accounts: { ...holder, name: 'Kit' } }] }
const direct = row => resolve([row], 'sms', [], 'direct')
test('explicit adult selection retains personal identity through delivery', () => {
  assert.equal(direct(adult).recipients[0].destination, adult.phone)
  const { directSmsPerson } = harness.load("lib/direct-sms.ts")
  const person = directSmsPerson(conversationContact(adult))
  assert.equal(person.name, 'Ari')
  assert.equal(person.phone, adult.phone)
})
test('unavailable personal destinations never fall back', () => {
  for (const patch of [{ phone: null }, { phone: 'bad' }, { opted_out: true }]) assert.equal(direct({ ...adult, ...patch }).recipients.length, 0)
  assert.equal(resolve([adult], 'sms', [{ id: 'other', opted_out: true, phone: adult.phone }], 'direct').recipients.length, 0)
})
test('family, single-member band, batch, minor and email keep configured routing', () => {
  for (const rows of [[adult], [adult, holder]]) {
    const result = resolve(rows, 'sms')
    assert.equal(result.recipients.length, 1)
    assert.equal(result.recipients[0].destination, holder.phone)
  }
  assert.equal(resolve([adult], 'email').recipients[0].destination, holder.email)
  const minor = { ...adult, students: [{ ...adult.students[0], is_minor: true }] }
  assert.equal(resolve([minor], 'sms').recipients[0].destination, holder.phone)
  assert.equal(direct(minor).recipients.length, 0)
})
test('an adult ID cannot pull holder-destination history into a direct thread', () => {
  const { smsHistoryOwner } = harness.load("lib/direct-sms.ts")
  const a = conversationContact(adult), h = conversationContact(holder)
  assert.equal(smsHistoryOwner([a, h], a, holder.phone)?.id, h.id)
  assert.equal(smsHistoryOwner([a], a, holder.phone), undefined)
  assert.equal(smsHistoryOwner([a, h], a, '(202) 555-0101')?.id, a.id)
})
