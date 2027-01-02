/* eslint-disable @typescript-eslint/no-require-imports -- Isolated pure display tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
const loaded = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root, 'lib/conversation-display.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { module: loaded, exports: loaded.exports, Date })
const { compareConversations, conversationAttention, newestEmail, lastContactTimestamp } = loaded.exports
test('SMS composer leaves Enter as a newline and sends through its button', () => {
  const source = fs.readFileSync(path.join(root, 'components/inbox/PrototypeSmsConversation.tsx'), 'utf8')
  assert.match(source, /<Textarea[^>]*aria-label="SMS message"/)
  assert.doesNotMatch(source, /onKeyDown|onKeyUp|onKeyPress|onSubmit/)
  assert.match(source, /<Button onClick=\{onSend\}.*>\{sendLabel\}<\/Button>/)
  assert.match(source, /sendLabel = 'Send'/)
})
test('channel filtering scopes history, attention, counts, search and sorting without mutation', () => {
  const people = [
    { name: 'Mixed', newSms: 1, newEmails: 0, threads: [
      { channel: 'sms', messages: [{ direction: 'inbound', unread: true, body: 'SMS only', timestamp: '2026-10-28T12:00:00Z' }] },
      { channel: 'email', messages: [{ direction: 'outbound', body: 'Email only', timestamp: '2026-10-25T12:00:00Z' }] },
    ] },
    { name: 'Email', newSms: 0, newEmails: 1, threads: [{ channel: 'email', messages: [{ direction: 'inbound', unread: true, timestamp: '2026-10-27T12:00:00Z' }] }] },
    { name: 'Empty', newSms: 0, newEmails: 0, threads: [{ channel: 'sms', messages: [] }] },
  ]
  const before = JSON.stringify(people)
  const email = loaded.exports.filterConversationChannels(people, 'email')
  assert.equal(email.length, 2)
  assert.equal(email[0].newSms, 0)
  assert.equal(conversationAttention(email[0].threads).unattended, false)
  assert.equal(lastContactTimestamp(email[0].threads).slice(0, 10), '2026-10-25')
  assert.equal(email[0].threads.flatMap(thread => thread.messages).some(message => message.body === 'SMS only'), false)
  assert.equal(email.slice().sort((a, b) => compareConversations(a, b, 'time', 'desc'))[0].name, 'Email')
  const sms = loaded.exports.filterConversationChannels(people, 'sms')
  assert.equal(sms.length, 1)
  assert.equal(sms[0].newEmails, 0)
  assert.equal(conversationAttention(sms[0].threads).unread, true)
  assert.equal(loaded.exports.filterConversationChannels(people, 'all'), people)
  assert.equal(JSON.stringify(people), before)
})
test('list channel controls share contact header placement and opening respects the filter', () => {
  const source = fs.readFileSync(path.join(root, 'components/inbox/Conversations.tsx'), 'utf8')
  const list = source.slice(source.indexOf('<section aria-label="Communications list">'), source.indexOf('columns={['))
  // The channel toggles share the table's own control row with Table preferences,
  // so the list does not stack a second header above it.
  assert.match(list, /displayToolbar=\{[\s\S]{0,8}?<div role="group" aria-label="Filter conversation channel"/)
  assert.doesNotMatch(list, /<header/)
  assert.doesNotMatch(list, /<SectionTitle|<SurfacePanel/)
  assert.match(list, /<ControlButton key=\{channel\} kind="toggle"/)
  assert.match(list, /aria-pressed=\{channelFilter === channel\}/)
  assert.match(source, /const listContacts = contacts\.map\(item => \{\s*const own = personalRow\(item\)/)
  assert.match(source, /filterConversationChannels\(listContacts, channelFilter\)\.filter/)
  assert.match(source, /if \(channelFilter !== 'all'\) \{ next.channel = channelFilter/)
})
test('Email retains reachable contacts before summaries or older history have loaded', () => {
  const people = [
    { name: 'Older email', email: 'older@example.com', newSms: 1, newEmails: 0, threads: [{ channel: 'sms', messages: [{ direction: 'inbound', timestamp: '2026-10-28T12:00:00Z' }] }] },
    { name: 'No email', email: '', newSms: 0, newEmails: 0, threads: [] },
  ]
  const before = JSON.stringify(people)
  const filtered = loaded.exports.filterConversationChannels(people, 'email')
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].name, 'Older email')
  assert.equal(filtered[0].threads.length, 0)
  assert.equal(filtered[0].newSms, 0)
  assert.equal(conversationAttention(filtered[0].threads).unattended, false)
  assert.equal(lastContactTimestamp(filtered[0].threads), '')
  assert.equal(JSON.stringify(people), before)
})
test('unattended icons distinguish email from SMS and retain both for mixed channels', () => {
  const source = fs.readFileSync(path.join(root, 'components/inbox/Conversations.tsx'), 'utf8')
  assert.match(source, /attention.channels.includes\('sms'\) && <ArrowDownLeft/)
  assert.match(source, /attention.channels.includes\('email'\) && <Mail/)
  const pending = channel => ({ channel, messages: [{ direction: 'inbound', unread: false }] })
  assert.equal(conversationAttention([pending('email')]).channels.join(','), 'email')
  assert.equal(conversationAttention([pending('sms')]).channels.join(','), 'sms')
  assert.equal(conversationAttention([pending('sms'), pending('email')]).channels.join(','), 'sms,email')
})
test('unread and unattended are separate; reading keeps arrow, replying clears it', () => {
  const sms = { channel: 'sms', messages: [{ direction: 'inbound', unread: true }] }
  assert.equal(conversationAttention([sms]).unattended, true)
  assert.equal(conversationAttention([sms]).unread, true)
  sms.messages[0].unread = false
  assert.equal(conversationAttention([sms]).unattended, true)
  assert.equal(conversationAttention([sms]).unread, false)
  sms.messages.push({ direction: 'outbound' })
  assert.equal(conversationAttention([sms]).unattended, false)
  const email = { channel: 'email', messages: [{ direction: 'inbound', unread: true }] }
  assert.equal(conversationAttention([sms, email]).unattended, true, 'SMS reply must not attend another email thread')
  assert.equal(conversationAttention([sms, email]).channels.join(','), 'email')
  assert.equal(conversationAttention([{ channel: 'email', messages: [] }]).unattended, false)
})
test('an outbound latest message does not highlight a historical unread inbound', () => {
  assert.equal(conversationAttention([{ channel: 'email', messages: [{ direction: 'inbound', unread: true }, { direction: 'outbound' }] }]).unread, false)
})
test('signature uses real configured company fields and escapes all display values', () => {
  const signatureModule = { exports: {} }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root, 'lib/conversation-signature.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { module: signatureModule, exports: signatureModule.exports })
  const html = signatureModule.exports.conversationSignatureHtml({ company: 'Music & Arts', phone: '+12025550123', logoUrl: 'https://assets.example.com/logo.png' }, '<Owner>', 'office@example.com')
  assert.match(html, /Music &amp; Arts/)
  assert.match(html, /&lt;Owner&gt;/)
  assert.match(html, /\+12025550123/)
  assert.match(html, /<img src="https:\/\/assets.example.com\/logo.png"/)
  assert.doesNotMatch(html, /Warmly|office@example.com/)
  const named = signatureModule.exports.conversationSignatureHtml({ company: '', name: '<Public sender>', phone: '123', logoUrl: '' }, 'Internal sender')
  assert.match(named, /&lt;Public sender&gt;/)
  assert.doesNotMatch(named, /Internal sender/)
  assert.doesNotMatch(signatureModule.exports.conversationSignatureHtml({ company: '', phone: '', logoUrl: 'javascript:alert(1)' }, 'Owner', ''), /<img|555|sample/)
})
const thread = (id, timestamp) => ({ id, messages: timestamp ? [{ timestamp }] : [] })
test('email-first history retains directory phone and SMS-first history retains email', () => {
  const liveModule = { exports: {} }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root, 'lib/conversations-live.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { module: liveModule, exports: liveModule.exports })
  const person = { id: 'alex', name: 'Alex', phone: '+12025550123', email: 'alex@example.com' }
  const email = { contactId: 'alex', channel: 'email', phone: '', email: person.email }
  const sms = { contactId: 'alex', channel: 'sms', phone: person.phone, email: '' }
  const merged = liveModule.exports.mergeConversationThreads([person], [email, sms])
  assert.equal(merged[0].phone, person.phone)
  assert.equal(merged[1].email, person.email)
  assert.equal(email.phone, '', 'Do not mutate provider history')
  assert.equal(liveModule.exports.mergeConversationThreads([], [email, sms])[0].phone, person.phone)
})
test('newest received/sent history wins independent of provider order; empty drafts never win', () => {
  const threads = [thread('older', '2026-10-10T12:00:00Z'), thread('draft'), thread('newer', '2026-10-15T12:00:00Z')]
  assert.equal(newestEmail(threads).id, 'newer')
  assert.equal(newestEmail([thread('draft')]), undefined)
  assert.equal(threads[0].id, 'older')
})
test('last contact uses timestamps across both channels, normalizes offsets, ignores invalid dates', () => {
  assert.equal(lastContactTimestamp([thread('sms', '2026-10-15T11:00:00-04:00'), thread('email', '2026-10-15T14:00:00Z'), thread('bad', 'invalid')]), '2026-10-15T15:00:00.000Z')
  assert.equal(lastContactTimestamp([thread('empty')]), '')
})
test('name, latest contact and date sort both directions; unknown dates stay last', () => {
  const people = [{ name: 'Zoe', threads: [thread('z', '2026-10-15T12:00:00Z')] }, { name: 'Alex', threads: [thread('a', '2026-10-14T12:00:00Z')] }, { name: 'Missing', threads: [] }]
  for (const key of ['time', 'date']) {
    assert.equal(people.slice().sort((a, b) => compareConversations(a, b, key, 'desc'))[0].name, 'Zoe')
    const ascending = people.slice().sort((a, b) => compareConversations(a, b, key, 'asc'))
    assert.equal(ascending[0].name, 'Alex')
    assert.equal(ascending[2].name, 'Missing')
  }
  assert.equal(people.slice().sort((a, b) => compareConversations(a, b, 'name', 'asc'))[0].name, 'Alex')
  assert.equal(people.slice().sort((a, b) => compareConversations(a, b, 'name', 'desc'))[0].name, 'Zoe')
})
test('profile drawers share width; only unresolved profiles need a skeleton', () => {
  for (const file of ['components/inbox/ConversationProfilePanel.tsx', 'components/contacts/LiveContactPanel.tsx', 'components/leads/LeadsView.tsx']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    if (file === 'components/contacts/LiveContactPanel.tsx') {
      assert.ok(source.includes('const profileWidth = CONTACT_PANEL_WIDTH'))
      assert.ok(source.includes("width={compose ? '100dvw' : profileWidth}"))
      assert.ok(source.includes('profileWidth={profileWidth} mobileLayout={mobile}'))
      assert.ok(source.includes("useMediaQuery('(max-width: 960px)')"))
      assert.doesNotMatch(source, /ProfilePanelSkeleton/)
    } else {
      assert.match(source, /width=\{CONTACT_PANEL_WIDTH\}/)
      assert.match(source, /<ProfilePanelSkeleton/)
    }
  }
  assert.match(fs.readFileSync(path.join(root, 'components/layout/WorkAreaNavigation.tsx'), 'utf8'), /dispatchEvent\(new CustomEvent\(CONVERSATIONS_HOME_EVENT\)\)/)
})
test('history workspaces retain 30/70 while SMS puts the preview beside the writing area', () => {
  const sms = fs.readFileSync(path.join(root, 'components/inbox/PrototypeSmsConversation.tsx'), 'utf8')
  const composer = fs.readFileSync(path.join(root, 'components/campaigns/ComposePanel.tsx'), 'utf8')
  const email = fs.readFileSync(path.join(root, 'components/inbox/Conversations.tsx'), 'utf8')
  assert.match(sms, /minmax\(0, 7fr\) minmax\(280px, 3fr\)/)
  assert.match(email, /minmax\(0, 3fr\) minmax\(0, 7fr\)/)
  assert.match(composer, /minmax\(0, 1fr\) minmax\(280px, 1fr\)/)
})

test('an SMS or Emails link opens that channel, and a draft can be deleted where it is read', () => {
  const source = fs.readFileSync(path.join(root, 'components/inbox/Conversations.tsx'), 'utf8')
  // The sidebar's SMS and Emails entries point at ?channel=… and used to land on All.
  assert.match(source, /useState<ConversationFilter>\(\(\) =>\s*\n?\s*requestedChannel === 'sms' \|\| requestedChannel === 'email' \? requestedChannel : 'all'\)/)
  assert.match(source, /useEffect\(\(\) => \{\s*\n\s*if \(requestedChannel === 'sms' \|\| requestedChannel === 'email'\) setChannelFilter\(requestedChannel\)/)
  // A draft read from its own email offers the same discard the list offers, not only
  // "Continue draft".
  assert.match(source, /Email draft preview[\s\S]{0,900}Continue draft<\/Button><Button variant="destructive" onClick=\{discardDraft\}>Discard draft<\/Button>/)
})

test('a thread joins the roster person instead of becoming a second recipient', () => {
  const source = fs.readFileSync(path.join(root, 'components/inbox/Conversations.tsx'), 'utf8')
  // The same human arrived twice: once from the directory (no number) and once from an SMS
  // thread that matched no profile id (with one), which read as a duplicate recipient.
  assert.match(source, /if \(!person && thread\.contact_id\) person = nextPeople\.find\(person => person\.smsContactId === thread\.contact_id\)/)
  assert.match(source, /if \(person && !person\.phone && thread\.other_phone\) person\.phone = thread\.other_phone/)
})

test('the text message picker shows matches without a number but disables their selection', () => {
  const picker = fs.readFileSync(path.join(root, 'components/inbox/ConversationSmsRecipientPicker.tsx'), 'utf8')
  assert.match(picker, /groups\.filter\(group => group\.members\.some/)
  assert.match(picker, /'No phone number', disabled: !phone/)
  // R1/R2: selecting a family selects its holders, so one household destination
  // receives one text while a member without a number stays unselectable.
  assert.match(picker, /smsPickerFamilySelection\(groups, people, ids\)/)
  assert.match(picker, /option\(head, familyPhones\.get\(group\.id\)\)/)
})

test('contact timing groups elapsed time by Pacific calendar day', () => {
  const { createHarness } = require('./synthetic-harness.cjs')
  const format = createHarness().load('lib/contact-timing.ts').formatContactTiming
  const now = new Date('2026-10-19T18:00:00-07:00')
  assert.equal(format(undefined, now), 'Not contacted yet')
  assert.equal(format('invalid', now), '—')
  assert.equal(format(Date.parse('2026-10-19T17:50:00-07:00'), now), 'A moment ago')
  assert.equal(format(Date.parse('2026-10-19T16:00:00-07:00'), now), '2 hours ago')
  assert.equal(format(Date.parse('2026-10-19T02:00:00-07:00'), now), 'Today')
  assert.equal(format(Date.parse('2026-10-18T23:00:00-07:00'), now), 'Yesterday')
  assert.equal(format(Date.parse('2026-10-17T23:00:00-07:00'), now), 'Oct 17, 2026')
})
