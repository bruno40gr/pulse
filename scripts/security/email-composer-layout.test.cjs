/* eslint-disable @typescript-eslint/no-require-imports -- Isolated UI layout contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const root = path.resolve(__dirname, '../..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

function load(file) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(code, { module: loaded, exports: loaded.exports, require: id => {
    if (['react', 'react/jsx-runtime'].includes(id)) return require(id)
    if (id === '@/lib/tokens') return load('lib/tokens.ts')
    if (id === '@/components/ui/Input') return load('components/ui/Input.tsx')
    // Shared form controls import their stylesheet; give the harness real class names.
    if (id.endsWith('.module.css')) return new Proxy({}, { get: (_target, key) => String(key) })
    throw new Error(`Unexpected dependency ${id}`)
  } })
  return loaded.exports
}

test('envelope fields share label styling and an inline, accessible subject input', () => {
  const { EmailComposerFields } = load('components/inbox/EmailComposerFields.tsx')
  const html = renderToStaticMarkup(React.createElement(EmailComposerFields, {
    from: 'Bruno <preview@example.com>', recipients: [{ label: 'To', content: 'Adrian' }, { label: 'Cc', content: 'Alex' }],
    subject: 'Lesson availability', onSubjectChange() {},
  }))
  const labels = [...html.matchAll(/<(?:span|label)[^>]*style="([^"]+)"[^>]*>(From|To|Cc|Subject)<\/(?:span|label)>/g)]
  assert.equal(labels.length, 4)
  assert.equal(new Set(labels.map(match => match[1])).size, 1)
  assert.ok(html.includes('grid-template-columns:4rem minmax(0, 1fr)'))
  assert.ok(html.includes('for="prototype-email-subject"'))
  assert.ok(html.includes('id="prototype-email-subject"'))
  assert.ok(!html.includes('min-width:120px'))
})

test('writing area is visible when empty and signature is bottom aligned, not fixed-height', () => {
  const source = read('components/inbox/PrototypeEmailComposer.tsx')
  const css = read('components/inbox/EmailComposer.module.css')
  assert.ok(source.includes('aria-placeholder="Write your message…"'))
  assert.ok(source.includes('className={styles.writingArea}'))
  assert.ok(source.includes('__html: sanitizePrototypeHtml(footer.html'))
  assert.ok(source.includes('prototypePreviewDocument(messageHtml(), trustedImages)'))
  assert.ok(source.includes('const content = messageHtml()'))
  assert.ok(!source.includes('<iframe title="Your email signature"'))
  assert.match(css, /\.signature\s*\{[^}]*margin-top:\s*auto/)
  assert.match(css, /\.editor:empty::before/)
  assert.match(css, /\.editor:focus-visible/)
  assert.match(css, /\.writingArea\s*\{[^}]*flex-direction:\s*column/)
})

test('email actions retain top placement by default and support contextual footers', () => {
  const email = read('components/inbox/PrototypeEmailComposer.tsx')
  const sms = read('components/campaigns/ComposePanel.tsx')
  assert.ok(sms.includes('<ComposerFooter'))
  assert.match(email, /mobileContact \? null : cancelProfileCompose/)
  assert.match(email, /\(mobileContact \|\| footerLeadingAction\) && <ComposerFooter sticky leading=\{footerLeadingAction\}>\{sendAction\}/)
  assert.match(email, /!hideSendAction && !footerLeadingAction/)
  const actions = email.slice(email.indexOf('<div aria-label="Email actions"'), email.indexOf('<EmailComposerFields'))
  assert.ok(actions.includes("justifyContent: 'flex-end'"))
  assert.ok(actions.includes("<Send size={14} />{cancelProfileCompose ? 'Send' : sendLabel}"))
  assert.match(email, /<PageHeader title=\{title\}[^>]*right=\{sendAction\} singleLine/)
  assert.match(email, /whiteSpace: 'nowrap'/)
  for (const file of ['components/inbox/Conversations.tsx', 'components/inbox/ConversationsPrototype.tsx']) {
    assert.match(read(file), /!standalone && <div ref=\{heading\}/)
    assert.match(read(file), /<PrototypeEmailComposer title="New message" onBack=\{goBackToConversations\}/)
  }
  assert.ok(!email.includes('Save as draft'))
  assert.ok(!email.includes('Discard draft'))
  assert.ok(!email.includes('Draft {replying'))
  assert.ok(email.indexOf('triggerLabel="Use template"') < email.indexOf('>{mode ==='))
  assert.match(email, /aria-pressed=\{mode === 'preview'\}/)
  assert.match(email, /setMode\(mode === 'preview' \? 'write' : 'preview'\)/)
  const conversations = read('components/inbox/Conversations.tsx')
  assert.ok(!conversations.includes('>Refresh email<'))
  assert.ok(!conversations.includes('>Load more emails<'))
  assert.ok(!email.includes('<SurfacePanel'))
  assert.ok(!sms.includes('<SurfacePanel style={{ borderRadius: radius.lg'))
  assert.match(read('components/inbox/EmailComposer.module.css'), /background:\s*#ffffff/)
  const footer = read('components/ui/ComposerFooter.tsx')
  assert.ok(footer.includes("marginTop: 'auto'"))
  assert.ok(footer.includes("justifyContent: 'flex-end'"))
  assert.ok(footer.includes("marginLeft: 'auto'"))
})

test('contact, staff and inbox compose drawers use the same width contract', () => {
  for (const file of ['app/dashboard/contacts/page.tsx', 'app/dashboard/staff/page.tsx', 'components/inbox/ComposeModal.tsx', 'components/inbox/ConversationComposeLink.tsx']) {
    assert.ok(read(file).includes('width={PROFILE_PANEL_WIDTH}'), file)
  }
  const workspace = read('components/inbox/Conversations.tsx')
  assert.ok(workspace.includes("flex: 1, border: 0, borderRadius: 0, boxShadow: 'none'"))
  assert.ok(workspace.includes('padding: embedded ? 0 :'))
})

test('profile email switches preserve mounted profile/draft and delegate recipient context', () => {
  const workspace = read('components/inbox/ProfileEmailWorkspace.tsx')
  assert.match(workspace, /<ProfileComposerLayout open=\{open\}/)
  assert.match(workspace, /visited\[value\]/)
  assert.match(workspace, /key=\{`\$\{identity\}:\$\{recipient\}`\}/)
  assert.match(workspace, /onCancel=\{back\}/)
  assert.doesNotMatch(workspace, /<SlidePanel\s/)
  for (const file of ['components/leads/LeadDetailPanel.tsx']) {
    assert.match(read(file), /<ProfileEmailWorkspace/)
  }
  const link = read('components/inbox/ConversationComposeLink.tsx')
  assert.match(link, /contextualCompose \? contextualCompose\(channel\)/)
  assert.match(link, /profileEmail\(recipient, channel\)/)
})

test('profile composition hides entry actions without removing tabs, and drops outer composer gutters', () => {
  const layout = read('components/inbox/ProfileComposerLayout.tsx')
  assert.match(layout, /ProfileComposingContext.Provider value=\{open\}/)
  assert.match(layout, /return composing \? null : <>\{children\}<\/>/)
  for (const file of ['components/contacts/LiveContactPanel.tsx', 'components/leads/LeadDetailPanel.tsx']) {
    assert.match(read(file), /<ProfileEntryActions>/)
  }
  const live = read('components/contacts/LiveContactPanel.tsx')
  assert.match(live, /className=\{layoutStyles.communicationContent\}/)
  assert.doesNotMatch(live, /className=\{`\$\{layoutStyles.panelContent\} \$\{layoutStyles.communicationContent\}`\}/)
  const link = read('components/inbox/ConversationComposeLink.tsx')
  assert.match(link, /maxWidth: 'min\(320px, 100%\)'/)
  assert.match(link, /textOverflow: 'ellipsis', whiteSpace: 'nowrap'/)
  assert.match(link, /: destination\}/)
  assert.match(link, /channel === 'email' \? 'Email' : 'SMS'/)
})

test('live email composes in place after required requests settle, preserving verification and send contract', () => {
  const live = read('components/contacts/LiveContactCommunication.tsx')
  assert.match(live, /Promise.allSettled/)
  assert.match(live, /if \(loading \|\| setupLoading\) return <LoadingSkeleton/)
  assert.match(live, /if \(error \|\| setupError\) return <Notice/)
  assert.match(live, /<CommunicationCanvas composeInPlace/)
  assert.doesNotMatch(live, /<SlidePanel/)
  assert.match(live, /expectedContactEmail: target.address/)
  assert.match(live, /if \(locked.current\) return/)
  assert.match(live, /if \(!target\?\.canSend \|\| !mailbox \|\| !sender/)
  assert.match(live, /catch \(error\) \{ setSendError/)
  const workspace = read('components/inbox/Conversations.tsx')
  assert.match(workspace, /embedded && location.channel === 'email' && \(!mailboxesLoaded \|\| !sendersLoaded \|\| !signatureLoaded \|\| !templatesLoaded\)/)
})

test('new contact email never fetches or polls history and split layout expands the existing dialog', () => {
  const live = read('components/contacts/LiveContactCommunication.tsx')
  assert.doesNotMatch(live, /loadConversationEmailPages|Loading conversation|historyLoading|setInterval|setTimeout/)
  assert.match(live, /threads=\{\[\]\}/)
  assert.match(read('components/inbox/Conversations.tsx'), /if \(embedded \|\| !tenantId \|\| !mailboxId \|\| location.view !== 'contacts'\) return/)
  const layout = read('components/inbox/ProfileComposerLayout.tsx')
  assert.match(layout, /mobile \|\| open \? '100dvw' : profileWidth/)
  assert.match(layout, /aria-label="Profile" hidden=\{mobile && open\}/)
  assert.match(layout, /aria-label="Message composer" hidden=\{!open\}/)
  assert.doesNotMatch(layout, /<SlidePanel\s/)
  assert.match(read('components/contacts/LiveContactPanel.tsx'), /visitedChannels\[channel\]/)
})


test('profile workspace has one shared header and composers own H2 Cancel/Send actions', () => {
  const layout = read('components/inbox/ProfileComposerLayout.tsx')
  assert.ok(layout.indexOf('{header}') < layout.indexOf('data-profile-composer-workspace'))
  assert.doesNotMatch(read('components/inbox/ProfileEmailWorkspace.tsx'), /SlidePanelHeader/)
  const toolbar = read('components/inbox/ProfileComposerToolbar.tsx')
  assert.match(toolbar, /<SectionTitle/)
  assert.match(toolbar, /Write email/)
  assert.match(toolbar, /Messaging/)
  assert.match(toolbar, />Cancel<\/Button>/)
  assert.match(read('components/campaigns/ComposePanel.tsx'), /!cancelProfileCompose && <ComposerFooter/)
  assert.match(read('components/inbox/Conversations.tsx'), /!embedded && <header/)
})


test('a send that cannot start says why instead of doing nothing', () => {
  const conversations = read('components/inbox/Conversations.tsx')
  const send = conversations.slice(conversations.indexOf('async function sendEmail('), conversations.indexOf('function discardDraft'))
  // No bare early return may swallow the click.
  assert.doesNotMatch(send, /\n\s{4}if \([^)]*\) return\n/)
  for (const message of ['This email draft is no longer open', 'Add a message before sending', 'Choose the shared academy mailbox', 'An email is already being sent']) {
    assert.ok(send.includes(message), message)
  }
  const bulk = read('components/inbox/ContactBulkComposer.tsx')
  assert.match(bulk, /Recipients could not be verified/)
  assert.match(bulk, /Choose an organisation sender before sending/)
})


test('a disabled Send says which field is blocking it', () => {
  const composer = read('components/inbox/PrototypeEmailComposer.tsx')
  assert.match(composer, /Complete the placeholder/)
  assert.match(composer, /Add a recipient from this account who has an email address/)
  assert.match(composer, /role="status"/)
})
