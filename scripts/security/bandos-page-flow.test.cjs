/* eslint-disable @typescript-eslint/no-require-imports -- Source-level UI contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const source = file => readFileSync(resolve(__dirname, '../../', file), 'utf8')

test('BandOS opens a band as a page with breadcrumbs, tabs and a compose level', () => {
  const workspace = source('components/bands/ProductionBandsWorkspace.tsx')
  // The panel is gone for BandOS; Contacts keeps its own quick view.
  assert.doesNotMatch(workspace, /<SlidePanel|SlidePanelHeader|SlidePanelActionBar|SlidePanelContent/)
  assert.match(workspace, /\{ label: 'BandOS', onClick: \(\) => \{ setComposing\(false\); setOpened\(null\) \} \}/)
  assert.match(workspace, /title=\{composing \? 'Compose message' : band\.name\}/)
  assert.match(workspace, /\{!composing && <Tabs scrollable ariaLabel="Band sections"/)
  assert.match(workspace, /if \(band\) return <PageContainer>/)
  assert.match(workspace, /audience="band" inlineComposer/)
})

test('band Communications reuses the Events selection bar and inline composer', () => {
  const communication = source('components/bands/BandCommunications.tsx')
  assert.match(communication, /if \(inlineComposer\) return/)
  assert.match(communication, /'Band communication recipients'/)
  assert.match(communication, /'Select all band members'/)
  assert.match(communication, /TableResultsSlot inset/)
  assert.match(communication, /const eventHistory = inlineComposer/)
})

test('band rows offer the same messaging shortcuts as Events', () => {
  const workspace = source('components/bands/ProductionBandsWorkspace.tsx')
  assert.match(workspace, /label: 'Send SMS', onSelect: \(\) => messageMember\(row\.person_id, 'sms'\)/)
  assert.match(workspace, /label: 'Send email', onSelect: \(\) => messageMember\(row\.person_id, 'email'\)/)
  assert.match(workspace, /setComposeRequest\(\{ key: \+\+messageSequence\.current, contactIds: \[personId\], channel \}\)/)
})
