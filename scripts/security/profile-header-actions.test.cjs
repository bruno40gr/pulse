/* eslint-disable @typescript-eslint/no-require-imports -- Offline UI contract checks. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const source = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8')

test('contact header owns secondary actions without changing existing gates or delete workflow', () => {
  const panel = source('components/contacts/LiveContactPanel.tsx')
  assert.match(panel, /OverflowMenu label="Contact actions"/)
  assert.match(panel, /label: 'Edit contact'[^\n]+disabled: !capabilities.edit \|\| saving/)
  assert.match(panel, /label: 'Delete contact'[^\n]+destructive: true, separator: true[^\n]+setDeleteOpen\(true\)/)
  assert.match(panel, /label: `View as \$\{name\}`[^\n]+setComingSoonFeature\('Impersonate'\)/)
  assert.match(panel, /!fundingOnly && !teacherScoped \? <ProfileEntryActions><OverflowMenu/)
  assert.ok(panel.includes('const canEmail = !invalidEmail && !simulated'))
  assert.ok(panel.includes('disabled={!canEmail || saving}'))
  assert.ok(panel.includes('const canSms = !invalidPhone'))
  assert.ok(panel.includes('disabled={!canSms || saving}'))
  assert.match(panel, /badge=\{person \? <><ContactRelationshipBadges/)
})

test('lead header keeps current status editable and all conditional transitions intact', () => {
  const panel = source('components/leads/LeadDetailPanel.tsx')
  assert.match(panel, /value=\{lead.status\}/)
  assert.match(panel, /actions=\{<>\{!isMobile && statusControls\}<ProfileEntryActions><OverflowMenu label="Lead actions"/)
  assert.match(panel, /stage === 'lost'\) \{ setSection\('overview'\); setLostOpen\(true\)/)
  assert.match(panel, /workspaceAdapter.onBandEnrollment\(lead.contact\?\.id \|\| '', lead.payload.band_id\)/)
  assert.match(panel, /if \(await onPatch\(\{ status: 'lost', payload: \{ lost_reason: lostReason \}/)
  assert.match(panel, /label: 'Send enrollment request', disabled: saving \|\| Boolean\(renderEditor\)/)
})

test('shared overflow supports destructive separation and skips disabled items for keyboard navigation', () => {
  const menu = source('components/ui/OverflowMenu.tsx')
  assert.match(menu, /role="separator"/)
  assert.match(menu, /disabled=\{item.disabled\}/)
  assert.match(menu, /\[role="menuitem"\]:not\(:disabled\)/)
  assert.match(menu, /item.destructive \? \{ color: colors.error \}/)
})