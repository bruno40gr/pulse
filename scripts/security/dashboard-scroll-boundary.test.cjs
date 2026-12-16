/* eslint-disable @typescript-eslint/no-require-imports -- Offline dashboard CSS contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('dashboard boundary uses its canvas token and suppresses root bounce without disabling scrolling', () => {
  const css = read('app/globals.css')
  assert.match(read('app/dashboard/layout.tsx'), /className="dashboard-shell"/)
  assert.match(read('lib/interaction-theme.ts'), /\['--dashboard-background', colors.background\]/)
  const rule = css.match(/html:has\(\.dashboard-shell\),\s*body:has\(\.dashboard-shell\)\s*\{([^}]+)\}/)
  assert.ok(rule)
  assert.match(rule[1], /background: var\(--dashboard-background\)/)
  assert.doesNotMatch(rule[1], /overscroll-behavior/)
  assert.match(css, /html:has\(\.dashboard-shell\)\s*\{\s*overscroll-behavior-y: none;/)
  assert.doesNotMatch(rule[1], /overflow|position|height/)
})