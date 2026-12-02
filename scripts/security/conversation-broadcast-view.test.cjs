/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const view = createHarness().load('lib/conversation-broadcast-view.ts')

const broadcast = (patch = {}) => ({
  campaignId: 'c1', body: 'Rehearsal is cancelled tonight.', personalised: false,
  sentAt: '2026-12-01T16:00:00.000Z', recipients: [], sentCount: 5, failedCount: 0,
  repliedCount: 2, awaitingCount: 2, lastReplyAt: '2026-12-02T09:00:00.000Z', ...patch,
})

test('the row is labelled by its audience, never by a name', () => {
  assert.equal(view.broadcastLabel(5), 'Message to 5 contacts')
  assert.equal(view.broadcastLabel(1), 'Message to 1 contact')
})

test('flag off and not permitted are both normal, but a real failure is not', () => {
  assert.equal(view.broadcastsUnavailable(404), true)
  assert.equal(view.broadcastsUnavailable(403), true)
  assert.equal(view.broadcastsUnavailable(503), false)
})

test('the message is quoted and shortened, not rewritten', () => {
  assert.equal(view.broadcastQuote('  Rehearsal\n is cancelled. '), '“Rehearsal is cancelled.”')
  const long = view.broadcastQuote('x'.repeat(300), 40)
  assert.equal(long.startsWith('“'), true)
  assert.equal(long.endsWith('…”'), true)
  assert.equal(long.length <= 42, true)
})

test('only a live awaiting count is worth showing', () => {
  assert.equal(view.broadcastMetaMeta(broadcast({ awaitingCount: 2 })), '2 awaiting replies')
  assert.equal(view.broadcastMetaMeta(broadcast({ awaitingCount: 1 })), '1 awaiting reply')
  assert.equal(view.broadcastMetaMeta(broadcast({ awaitingCount: 0 })), '')
})

test('a recipient row reports delivery first, then a reply', () => {
  assert.equal(view.broadcastRecipientState({ failed: true, repliedAt: '2026-12-01T18:00:00.000Z' }), 'Not delivered')
  assert.equal(view.broadcastRecipientState({ failed: false, repliedAt: '2026-12-01T18:00:00.000Z' }), 'Replied')
  assert.equal(view.broadcastRecipientState({ failed: false, repliedAt: null }), '')
})

test('a recipient with only a broadcast send is represented by the broadcast row', () => {
  const ids = new Set(['c1'])
  const sms = messages => ({ threads: [{ channel: 'sms', messages }] })
  assert.equal(view.isBroadcastOnlyConversation(sms([
    { direction: 'outbound', campaignId: 'c1' },
    { direction: 'outbound', campaignId: 'c2' },
  ]), new Set(['c1', 'c2'])), true)
  assert.equal(view.isBroadcastOnlyConversation(sms([{ direction: 'outbound', campaignId: 'c1' }]), ids), true)
  assert.equal(view.isBroadcastOnlyConversation(sms([{ direction: 'outbound' }]), ids), false)
  assert.equal(view.isBroadcastOnlyConversation(sms([{ direction: 'outbound', campaignId: 'other' }]), ids), false)
  assert.equal(view.isBroadcastOnlyConversation(sms([{ direction: 'inbound', campaignId: 'c1' }]), ids), false)
  assert.equal(view.isBroadcastOnlyConversation({ threads: [
    { channel: 'sms', messages: [{ direction: 'outbound', campaignId: 'c1' }] },
    { channel: 'email', messages: [] },
  ] }, ids), false)
  assert.equal(view.isBroadcastOnlyConversation(sms([]), ids), false)
})

test('the pinned message carries its own delivery truth', () => {
  const thread = view.broadcastThread(broadcast({ sentCount: 5, failedCount: 2 }), 'Yesterday · 4:12 PM')
  assert.equal(thread.messages.length, 1)
  assert.equal(thread.messages[0].body, 'Rehearsal is cancelled tonight.')
  assert.equal(thread.messages[0].delivery, 'Sent to 5 contacts')
  assert.equal(thread.messages[0].deliveryWarning, '2 not delivered')
  assert.equal(thread.messages[0].time, 'Yesterday · 4:12 PM')

  const clean = view.broadcastThread(broadcast({ failedCount: 0 }), 'Yesterday')
  assert.equal(clean.messages[0].deliveryWarning, undefined)
})

const person = (id, name, phone, extra = {}) => ({ id, name, phone, ...extra })
const recipient = (patch = {}) => ({ contactId: null, destination: '+12025550101', failed: false, repliedAt: null, awaitingReply: false, ...patch })

test('a recipient with a contact id resolves to that person', () => {
  const people = [person('p1', 'Guitar Dad', '+12025550101', { smsContactId: 'c1' }), person('p2', 'Bass Mom', '+12025550102')]
  assert.equal(view.resolveBroadcastRecipient(recipient({ contactId: 'c1' }), people).id, 'p1')
})

test('a legacy campaign with no contact id resolves by normalized phone', () => {
  const people = [person('p1', 'Guitar Dad', '(202) 555-0101'), person('p2', 'Bass Mom', '+12025550102')]
  // Stored formats differ on purpose: the row keeps a bare 10-digit value.
  assert.equal(view.resolveBroadcastRecipient(recipient({ destination: '+12025550101' }), people).id, 'p1')
  assert.equal(view.resolveBroadcastRecipient(recipient({ destination: '2025550102' }), people).id, 'p2')
})

test('an unmatched destination is reported as having no thread', () => {
  const people = [person('p1', 'Guitar Dad', '+12025550101')]
  assert.equal(view.resolveBroadcastRecipient(recipient({ destination: '+12025559999' }), people), undefined)
  assert.equal(view.resolveBroadcastRecipient(recipient({ destination: 'not-a-number' }), people), undefined)
})
