// The contact reset deletes everything in a workspace. It is audited, not assumed.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')
const route = fs.readFileSync(path.join(root, 'app/api/contacts/reset/route.ts'), 'utf8')
const settings = fs.readFileSync(path.join(root, 'app/dashboard/settings/SettingsClient.tsx'), 'utf8')

test('the reset endpoint requires the delete permission on the named workspace', () => {
  assert.match(route, /requirePermission\(request, tenantId, PERMISSIONS\.contactsDelete\)/)
  assert.doesNotMatch(route, /DEFAULT_TENANT_ID/)
})

test('the reset endpoint refuses a request that does not name its workspace', () => {
  assert.match(route, /if \(!tenantId\) return NextResponse\.json\(\{ error: 'Choose the workspace to reset\.' \}, \{ status: 400 \}\)/)
})

test('the reset endpoint still demands the typed confirmation', () => {
  assert.match(route, /body\?\.confirm !== 'RESET'/)
})

test('destructive work sits in Data management, not in Integrations', () => {
  const integrations = settings.slice(settings.indexOf('{tab === \'integrations\''), settings.indexOf('{tab === \'data\''))
  assert.doesNotMatch(integrations, /DangerZone/)
  const data = settings.slice(settings.indexOf('{tab === \'data\''))
  assert.match(data, /<DangerZone/)
  assert.match(data, /href="\/dashboard\/imports"/)
})
