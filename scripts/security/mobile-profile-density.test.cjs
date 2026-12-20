/* eslint-disable @typescript-eslint/no-require-imports -- Offline source regression checks. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const source = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8')

test('mobile Leads uses current status as its editable control and preserves lost confirmation', () => {
  const panel = source('components/leads/LeadDetailPanel.tsx')
  assert.match(panel, /value=\{lead.status\}/)
  assert.match(panel, /actions=\{<>\{!isMobile && statusControls\}<ProfileEntryActions><OverflowMenu label="Lead actions"/)
  assert.match(panel, /stage === 'lost'\) \{ setSection\('overview'\); setLostOpen\(true\)/)
  assert.doesNotMatch(panel, /Change status<\/option>|setStageSelection/)
})

test('mobile Leads keeps communication and metrics horizontal and hides absent read-only fields', () => {
  const panel = source('components/leads/LeadDetailPanel.tsx')
  assert.match(panel, /gridTemplateColumns: 'repeat\(3, minmax\(0, 1fr\)\)'/)
  assert.match(panel, /<div style=\{twoColumnStyle\}>\s*<NotificationCard/)
  assert.match(panel, /if \(hideEmpty && !value.trim\(\)\) return null/)
  assert.match(panel, /HideEmptyFields.Provider value=\{true\}/)
  assert.match(panel, /data-lead-status-bar/)
  assert.match(source('components/leads/LeadsView.tsx'), /gridAutoColumns: 'minmax\(0, 1fr\)'/)
})

test('Members removes mobile sync/import framing and shared table controls remain accessible', () => {
  const contacts = source('app/dashboard/contacts/page.tsx')
  assert.match(contacts, /!isMobile && !loading/)
  assert.match(contacts, /!isMobile && <Button[^\n]+Import Contacts/)
  assert.match(source('components/ui/TableDisplayControls.tsx'), /aria-label=\{label\} title=\{mobile \? label : undefined\}/)
  assert.match(source('components/ui/TablePersonViewToggle.tsx'), /mobile \? individualLabel/)
  assert.match(source('components/ui/TableWorkspaceControls.tsx'), /flexWrap: 'nowrap', maxWidth: '100%', minWidth: 0/)
})