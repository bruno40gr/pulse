/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { smsBroadcasts } = createHarness().load('lib/inbox-broadcasts.ts')

let sequence = 0
const row = patch => ({
  id: `synthetic-message-${++sequence}`,
  campaign_id: null,
  contact_id: null,
  direction: 'outbound',
  body: 'Rehearsal is cancelled tonight.',
  status: 'delivered',
  error_message: null,
  created_at: '2026-12-01T16:00:00.000Z',
  to_phone: null,
  from_phone: null,
  ...patch,
})

test('a hand-typed text is never a broadcast', () => {
  assert.equal(smsBroadcasts([row({ to_phone: '+12025550101' })]).length, 0)
})

test('a campaign with one destination is not a broadcast', () => {
  assert.equal(smsBroadcasts([row({ campaign_id: 'c1', to_phone: '+12025550101' })]).length, 0)
})

test('one send to several contacts is one broadcast with its delivery failures', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'c1', to_phone: '+12025550101', contact_id: 'p1' }),
    row({ campaign_id: 'c1', to_phone: '+12025550102', contact_id: 'p2' }),
    row({ campaign_id: 'c1', to_phone: '+12025550103', contact_id: 'p3', status: 'undelivered', error_message: '30003 Unreachable' }),
  ])
  assert.equal(broadcasts.length, 1)
  assert.equal(broadcasts[0].sentCount, 3)
  assert.equal(broadcasts[0].failedCount, 1)
  assert.equal(broadcasts[0].repliedCount, 0)
  assert.equal(broadcasts[0].recipients.find(recipient => recipient.contactId === 'p3').failed, true)
})

test('the same destination recorded twice counts once', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'c1', to_phone: '+12025550101' }),
    row({ campaign_id: 'c1', to_phone: '2025550101' }),
    row({ campaign_id: 'c1', to_phone: '+12025550102' }),
  ])
  assert.equal(broadcasts[0].sentCount, 2)
})

test('a reply marks the recipient and awaits our answer until we send one', () => {
  const replied = smsBroadcasts([
    row({ campaign_id: 'c1', to_phone: '+12025550101', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ campaign_id: 'c1', to_phone: '+12025550102', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ direction: 'inbound', from_phone: '+12025550101', body: 'Confirm!', status: 'received', created_at: '2026-12-01T18:00:00.000Z' }),
  ])
  assert.equal(replied[0].repliedCount, 1)
  assert.equal(replied[0].awaitingCount, 1)
  assert.equal(replied[0].lastReplyAt, '2026-12-01T18:00:00.000Z')

  const answered = smsBroadcasts([
    row({ campaign_id: 'c1', to_phone: '+12025550101', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ campaign_id: 'c1', to_phone: '+12025550102', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ direction: 'inbound', from_phone: '+12025550101', body: 'Confirm!', status: 'received', created_at: '2026-12-01T18:00:00.000Z' }),
    row({ to_phone: '+12025550101', body: 'Thanks!', created_at: '2026-12-01T18:30:00.000Z' }),
  ])
  assert.equal(answered[0].repliedCount, 1)
  assert.equal(answered[0].awaitingCount, 0)
})

test('a reply that predates the send does not count', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'c1', to_phone: '+12025550101', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ campaign_id: 'c1', to_phone: '+12025550102', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ direction: 'inbound', from_phone: '+12025550101', body: 'Earlier question', status: 'received', created_at: '2026-12-01T09:00:00.000Z' }),
  ])
  assert.equal(broadcasts[0].repliedCount, 0)
})

test('per-recipient copy is flagged rather than silently treated as one message', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'c1', to_phone: '+12025550101', body: 'Hi Alex, rehearsal is cancelled.' }),
    row({ campaign_id: 'c1', to_phone: '+12025550102', body: 'Hi Maria, rehearsal is cancelled.' }),
  ])
  assert.equal(broadcasts[0].personalised, true)
  assert.equal(broadcasts[0].body, 'Hi Alex, rehearsal is cancelled.')
})

test('a reply after a 24-hour gap cannot revive an older broadcast', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'older', to_phone: '+12025550101', created_at: '2026-11-20T16:00:00.000Z' }),
    row({ campaign_id: 'older', to_phone: '+12025550102', created_at: '2026-11-20T16:00:00.000Z' }),
    row({ campaign_id: 'newer', to_phone: '+12025550103', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ campaign_id: 'newer', to_phone: '+12025550104', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ direction: 'inbound', from_phone: '+12025550101', body: 'Late reply', status: 'received', created_at: '2026-12-02T09:00:00.000Z' }),
  ])
  assert.equal(broadcasts.map(broadcast => broadcast.campaignId).join(','), 'newer,older')
  assert.equal(broadcasts[1].lastReplyAt, null)
  assert.equal(broadcasts[1].awaitingCount, 0)
})

test('both directions extend the window; exactly 24 hours counts, a longer gap closes it permanently', () => {
  const sends = [row({ campaign_id: 'c1', to_phone: '+12025550101' }), row({ campaign_id: 'c1', to_phone: '+12025550102' })]
  const reply = row({ direction: 'inbound', from_phone: '+12025550101', created_at: '2026-12-02T16:00:00.000Z' })
  const answer = row({ to_phone: '+12025550101', created_at: '2026-12-03T15:00:00.000Z' })
  const continuation = row({ direction: 'inbound', from_phone: '+12025550101', created_at: '2026-12-04T14:00:00.000Z' })
  const active = smsBroadcasts([...sends, reply, answer, continuation])[0]
  assert.equal(active.awaitingCount, 1)
  assert.equal(active.lastReplyAt, continuation.created_at)
  const late = row({ direction: 'inbound', from_phone: '+12025550101', created_at: '2026-12-06T14:00:00.000Z' })
  const closed = smsBroadcasts([...sends, reply, answer, continuation, late])[0]
  assert.equal(closed.lastReplyAt, continuation.created_at)
  assert.equal(closed.awaitingCount, 0, 'later independent attention is not duplicated on the old broadcast')
})

test('a newer campaign owns its replies and does not revive an earlier campaign for the same destination', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'old', to_phone: '+12025550101' }), row({ campaign_id: 'old', to_phone: '+12025550102' }),
    row({ campaign_id: 'new', to_phone: '+12025550101', created_at: '2026-12-01T17:00:00.000Z' }),
    row({ campaign_id: 'new', to_phone: '+12025550102', created_at: '2026-12-01T17:00:00.000Z' }),
    row({ direction: 'inbound', from_phone: '+12025550101', created_at: '2026-12-01T18:00:00.000Z' }),
  ])
  assert.equal(broadcasts.find(item => item.campaignId === 'old').repliedCount, 0)
  assert.equal(broadcasts.find(item => item.campaignId === 'new').awaitingCount, 1)
})
