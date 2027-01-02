/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic regression tests. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { emailDateRange, recentConversationDates, isInboxEmailContact, inboxEmailPeople } = createHarness().load('lib/conversation-email-range.ts')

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

// Communications showed the same family two and three times: her own row and one
// row per student routed to her account, all three carrying her email address.
test('a student row routed to the account email never repeats the holder in the inbox', async () => {
  const h = createHarness()
  const family = (id, withHolder) => ({
    id, tenant_id: 'school', first_name: 'Rose', last_name: 'Lopez', email: withHolder ? 'parent@example.org' : null,
    ...(withHolder ? { account_holders: [{ account_id: 'a', is_primary: true }] } : {}),
    students: withHolder ? [] : [{ client_status: 'member', account_id: 'a', is_minor: true, accounts: { name: 'Rose Lopez', email: 'parent@example.org', phone: '555-0100' } }],
  })
  h.setScenario({ fixtures: { people: [family('holder', true), family('child', false), family('child-two', false)] } })
  const { conversationDirectory } = h.load('lib/conversations-directory.ts')
  const contacts = await conversationDirectory('school', true, false)
  assert.equal(contacts.length, 3)
  assert.equal(contacts.filter(isInboxEmailContact).length, 3)
  assert.equal(contacts.find(p => p.profileId === 'holder').accountRouted, false)
  assert.equal(contacts.find(p => p.profileId === 'child').accountRouted, true)
  assert.deepEqual(Array.from(inboxEmailPeople(contacts), p => p.profileId), ['holder'])
})

test('one inbox row per address when only routed members carry the account email', () => {
  const routed = (id, email) => ({ id, profileType: 'contact', currentMember: true, accountRouted: true, email })
  const rows = [routed('first', 'family@example.org'), routed('second', 'family@example.org'), routed('no-email', '')]
  assert.deepEqual(Array.from(inboxEmailPeople(rows), p => p.id), ['first', 'no-email'])
  const holder = { id: 'holder', profileType: 'contact', currentMember: true, email: ' Family@Example.org ' }
  assert.deepEqual(Array.from(inboxEmailPeople([...rows, holder]), p => p.id), ['no-email', 'holder'])
})

// A lead record is the same person as the member whose address it shares.
test('a lead sharing a member address never adds a second inbox row', () => {
  const member = { id: 'person:ana', profileType: 'contact', currentMember: true, email: 'ana@example.org' }
  const lead = { id: 'lead:crm-ana', profileType: 'lead', email: ' ANA@Example.org ' }
  const routed = { id: 'person:child', profileType: 'contact', currentMember: true, accountRouted: true, email: 'ana@example.org' }
  const ids = rows => Array.from(inboxEmailPeople(rows), p => p.id)
  assert.deepEqual(ids([lead, member]), ['person:ana'])
  assert.deepEqual(ids([member, lead]), ['person:ana'])
  assert.deepEqual(ids([routed, lead, member]), ['person:ana'])
  assert.deepEqual(ids([lead]), ['lead:crm-ana'])
})

// Each person's own record stays a row of its own, never merged into another person's.
test('separate people sharing one address each keep their own inbox row', () => {
  const member = { id: 'person:ana', profileType: 'contact', currentMember: true, email: 'home@example.org' }
  const partner = { id: 'person:jo', profileType: 'contact', currentMember: true, email: 'home@example.org' }
  const lead = { id: 'lead:ewan', profileType: 'lead', email: 'family@example.org' }
  const secondLead = { id: 'lead:amy', profileType: 'lead', email: 'family@example.org' }
  const ids = rows => Array.from(inboxEmailPeople(rows), p => p.id)
  assert.deepEqual(ids([member, partner]), ['person:ana', 'person:jo'])
  assert.deepEqual(ids([lead, secondLead]), ['lead:ewan', 'lead:amy'])
  assert.deepEqual(ids([lead, member, partner, secondLead, { ...member, id: 'person:child', accountRouted: true }]), ['lead:ewan', 'person:ana', 'person:jo', 'lead:amy'])
})
