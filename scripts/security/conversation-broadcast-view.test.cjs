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

test('a broadcast conversation stays grouped while messages are within 24 hours', () => {
  const ids = new Set(['c1'])
  const sms = messages => ({ threads: [{ channel: 'sms', messages }] })
  const send = (timestamp = '2026-12-01T16:00:00.000Z') => ({ direction: 'outbound', campaignId: 'c1', timestamp })
  const inbound = (timestamp, campaignId = null) => ({ direction: 'inbound', campaignId, timestamp })
  const outbound = (timestamp, campaignId = null) => ({ direction: 'outbound', campaignId, timestamp })
  assert.equal(view.isBroadcastConversationWithinWindow(sms([send()]), ids), true)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([
    send(), inbound('2026-12-01T18:00:00.000Z'), outbound('2026-12-02T17:00:00.000Z'), inbound('2026-12-02T18:00:00.000Z'),
  ]), ids), true)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([send(), inbound('2026-12-02T16:00:00.000Z')]), ids), true, 'exactly 24 hours still belongs to the broadcast')
  assert.equal(view.isBroadcastConversationWithinWindow(sms([send(), inbound('2026-12-02T17:00:00.000Z')]), ids), false)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([
    send(), inbound('2026-12-01T18:00:00.000Z'), inbound('2026-12-02T19:00:00.000Z'),
  ]), ids), false)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([
    outbound('2026-12-01T10:00:00.000Z'), send(), inbound('2026-12-01T18:00:00.000Z'),
  ]), ids), false, 'a direct conversation that predates the broadcast keeps its row')
  assert.equal(view.isBroadcastConversationWithinWindow(sms([
    send(), inbound('2026-12-01T18:00:00.000Z'), outbound('2026-12-02T20:00:00.000Z', 'other'),
  ]), ids), false, 'a direct message from another thread is not swallowed')
  assert.equal(view.isBroadcastConversationWithinWindow(sms([
    send(), inbound('2026-12-01T18:00:00.000Z'),
  ]), new Set()), false)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([send(), inbound('2026-12-01T18:00:00.000Z')]), new Set(['c2'])), false)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([{ direction: 'outbound', campaignId: 'c1' }]), ids), false, 'missing timestamps are not guessed')
  assert.equal(view.isBroadcastConversationWithinWindow({ threads: [
    { channel: 'sms', messages: [send(), inbound('2026-12-01T18:00:00.000Z')] },
    { channel: 'email', messages: [] },
  ] }, ids), false)
  assert.equal(view.isBroadcastConversationWithinWindow(sms([]), ids), false)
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
