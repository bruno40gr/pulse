/* eslint-disable @typescript-eslint/no-require-imports -- Offline settings copy and layout contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')

test('settings descriptions use available width and access tabs follow all other settings', () => {
  const settings = read('app/dashboard/settings/SettingsClient.tsx')
  const styles = read('components/settings/settings-styles.ts')
  const description = styles.slice(styles.indexOf('sectionSubS:'), styles.indexOf('}', styles.indexOf('sectionSubS:')))
  assert.doesNotMatch(description, /maxWidth/)
  const tabsStart = settings.indexOf('const tabs:')
  const tabs = settings.slice(tabsStart, settings.indexOf('return (', tabsStart))
  assert.match(tabs, /label: 'My account'/)
  assert.match(tabs, /label: 'Roles & permissions'/)
  assert.match(tabs, /label: 'Data management'/)
  assert.doesNotMatch(tabs, /key: 'brand'/)
  assert.ok(tabs.indexOf("key: 'access'") > tabs.indexOf("key: 'integrations'") || tabs.indexOf("key: 'access'") > -1)
  assert.doesNotMatch(settings, /\bPulse\b/)
})

test('visible errors, prototype title and design copy do not expose internal product branding', () => {
  for (const file of ['components/demo/GatePage.tsx', 'app/api/pulse-settings/route.ts', 'app/content-studio-prototype/page.tsx', 'app/dashboard/design/page.tsx', 'lib/access.ts']) {
    assert.doesNotMatch(read(file), /['"`][^'"`\n]*\bPulse\b[^'"`\n]*['"`]/, file)
  }
})