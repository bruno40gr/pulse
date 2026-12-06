/* eslint-disable @typescript-eslint/no-require-imports -- Shared UI single-source contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { existsSync, readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '../..')
const betaDir = join(root, 'beta-source/components/ui')
const mainDir = join(root, 'components/ui')

/**
 * Every file here is a second copy of a component that also lives in `components/ui`.
 * A shim (`export * from '@/components/ui/X'`) is not a copy and must never be listed.
 *
 * The list is a ledger, not an approval: ODE-69 tracks paying it down. It may only shrink.
 * When you convert one to a shim, delete its line - that is the progress.
 */
const KNOWN_COPIES = [
  'BackControl.tsx',
  'Badge.tsx',
  'DataGridTable.tsx',
  'EmptyState.tsx',
  'FieldGrid.tsx',
  'FieldLabel.tsx',
  'FieldValue.tsx',
  'LoadingButton.tsx',
  'NotesSection.tsx',
  'Notice.tsx',
  'OverflowMenu.tsx',
  'PageContainer.tsx',
  'PageHeader.tsx',
  'PersonName.tsx',
  'RecipientPicker.tsx',
  'SectionTitle.tsx',
  'SlidePanel.tsx',
  'SlidePanelActionBar.tsx',
  'SlidePanelHeader.tsx',
  'StatusBadge.tsx',
]

/** Files that duplicate a main component instead of re-exporting it. */
function duplicates() {
  return readdirSync(betaDir)
    .filter(name => name.endsWith('.tsx'))
    // A shim may carry a comment above its re-export, so read the first real statement.
    .filter(name => {
      const firstStatement = readFileSync(join(betaDir, name), 'utf8')
        .split('\n')
        .map(line => line.trim())
        .find(line => line && !line.startsWith('//') && !line.startsWith('/*') && !line.startsWith('*') && !line.startsWith("'use client"))
      return !(firstStatement || '').startsWith('export *')
    })
    .filter(name => existsSync(join(mainDir, name)))
    .sort()
}

test('no new duplicate of a shared component appears under beta-source', () => {
  const found = duplicates()
  const added = found.filter(name => !KNOWN_COPIES.includes(name))
  assert.deepEqual(added, [], 'import the shared component from components/ui instead of copying it into beta-source')
})

test('the ledger only shrinks, and every line is still a real copy', () => {
  const found = duplicates()
  const stale = KNOWN_COPIES.filter(name => !found.includes(name))
  assert.deepEqual(stale, [], 'this file is no longer a copy - delete its ledger line so the debt reads true')
})

test('the ledger stays sorted, so diffs stay readable', () => {
  assert.deepEqual([...KNOWN_COPIES].sort(), KNOWN_COPIES)
})
