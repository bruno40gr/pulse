/* eslint-disable @typescript-eslint/no-require-imports -- Reads committed SQL; no database client. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')

// The function declared `email text` next to people.email, so every call that passed
// an address failed with: column reference "email" is ambiguous. 186 of 199 calls
// failed silently in one run. The fix must keep the variable renamed.
test('ensure_family_guardian never declares a variable that shadows people.email', () => {
  const file = 'supabase/migrations/202612041000_fix_ensure_family_guardian_email.sql'
  const sql = fs.readFileSync(path.join(root, file), 'utf8')
  assert.doesNotMatch(sql, /^\s*email text ?:=/m, 'a local variable named email shadows people.email')
  assert.match(sql, /v_email text :=/)
  assert.match(sql, /lower\(btrim\(coalesce\(p\.email, ''\)\)\) = lower\(v_email\)/)
  // One term: the adult on an account is the account holder.
  assert.match(sql, /p_relationship text default 'Account holder'/)
  assert.doesNotMatch(sql, /Account manager/)
})

test('adding an account holder reuses a person already on file', () => {
  const route = fs.readFileSync(path.join(root, 'app/api/contacts/family/route.ts'), 'utf8')
  // manager-create manufactured a second person for an existing adult.
  assert.match(route, /manager-create/)
  assert.match(route, /const kind = existingPersonId \? 'manager-link' : body\.kind/)
  assert.match(route, /ilike\('email', email\)/)
  assert.match(route, /ilike\('first_name', firstName\)\.ilike\('last_name', lastName\)/)
})

test('the family panel writes the account-holder term', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/202612041100_account_holder_term_in_family_changes.sql'), 'utf8')
  assert.match(sql, /'Account holder',false/)
  assert.doesNotMatch(sql, /'Account manager',false/)
})

test('a new import links every named account manager, not only the payer', () => {
  const commit = fs.readFileSync(path.join(root, 'lib/opus-import/commit.ts'), 'utf8')
  assert.match(commit, /sourceName\('AccountManager 1 name'\)/)
  assert.match(commit, /sourceName\('AccountManager 2 name'\)/)
  assert.match(commit, /rpc\('ensure_family_guardian'/)
  assert.match(commit, /p_source: 'opus-import'/)
  // A manager the database refuses is reported on the row, not swallowed.
  assert.match(commit, /account manager not linked/)
})

test('the guardian backfill refuses to install a learner as another family’s holder', () => {
  const script = fs.readFileSync(path.join(root, 'scripts/migrations/ensure-family-guardians.mjs'), 'utf8')
  assert.match(script, /learnerAccount\.has\(matches\[0\]\.id\)/)
  assert.match(script, /matched person is a learner who cannot hold this account/)
  // The hand-repaired Vasquez/Delgado account is never written again.
  assert.match(script, /HELD_ACCOUNTS = new Set\(\['04c23e6a-963e-4443-a794-b34e1076bcb6'\]\)/)
})

test('a roster import attaches the adult its file names', () => {
  const route = fs.readFileSync(path.join(root, 'app/api/contacts/route.ts'), 'utf8')
  // An imported family used to be an account with nobody on it: the account-holder
  // columns named an adult who was never created or linked.
  assert.match(route, /namedFamilyHolders\.push\(\{ accountId: newAccount\.id, name: accountHolderName \|\| '', email: accountHolderEmail \|\| '' \}\)/)
  assert.match(route, /rpc\('ensure_family_guardian'/)
  assert.match(route, /p_source: 'roster-import'/)
  // Only when the file names an adult: without those columns the account is the
  // student, whose own person row does not exist yet.
  assert.match(route, /if \(hasAccountHolder\) namedFamilyHolders\.push/)
  // Linked after every row exists, so an adult who is also in the file is reused.
  assert.ok(route.indexOf('for (const holder of namedFamilyHolders)') > route.indexOf('for (const rows of groups.values())'))
  // A holder the database refuses is reported, never swallowed and never fatal.
  assert.match(route, /roster account holder not linked/)
})

