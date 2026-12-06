/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic offline SQL preparation. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { staffSourceRepairSql } = require('./staff-source-repair.cjs')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const fixture = () => ({ tenantId: id(1), mappings: [{ personId: id(2), sourceStaffId: id(3), personMd5: 'a'.repeat(32), expectedSubscriptions: 2 }] })
test('prepares only rollback SQL with locks, stale-state and exact assignment guards', () => {
  const input = fixture(), before = structuredClone(input), sql = staffSourceRepairSql(input)
  assert.ok(sql.endsWith('ROLLBACK;\n'))
  assert.doesNotMatch(sql, /^COMMIT;/m)
  for (const text of ['lock_timeout', 'SHARE ROW EXCLUSIVE', 'person_md5', 'Source identity already owned', 'Reviewed subscription assignments changed']) assert.ok(sql.includes(text))
  assert.deepEqual(input, before)
})
test('rejects malformed, empty, duplicate and unreviewed repair inputs', () => {
  for (const patch of [{ tenantId: "'; COMMIT;--" }, { mappings: [] }, { mappings: null }]) assert.throws(() => staffSourceRepairSql({ ...fixture(), ...patch }))
  for (const patch of [{ personId: '' }, { sourceStaffId: "';" }, { personMd5: '' }, { expectedSubscriptions: 0 }, { expectedSubscriptions: 1.5 }, { approval: true }]) {
    const input = fixture(); Object.assign(input.mappings[0], patch)
    assert.throws(() => staffSourceRepairSql(input))
  }
  for (const key of ['personId', 'sourceStaffId']) {
    const input = fixture(), other = { personId: id(4), sourceStaffId: id(5), personMd5: 'b'.repeat(32), expectedSubscriptions: 1 }
    other[key] = input.mappings[0][key]; input.mappings.push(other)
    assert.throws(() => staffSourceRepairSql(input))
  }
})