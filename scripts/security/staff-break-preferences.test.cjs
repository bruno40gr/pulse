#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- Offline staff break preferences. */
/**
 * Break preferences live on the teacher record, where the person they belong to can be asked: whether
 * they take their 10-minute breaks, whether they take their lunch. They are staff work settings, so
 * they are written through the same owner-only path as availability and duties.
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')

const workSettings = () => createHarness().load('lib/staff-work-settings.ts')
const breaks = () => createHarness().load('lib/break-rules.ts')
const setup = { school: [{ id: 'school', values: {} }], teachers: [], services: [], locations: [], policies: [], adminResponsibilities: [] }

test('both break preferences are staff work settings, and each one is a yes or a no', () => {
  assert.ok(workSettings().staffWorkFields.includes('waivesRestBreaks'))
  assert.ok(workSettings().staffWorkFields.includes('waivesMealBreaks'))
  assert.equal(workSettings().staffWorkSettingsError({ waivesRestBreaks: 'yes', waivesMealBreaks: 'no' }, setup), null)
  // Anything else is not an answer to the question the rulebook asks.
  assert.match(workSettings().staffWorkSettingsError({ waivesRestBreaks: 'sometimes' }, setup), /takes their breaks/i)
  assert.match(workSettings().staffWorkSettingsError({ waivesMealBreaks: '' }, setup), /takes their breaks/i)
})

test('the teacher record decides the break: nothing recorded means it is taken', () => {
  const preference = values => JSON.stringify(breaks().breakPreferenceOf(values))
  assert.equal(preference({}), '{"waivesRests":false,"waivesMeals":false}')
  assert.equal(preference(null), '{"waivesRests":false,"waivesMeals":false}')
  assert.equal(preference({ waivesRestBreaks: 'yes', waivesMealBreaks: 'no' }), '{"waivesRests":true,"waivesMeals":false}')
})

test('the staff writer accepts the two preferences and nothing else about breaks', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612080006_staff_break_preferences.sql'), 'utf8')
  assert.match(sql, /'adminResponsibilityIds','waivesRestBreaks','waivesMealBreaks'\]/)
  assert.match(sql, /Invalid break preference/)
  // Duty, eligibility and break preferences never gate on unreconciled teaching commitments, in the
  // write itself or in the calendar-policy check that follows it.
  assert.equal((sql.match(/'adminResponsibilityIds','canPerformAdmin','waivesRestBreaks','waivesMealBreaks'/g) || []).length, 2)
  // Everything that does change scheduling still passes through the existing gate.
  assert.match(sql, /Existing teaching commitments require reconciliation/)
  assert.match(sql, /Existing lessons require this teaching qualification/)
})
