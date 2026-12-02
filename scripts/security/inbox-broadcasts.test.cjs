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

test('broadcasts are ordered by the latest reply, else by when they were sent', () => {
  const broadcasts = smsBroadcasts([
    row({ campaign_id: 'older', to_phone: '+12025550101', created_at: '2026-11-20T16:00:00.000Z' }),
    row({ campaign_id: 'older', to_phone: '+12025550102', created_at: '2026-11-20T16:00:00.000Z' }),
    row({ campaign_id: 'newer', to_phone: '+12025550103', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ campaign_id: 'newer', to_phone: '+12025550104', created_at: '2026-12-01T16:00:00.000Z' }),
    row({ direction: 'inbound', from_phone: '+12025550101', body: 'Late reply', status: 'received', created_at: '2026-12-02T09:00:00.000Z' }),
  ])
  assert.equal(broadcasts.map(broadcast => broadcast.campaignId).join(','), 'older,newer')
})
