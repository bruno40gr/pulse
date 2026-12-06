/* eslint-disable @typescript-eslint/no-require-imports -- Source contract for the calendar correction route. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const route = fs.readFileSync(path.join(__dirname, '../../app/api/academy/operational-calendar/corrections/route.ts'), 'utf8')

test('calendar changes go through the owner-authorized gateway', () => {
  assert.match(route, /supabaseAdmin\.rpc\('operational_calendar_gateway'/)
  // Calling the implementation or the apply wrapper directly would skip the
  // membership check the gateway performs as SECURITY DEFINER.
  assert.doesNotMatch(route, /rpc\('correct_operational_calendar'/)
  assert.doesNotMatch(route, /rpc\('apply_operational_calendar_correction'/)
})

test('only the school owner or an admin may change the calendar, behind the existing flag', () => {
  assert.match(route, /role !== 'owner' && role !== 'admin'/)
  assert.match(route, /ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true'/)
  assert.match(route, /allowDemo: false/)
})

test('a change is reviewed before it is applied', () => {
  assert.match(route, /const actions = \['preview', 'apply', 'cancel'\] as const/)
  assert.match(route, /action === 'preview' \? base : \[\.\.\.base, 'preview_fingerprint'\]/)
  assert.match(route, /\^\[a-f0-9\]\{64\}\$/)
  assert.match(route, /Review the change again before applying it\./)
  assert.match(route, /p_preview_fingerprint: action === 'preview' \? null : body\.preview_fingerprint/)
})

test('a cancellation goes through the credit-aware wrapper, never around it', () => {
  assert.match(route, /action === 'cancel'\s*\n\s*\? await supabaseAdmin\.rpc\('cancel_lesson_with_credit'/)
  // The wrapper applies through the gateway first, so authorization and the
  // fingerprint stay the ones production already enforces.
  assert.match(route, /: await supabaseAdmin\.rpc\('operational_calendar_gateway'/)
  // A move must never travel down the path that can mint a credit.
  assert.match(route, /body\.patch as Record<string, unknown>\)\.status !== 'cancelled'/)
  assert.match(route, /A cancellation must cancel the lesson\./)
})

test('same-origin JSON only, with a bounded body', () => {
  assert.match(route, /Cross-origin calendar changes are not allowed\./)
  assert.match(route, /content-type'\)\?\.split\(';'\)\[0\]\.trim\(\)\.toLowerCase\(\) !== 'application\/json'/)
  assert.match(route, /raw\.length > 60000/)
})

test('a refusal the caller can act on is returned as 409, never a silent success', () => {
  // The messages moved into one shared module so every caller answers the same way.
  const refusals = fs.readFileSync(path.join(__dirname, '../../lib/calendar-refusals.ts'), 'utf8')
  assert.match(refusals, /'Calendar resource overlap': \{ error: '[^']+', status: 409 \}/)
  assert.match(refusals, /'Stale calendar revision': \{ error: '[^']+', status: 409 \}/)
  assert.match(refusals, /'Calendar preview changed; review again': \{ error: '[^']+', status: 409 \}/)
  // And the route must ask that module rather than deciding for itself.
  assert.match(route, /calendarRefusal\(error\.message/)
  assert.match(route, /refusal\.status/)
  // An unrecognised database error must not read as success.
  assert.match(route, /if \(!data\) return reply\(\{ error:/)
})
