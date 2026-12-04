/* eslint-disable @typescript-eslint/no-require-imports -- Offline assertions on SQL text. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const sql = readFileSync(resolve(__dirname, '../../supabase/migrations/202612040700_ensure_family_guardian.sql'), 'utf8')
const report = readFileSync(resolve(__dirname, '../../scripts/migrations/ensure-family-guardians.mjs'), 'utf8')

// The same rule the function applies: letters and digits, lower case, single spaces.
const nameKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

test('guardians are matched exactly, never fuzzily', () => {
  // A wrong link moves a parent into another household. Duplicates can be merged;
  // a silent mis-link cannot be detected later.
  assert.doesNotMatch(sql, /similarity|levenshtein|trigram|soundex|metaphone/i)
  assert.doesNotMatch(sql, /ilike/i)
  assert.equal(nameKey('Steve Romero') === nameKey('Stevie Romero'), false)
  assert.equal(nameKey('Erik Diaz') === nameKey('Eric Diaz'), false)
  // Punctuation and spacing do not create a new person.
  assert.equal(nameKey('  collin   M. franks '), nameKey('Collin M Franks'))
})

test('the function only creates and links, and never rewrites data', () => {
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.ensure_family_guardian\(/)
  assert.match(sql, /INSERT INTO public\.people/)
  assert.match(sql, /INSERT INTO public\.account_holders/)
  assert.doesNotMatch(sql, /UPDATE\s+public\./i)
  assert.doesNotMatch(sql, /DELETE\s+FROM/i)
  // A family never gains a second primary holder, and only a holderless one gets one.
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM public\.account_holders[\s\S]*account_id = p_account\)\)/)
  // More than one candidate is an error, not a guess.
  assert.match(sql, /More than one person has this email/)
  assert.match(sql, /More than one person has this name/)
})

test('the function is callable only by the service role', () => {
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.ensure_family_guardian\([^)]*\) FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.ensure_family_guardian\([^)]*\) TO service_role/)
})

test('the dry run reports near names but never links them', () => {
  // Near matches exist only in the printed report...
  assert.match(report, /withinOneEdit/)
  assert.match(report, /near names that stay separate/)
  // ...while the plan is decided by strict equality on email or name.
  assert.match(report, /peopleByEmail\.get\(email\) \|\| \[\]/)
  assert.match(report, /peopleByName\.get\(nameKey\(entry\.name\)\) \|\| \[\]/)
  // Nothing writes without --apply.
  assert.match(report, /const APPLY = process\.argv\.includes\('--apply'\)/)
  assert.match(report, /if \(!APPLY\) \{[\s\S]*process\.exit\(0\)/)
})
