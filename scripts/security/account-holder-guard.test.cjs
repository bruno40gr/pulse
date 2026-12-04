/* eslint-disable @typescript-eslint/no-require-imports -- Source check on the holder guard. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/202612040800_account_holder_must_be_adult.sql'), 'utf8')

test('the guard lives on the table, so every writer is covered', () => {
  // A function-level rule only binds its callers; the connector writes holders directly.
  assert.match(sql, /CREATE TRIGGER account_holder_must_be_adult/i)
  assert.match(sql, /BEFORE INSERT OR UPDATE ON public\.account_holders/i)
  assert.match(sql, /FOR EACH ROW EXECUTE FUNCTION public\.reject_minor_account_holder\(\)/i)
})

test('only minors are refused, and only when creating or promoting', () => {
  assert.match(sql, /s\.is_minor IS TRUE/i)
  assert.match(sql, /Only an adult can be an account holder/i)
  // Insert, swapping a minor in, and promoting a minor are the three refusals.
  assert.match(sql, /IF TG_OP = 'INSERT' THEN/i)
  assert.match(sql, /NEW\.person_id IS DISTINCT FROM OLD\.person_id/i)
  assert.match(sql, /NEW\.is_primary IS TRUE AND OLD\.is_primary IS NOT TRUE/i)
})

test('the three inverted accounts stay repairable', () => {
  // Demoting or replacing an existing minor must not be blocked, or the data could not be fixed.
  const body = sql.slice(sql.indexOf('BEGIN'), sql.indexOf('$function$'))
  assert.doesNotMatch(body, /OLD\.is_primary IS TRUE THEN\s+RAISE/i)
  assert.doesNotMatch(sql, /DELETE FROM public\.account_holders/i)
  assert.doesNotMatch(sql, /UPDATE public\.account_holders/i)
})

test('the guard changes no data and no other table', () => {
  assert.doesNotMatch(sql, /INSERT INTO public\./i)
  assert.doesNotMatch(sql, /UPDATE public\.(people|students|accounts)/i)
  assert.doesNotMatch(sql, /DELETE FROM public\.(people|students|accounts)/i)
  assert.doesNotMatch(sql, /NOT VALID/i)
})
