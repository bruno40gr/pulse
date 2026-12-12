/* eslint-disable @typescript-eslint/no-require-imports -- Pure destination policy; no network. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { resolveCommunicationRecipients, smsDestination } = createHarness().load('lib/communication-recipients.ts')

/**
 * ODE-80 characterisation suite.
 *
 * Cases mirror the tracked production families by shape, not by copying their
 * records. Each name is the family it stands in for, so a future change that
 * breaks a rule fails with a recognisable label:
 *
 *   Aguilar   primary holder + minor routed to the account, co-holder with no number
 *   Tallman   two holders with their own numbers, adult students routed to the account
 *   Reese     one holder, two minors routed to the account
 *   Quant     one holder, two adult students routed (the family that got 3 texts)
 *   Jacobson  an adult student with their own number routed to the account
 *   Quach     one household split across two accounts
 */
const person = (id, phone, students = []) => ({ id, first_name: id, last_name: 'Tracked', email: null, phone, students })
const routed = (accountId, accountPhone, { minor = true } = {}) => ({
  is_minor: minor, message_routing: 'account_holder',
  accounts: { id: accountId, name: `${accountId} holder`, email: null, phone: accountPhone },
})

test('Aguilar: a minor and a co-holder resolve to the household, once', () => {
  const contacts = [
    person('rob-aguilar', '+19162571078'),
    person('trik-aguilar', null, [routed('aguilar-account', '+19162571078')]),
    person('alexandra-laustsen', null),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.deepEqual([...resolved.recipients].map(r => r.destination), ['+19162571078'])
  assert.ok(resolved.excluded.some(row => row.id === 'alexandra-laustsen'), 'a co-holder with no number is reported')
  assert.deepEqual([...resolved.recipients[0].contactIds].sort(), ['rob-aguilar', 'trik-aguilar'])
})

test('Tallman: two holders with their own numbers mean two texts, and no third', () => {
  const contacts = [
    person('meredith-tallman', '+19165495857'),
    person('scott-tallman', '+19167089937'),
    person('taylor-tallman', null, [routed('tallman-account', '+19165495857', { minor: false })]),
    person('grayson-tallman', null, [routed('tallman-account', '+19165495857')]),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.deepEqual([...resolved.recipients].map(r => r.destination).sort(), ['+19165495857', '+19167089937'])
})

test('Reese: one holder and two minors produce one destination', () => {
  const contacts = [
    person('dave-reese', '+19169065168'),
    person('brianna-reese', null, [routed('reese-account', '+19169065168')]),
    person('madison-reese', null, [routed('reese-account', '+19169065168')]),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.deepEqual([...resolved.recipients].map(r => r.destination), ['+19169065168'])
  assert.deepEqual([...resolved.recipients[0].contactIds].sort(), ['brianna-reese', 'dave-reese', 'madison-reese'])
})

test('Quant: two adult students and their holder still send once (the 3-text regression)', () => {
  const contacts = [
    person('kathryn-quant', '+19162231512'),
    person('callahan-quant', null, [routed('quant-account', '+19162231512', { minor: false })]),
    person('katalina-quant', null, [routed('quant-account', '+19162231512', { minor: false })]),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.equal(resolved.recipients.length, 1, 'a household must never fan out per member row')
  assert.equal(resolved.recipients[0].destination, '+19162231512')
})

test('Jacobson: an adult student routing to the account is not their own destination', () => {
  const contacts = [
    person('ryan-jacobson', '+17023022134'),
    person('mark-jacobson', '+17025925164', [routed('jacobson-account', '+17023022134', { minor: false })]),
    person('cara-jacobson', null, [routed('jacobson-account', '+17023022134', { minor: false })]),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  // Characterised, not endorsed: account routing wins over an adult student's own
  // number. Changing that is an owner decision (ODE-80), not a refactor.
  assert.deepEqual([...resolved.recipients].map(r => r.destination), ['+17023022134'])
})
test('Quach: one household split across two accounts keeps one destination per account', () => {
  const contacts = [
    person('binh-quach', '+14082508283', [routed('quach-a', '+17078534136', { minor: false })]),
    person('karen-quach', '+17078534136'),
    person('aidan-quach', null, [routed('quach-b', '+17078534136')]),
    person('coraline-quach', null, [routed('quach-a', '+19163300199')]),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  // Characterised, not endorsed: two accounts mean two destinations. ODE-80 lists
  // merging the Quach accounts as an owner decision, not a code change.
  assert.deepEqual([...resolved.recipients].map(r => r.destination).sort(), ['+17078534136', '+19163300199'])
})

test('two unrelated contacts who share a number stay one delivery, both identities kept', () => {
  const contacts = [person('one', '+19165550100'), person('two', '+19165550100')]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.equal(resolved.recipients.length, 1)
  assert.deepEqual([...resolved.recipients[0].contactIds].sort(), ['one', 'two'])
})

test('a contact with no usable destination is excluded with a reason, never invented', () => {
  const contacts = [person('no-number', null), person('blank-number', '   '), person('letters', 'call me')]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.equal(resolved.recipients.length, 0)
  assert.equal(resolved.excluded.length, 3)
  for (const row of resolved.excluded) assert.ok(row.reason, 'an exclusion always says why')
})

test('an opted-out number is suppressed for every contact that uses it', () => {
  const contacts = [person('primary', '+19165550100'), person('sibling', null, [routed('acct', '+19165550100')])]
  const suppressed = [{ id: 'opted-out-elsewhere', first_name: 'x', last_name: 'x', email: null, phone: '+19165550100', students: [], opted_out: true }]
  const resolved = resolveCommunicationRecipients(contacts, 'sms', suppressed)
  assert.equal(resolved.recipients.length, 0, 'a STOP on the household number blocks the household')
})

test('every destination is already a normalised phone', () => {
  const contacts = [person('a', '916 555 0100'), person('b', '(702) 555-0101')]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.equal(resolved.recipients.length, 2)
  for (const row of resolved.recipients) assert.equal(row.destination, smsDestination(row.destination))
})

test('R2: a member row never borrows the household number', () => {
  const { conversationContact } = createHarness().load('lib/conversations-directory.ts')
  const student = conversationContact({
    id: 'trik-aguilar', first_name: 'Trik', last_name: 'Aguilar', email: null, phone: null,
    account_holders: [],
    students: [{ account_id: 'aguilar-account', is_minor: true, message_routing: 'account_holder',
      accounts: { id: 'aguilar-account', name: 'Rob Aguilar', email: null, phone: '+19162571078' } }],
  })
  // The person owns no number, so the member row shows none even though the
  // household is reachable. Only the family row may carry the household number.
  assert.equal(student.smsPicker.phone, '')
  assert.equal(JSON.stringify([...student.smsPicker.families]), JSON.stringify([{ id: 'aguilar-account', role: 'student' }]))
})

test('single-holder control: one adult, one number, one text', () => {
  // Linda Acker's shape: one holder with two minors, both routed to her.
  const contacts = [
    person('linda-acker', '+13107177169', [routed('acker-account', '+13107177169')]),
    person('acker-child-a', null, [routed('acker-account', '+13107177169')]),
    person('acker-child-b', null, [routed('acker-account', '+13107177169')]),
  ]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.deepEqual([...resolved.recipients].map(r => r.destination), ['+13107177169'])
})

test('control: an account named for someone else still routes to its holders', () => {
  // Hana Goldman's account is held by Michele Todman; the family row name is not the phone.
  const contacts = [person('michele-todman', '+16174613187'), person('hana-goldman', null, [routed('goldman-account', null)])]
  const resolved = resolveCommunicationRecipients(contacts, 'sms')
  assert.deepEqual([...resolved.recipients].map(r => r.destination), ['+16174613187'])
})

test('a shared destination belongs to the household holder, not the first id', () => {
  // Reese shape: the student id sorts first, but the message must land on Dave.
  const student = { ...person('aaa-brianna', null, [routed('reese-account', '+19169065168')]), account_holders: [] }
  const holder = { ...person('zzz-dave', '+19169065168'), account_holders: [{ account_id: 'reese-account', is_primary: true }] }
  const resolved = resolveCommunicationRecipients([student, holder], 'sms')
  assert.equal(resolved.recipients.length, 1)
  assert.equal(resolved.recipients[0].contactIds[0], 'zzz-dave', 'the holder leads the household')
})

test('a primary holder outranks a co-holder for the same number', () => {
  const coHolder = { ...person('aaa-alexandra', '+19162571078'), account_holders: [{ account_id: 'aguilar', is_primary: false }] }
  const primary = { ...person('zzz-rob', '+19162571078'), account_holders: [{ account_id: 'aguilar', is_primary: true }] }
  const resolved = resolveCommunicationRecipients([coHolder, primary], 'sms')
  assert.equal(resolved.recipients[0].contactIds[0], 'zzz-rob')
})
