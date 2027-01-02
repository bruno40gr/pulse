/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic regression tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { emailDateRange, recentConversationDates, isInboxEmailContact } = createHarness().load('lib/conversation-email-range.ts')

test('email defaults to 30 days through today and accepts inclusive explicit dates', () => {
  const now = new Date(2026, 9, 28)
  assert.equal(JSON.stringify(recentConversationDates(now)), JSON.stringify({ from: '2026-09-29', to: '2026-10-28' }))
  const range = emailDateRange(null, null, now)
  assert.equal(range.start, Date.parse('2026-09-29T00:00:00Z'))
  assert.equal(range.end, Date.parse('2026-10-29T00:00:00Z'))
  assert.equal(emailDateRange('2026-09-15', '2026-09-15').end - emailDateRange('2026-09-15', '2026-09-15').start, 86400000)
  for (const [from, to] of [['2026-02-30', '2026-03-01'], ['2026-11-01', '2026-09-29'], ['bad', '2026-09-29'], ['2026-99-99', null]]) assert.throws(() => emailDateRange(from, to, now))
})

test('email audience includes leads and merged lead aliases, not unrelated contacts', () => {
  assert.equal(isInboxEmailContact({ profileType: 'lead' }), true)
  assert.equal(isInboxEmailContact({ profileType: 'contact', aliases: ['lead:crm-id'] }), true)
  assert.equal(isInboxEmailContact({ profileType: 'contact' }), false)
  assert.equal(isInboxEmailContact({ profileType: null }), false)
  assert.equal(isInboxEmailContact({ profileType: 'contact', currentMember: true }), true)
})

test('New Year keeps December messages, older pages meet exactly and local midnight is inclusive', () => {
  const now = new Date(2027, 0, 1)
  assert.equal(recentConversationDates(now).from, '2026-12-03')
  assert.equal(recentConversationDates(now).to, '2027-01-01')
  assert.equal(recentConversationDates(now, 1).to, '2026-12-02')
  assert.equal(recentConversationDates(new Date(2028, 2, 1)).from, '2028-02-01')
  const range = emailDateRange(null, null, now, { startOffset: '480', endOffset: '480' })
  assert.equal(range.end, Date.parse('2027-01-02T08:00:00Z'))
  assert.equal(range.end - range.start, 30 * 86400000)
  for (const year of ['0002', '0020', '0202']) assert.throws(() => emailDateRange(year + '-12-01', '2027-01-31'))
})

test('current students and their enabled family holders qualify, former and unrelated contacts do not', async () => {
  const h = createHarness()
  const people = [
    { id: 'holder', account_holders: [{ account_id: 'a', is_primary: true }] },
    { id: 'former', students: [{ client_status: 'member lost' }] },
    { id: 'adult', students: [{ client_status: 'active' }] },
    { id: 'child', students: [{ client_status: 'member', account_id: 'a', is_minor: true, accounts: { email: 'parent@example.org' }, student_accounts: [{ account_id: 'b', communication_enabled: false }] }] },
    { id: 'disabled', account_holders: [{ account_id: 'b' }] },
    { id: 'other' },
  ]
  h.setScenario({ fixtures: { people: people.map(p => ({ ...p, tenant_id: 'school' })) } })
  const { conversationDirectory } = h.load('lib/conversations-directory.ts')
  const contacts = await conversationDirectory('school', true, false)
  assert.deepEqual(Array.from(contacts.filter(isInboxEmailContact), p => p.profileId).sort(), ['adult', 'child', 'holder'])
  assert.equal(contacts.find(p => p.profileId === 'child').email, 'parent@example.org')
  assert.equal((await conversationDirectory('school', false, false)).length, 0)
})
