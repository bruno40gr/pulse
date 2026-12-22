/* eslint-disable @typescript-eslint/no-require-imports -- Offline follow-up layout checks. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const source = file => fs.readFileSync(path.join(root, file), 'utf8')

test('contact follow-up uses one card and exposes its add/edit action in the header', () => {
  const followUps = source('components/follow-ups/ContactFollowUps.tsx')
  assert.equal(followUps.match(/<DenseSectionPanel/g)?.length, 1)
  assert.doesNotMatch(followUps, /<DenseSectionPanel key=\{row\.id\}/)
  assert.match(followUps, /const openGeneral = general\?\.status === 'open' \? general : null/)
  assert.match(followUps, /openGeneral \? 'Edit follow-up' : 'Add follow-up'/)
  assert.match(followUps, /<div key=\{row\.id\} style=/)
  assert.match(followUps, />Complete<\/Button>/)
})

test('leads notes has a responsive two-column notes/follow-up layout', () => {
  const panel = source('components/leads/LeadDetailPanel.tsx')
  const css = source('components/leads/LeadDetailPanel.module.css')
  assert.match(panel, /className=\{styles\.notesGrid\}/)
  assert.match(panel, /className=\{styles\.notesMain\}/)
  assert.match(panel, /className=\{styles\.notesSide\}/)
  assert.match(css, /@container \(min-width: 760px\)/)
  assert.match(css, /minmax\(0, 1\.65fr\) minmax\(300px, 1fr\)/)
})

test('contact follow-up moves above the long profile sections on narrow screens', () => {
  const layout = source('components/academy/content-studio-prototype/students/AccountProfileLayout.tsx')
  const css = source('components/academy/content-studio-prototype/students/StudentWorkspace.module.css')
  assert.match(layout, /sideFirstOnNarrow\?: boolean/)
  assert.match(layout, /styles\.sideFirstOnNarrow/)
  assert.match(source('components/contacts/LiveContactPanel.tsx'), /<AccountProfileLayout sideFirstOnNarrow/)
  assert.match(css, /@container \(max-width: 759px\) \{[\s\S]*?sideFirstOnNarrow[\s\S]*?order: -1/)
})
