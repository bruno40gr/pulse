/* eslint-disable @typescript-eslint/no-require-imports -- Isolated settings rendering; no network or database access. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const root = path.join(__dirname, '../..')
const source = fs.readFileSync(path.join(root, 'app/dashboard/settings/SettingsClient.tsx'), 'utf8')
const owner = { isOwner: true, canManageRoles: true, canManageIntegrations: true, canManageBrand: true, canAccessDesignSystem: false, canUpdateCredentials: false, email: 'owner@example.com' }

function render(tab, context = owner, runtime = {}) {
  const loaded = { exports: {} }
  let stateIndex = 0
  // state order: tab, access view, account context, context loading
  const states = [tab, 'roles', context, false]
  const wrapper = ({ children }) => React.createElement('div', null, children)
  const panel = name => function MockPanel() { return React.createElement('section', { 'data-panel': name }, name) }
  const dependencies = {
    react: { ...React, useState: initial => {
      const index = stateIndex++
      const [value, setValue] = React.useState(index < states.length ? states[index] : initial)
      return [value, next => { if (index === 0) runtime.onTab?.(next); setValue(next) }]
    }, ...(runtime.effects ? { useEffect: effect => runtime.effects.push(effect) } : {}) },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) },
    '@/lib/tenant': { getActiveTenantId: () => 'synthetic-tenant', getTenantBrand: () => ({}) },
    '@/lib/account-context-client': { loadAccountContext: async tenant => {
      assert.equal(tenant, 'synthetic-tenant')
      if (runtime.contextError) throw new Error('Account context unavailable')
      return context
    } },
    '@/components/ui': { Button: wrapper, PageContainer: wrapper, PageHeader: () => null, Tabs: () => React.createElement('nav', { 'data-tabs': '' }) },
    '@/components/ui/LoadingSkeleton': { LoadingSkeleton: ({ label }) => React.createElement('div', { role: 'status', 'aria-label': label, 'aria-busy': true }) },
    '@/components/access/AccessManagementClient': { default: panel('access') },
    '@/components/settings/HeadlinerUsagePanel': { default: () => React.createElement('section', null, 'Flyer AI usage') },
    '@/components/settings/settings-styles': { settingsStyles: { inputS: {}, labelS: {}, hintS: {}, cardS: {}, sectionTitleS: {}, sectionSubS: {} } },
    '@/lib/supabase/client': { createClient: () => { throw new Error('No auth calls expected') } },
    '@/lib/display-preferences': {},
    '@/lib/tokens': { interaction: {}, colors: {}, typography: { body: {}, h2: {}, helper: {} }, radius: {}, spacing: {} },
  }
  for (const name of ['GmailConnections', 'PersonalEmailSignoff', 'OrganisationEmailSettings', 'EmailSignatureSettings']) {
    dependencies[`@/components/settings/${name}`] = { default: panel(name) }
  }
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new vm.Script(code).runInNewContext({ module: loaded, exports: loaded.exports, URLSearchParams, document: { getElementById: () => null }, window: { location: { search: runtime.search || '', hash: '' } }, fetch: async () => ({ ok: true, json: async () => context }), require: id => {
    if (!(id in dependencies)) throw new Error(`Unexpected dependency: ${id}`)
    return dependencies[id]
  } })
  return renderToStaticMarkup(React.createElement(loaded.exports.default))
}


test('My account keeps personal preferences and nothing organizational', () => {
  const html = render('account')
  const panels = [...html.matchAll(/data-panel="([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(panels, ['EmailSignatureSettings'])
})

test('Integrations holds connections, sender configuration and flyer usage', () => {
  const html = render('integrations')
  assert.ok(html.includes('Twilio'))
  for (const name of ['GmailConnections', 'OrganisationEmailSettings']) assert.ok(html.includes(`data-panel="${name}"`), name)
  assert.ok(html.includes('Flyer AI usage'))
  assert.ok(!html.includes('data-panel="EmailSignatureSettings"'), 'Personal signature stays personal')
  // Provider spend is ours, not the school's: admins with integration access do not see it.
  const admin = render('integrations', { ...owner, isOwner: false })
  assert.ok(!admin.includes('Flyer AI usage'))
})

test('Brand is not a settings destination any more', () => {
  const html = render('brand')
  assert.ok(!html.includes('Logo on white'))
  assert.ok(!html.includes('Reference designs'))
})

test('Access is one destination holding both roles and permissions', () => {
  const html = render('access')
  assert.ok(html.includes('data-tabs'))
  assert.ok(html.includes('data-panel="access"'))
})

test('Data management owns destructive work and links the import history', () => {
  const html = render('data')
  assert.ok(html.includes('Danger zone'))
  assert.ok(html.includes('Type RESET to confirm'))
  assert.ok(html.includes('/dashboard/imports'))
})

test('Settings access fails closed when account context cannot load', async () => {
  const effects = [], tabs = []
  render('account', owner, { search: '?tab=roles', effects, contextError: true, onTab: tab => tabs.push(tab) })
  effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(tabs, [])
})

test('Settings ignores account context returned after unmount', async () => {
  const effects = [], tabs = []
  render('account', owner, { search: '?tab=roles', effects, onTab: tab => tabs.push(tab) })
  const cleanup = effects[0]()
  cleanup()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(tabs, [])
})

test('Settings defaults to My account and follows only authorized deep links', async () => {
  for (const [search, context, expected] of [
    ['', owner, 'account'],
    ['?tab=account', owner, 'account'],
    ['?tab=roles', owner, 'access'],
    ['?tab=permissions', owner, 'access'],
    ['?tab=integrations', owner, 'integrations'],
    ['?tab=data', owner, 'data'],
    ['?tab=brand', owner, 'account'],
    ['?tab=unknown', owner, 'account'],
    ['?tab=roles', { ...owner, canManageRoles: false }, 'account'],
    ['?tab=data', { ...owner, canManageRoles: false }, 'account'],
    ['?tab=integrations', { ...owner, canManageIntegrations: false }, 'account'],
  ]) {
    const effects = [], tabs = []
    render('account', context, { search, effects, onTab: tab => tabs.push(tab) })
    effects[0]()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(tabs, [expected], search || 'no requested tab')
  }
})

test('brand lives in its own module and does not depend on the settings client', () => {
  const brandTab = fs.readFileSync(path.join(root, 'components/settings/BrandTab.tsx'), 'utf8')
  assert.match(brandTab, /export function BrandTab/)
  assert.doesNotMatch(brandTab, /SettingsClient/)
  const page = fs.readFileSync(path.join(root, 'app/dashboard/content/brand/page.tsx'), 'utf8')
  assert.match(page, /from '@\/components\/settings\/BrandTab'/)
  assert.doesNotMatch(page, /SettingsClient/)
  assert.doesNotMatch(source, /export function BrandTab/)
})

test('the flyer usage endpoint refuses anyone but the owner, server side', () => {
  const route = fs.readFileSync(path.join(root, 'app/api/website-content/flyer/usage/route.ts'), 'utf8')
  assert.match(route, /access\.context\?\.roleKey !== 'owner'/, 'Owner check runs after authorization')
  assert.match(route, /Owner access required\./)
  assert.match(route, /PERMISSIONS\.tenantSettingsManage/, 'Authorization still requires the settings permission first')
})
