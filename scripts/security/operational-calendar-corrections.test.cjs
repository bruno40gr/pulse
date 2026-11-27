/* eslint-disable @typescript-eslint/no-require-imports -- Local migration contract guards; behavior is rehearsed in isolated PostgreSQL. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/202611240002_operational_calendar_corrections.sql'), 'utf8')
const previewMigration = readFileSync(resolve(__dirname, '../../supabase/migrations/202611240003_operational_calendar_preview.sql'), 'utf8')
test('operational reads require current tenant-local source evidence without cancelling history', () => {
  const reader = previewMigration.split('CREATE FUNCTION public.preview_operational_calendar_correction')[0]
  assert.match(reader, /e\.status = 'active' AND e\.custom_fields->>'status' = 'active'/)
  for (const key of ['subscription_id', 'source_client_id', 'source_staff_id', 'external_id']) assert.ok(reader.includes(`->>'${key}'`))
  assert.match(reader, /st\.id = s\.student_id/)
  assert.match(reader, /Source ownership or active lifecycle requires review/)
  assert.match(reader, /LOCK TABLE public\.tenant_memberships/)
  assert.doesNotMatch(reader, /(?:UPDATE|DELETE FROM|INSERT INTO) public\./)
})
test('preview/apply wrappers remain invoker-only and unavailable to runtime roles', () => {
  assert.doesNotMatch(previewMigration.replace(/--[^\n]*/g, ''), /GRANT\s+EXECUTE|SECURITY\s+DEFINER/i)
  assert.match(previewMigration, /FROM PUBLIC, anon, authenticated, service_role/)
  assert.match(previewMigration, /EXCEPTION WHEN SQLSTATE 'P0C01'/)
  assert.match(previewMigration, /p_preview_fingerprint IS DISTINCT FROM preview->>'fingerprint'/)
  assert.match(previewMigration, /evidence_fingerprint/)
})
test('operational correction storage is isolated from the historical snapshot and has no runtime grants', () => {
  assert.doesNotMatch(migration, /student_calendar_snapshots|academy_workspaces|GRANT\s+EXECUTE|SECURITY\s+DEFINER/i)
  for (const table of ['series', 'segments', 'occurrences', 'changes']) {
    assert.ok(migration.includes(`ALTER TABLE public.operational_calendar_${table} ENABLE ROW LEVEL SECURITY`))
  }
  assert.match(migration, /FROM PUBLIC, anon, authenticated, service_role/)
})
test('operational correction writer cannot update other domain owners or rewrite source provenance', () => {
  assert.doesNotMatch(migration, /(?:UPDATE|DELETE FROM|INSERT INTO) public\.(?:enrollments|people|students|instructors|leads|invoices|payments|tenant_memberships)\b/)
  assert.doesNotMatch(migration, /SET\s+source_(?:evidence|subscription_id|client_id|staff_id)\s*=/)
  assert.match(migration, /prior\.after_revision <> s\.revision/)
  assert.match(migration, /prior\.after_image IS DISTINCT FROM before_state/)
  assert.match(migration, /WHERE NOT operational_calendar_occurrences\.is_exception/)
})
test('regeneration counts retained pre-effective occurrences and exceptions against their original Sunday week', () => {
  assert.match(migration, /ex\.series_id = p_series AND \(ex\.is_exception OR ex\.original_date < effective\)/)
  assert.match(migration, /ex\.original_date - extract\(dow FROM ex\.original_date\)::integer =\s*d::date - extract\(dow FROM d\)::integer/)
})