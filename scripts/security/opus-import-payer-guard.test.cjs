/* eslint-disable @typescript-eslint/no-require-imports -- Source check on the payer guard. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const source = fs.readFileSync(path.join(root, 'lib/opus-import/commit.ts'), 'utf8')

test('a payer who is a minor student can never name or hold the family account', () => {
  // The export's payer column can name the student. Two accounts were contaminated that way,
  // so the guard must exist before any account is created or holder linked.
  assert.match(source, /payer_is_minor/)
  const guardAt = source.indexOf('payer_is_minor')
  const accountInsertAt = source.indexOf("from('accounts').insert")
  const holderInsertAt = source.indexOf("from('account_holders').insert")
  assert.ok(guardAt > -1 && accountInsertAt > -1 && holderInsertAt > -1)
  // The guard sits ahead of both writes, so a held row creates no family at all.
  assert.ok(guardAt < accountInsertAt, 'the minor check must run before an account is created')
  assert.ok(guardAt < holderInsertAt, 'the minor check must run before a holder is linked')
})

test('the guard holds the row for review instead of writing', () => {
  const block = source.slice(source.indexOf('payer_is_minor') - 700, source.indexOf('payer_is_minor') + 200)
  assert.match(block, /return 'review'/)
  assert.doesNotMatch(block, /from\('people'\)\.insert/)
  assert.doesNotMatch(block, /from\('accounts'\)\.insert/)
})
