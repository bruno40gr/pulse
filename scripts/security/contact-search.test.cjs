/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic route fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const route = 'app/api/contacts/search/route.ts'
const people = [
  { id: '10000000-0000-4000-8000-000000000001', tenant_id: HEAD, first_name: 'Collin', last_name: 'Franks', email: 'collin@example.test', phone: '(925) 532-7712', notes_history: [{ text: 'private' }], custom_fields: { secret: true } },
  { id: '10000000-0000-4000-8000-000000000002', tenant_id: HEAD, first_name: 'Jamie', last_name: 'Franks', email: 'jamie@example.test', phone: null },
  { id: '10000000-0000-4000-8000-000000000003', tenant_id: HEAD, first_name: 'Aiden', last_name: 'Franks', email: null, phone: null },
]

function setup(options = {}) {
  const h = createHarness()
  const grants = options.grants ?? ['contacts.read']
  h.setScenario({
    actor: options.anonymous ? null : { personId: 'staff', displayName: 'Staff' },
    fixtures: {
      tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'staff', role_id: 'r', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'r', tenant_id: HEAD, key: 'staff' }],
      permissions: grants.map(key => ({ id: key, key })),
      role_permissions: grants.map(key => ({ role_id: 'r', permission_id: key })),
      people: options.foreign ? people.map(person => ({ ...person, tenant_id: DEMO })) : people,
    },
    errors: options.failure ? { people: { message: 'private synthetic failure' } } : {},
  })
  return h
}
const call = (h, query = 'franks collin', extra = '') => h.load(route).GET(new Request(`https://synthetic.invalid/api/contacts/search?tenant=${HEAD}&q=${encodeURIComponent(query)}${extra}`))

test('search returns thin rows only, one filter per term, and reports truncation', async () => {
  const h = setup()
  const response = await call(h, 'franks collin', '&limit=2')
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.truncated, true)
  assert.equal(body.contacts.length, 2)
  // The family pickers link a student against the revision they were shown, so the row
  // carries its id and revision — and nothing else the roster would have added.
  for (const row of body.contacts) assert.deepEqual(Object.keys(row).sort(), ['email', 'family_revision', 'first_name', 'id', 'last_name', 'phone', 'student_id'])
  assert.equal(body.contacts.some(row => 'notes_history' in row || 'custom_fields' in row), false)
  const query = h.getQueries().find(entry => entry.table === 'people')
  assert.match(query.filters.find(([method]) => method === 'select')[1], /students\(/)
  assert.doesNotMatch(query.filters.find(([method]) => method === 'select')[1], /students!inner/)
  const orFilters = query.filters.filter(([method]) => method === 'or')
  assert.equal(orFilters.length, 2)
  assert.ok(orFilters.every(([, expression]) => /first_name\.ilike/.test(expression) && /phone\.ilike/.test(expression)))
  assert.ok(query.filters.some(([method, key, value]) => method === 'eq' && key === 'tenant_id' && value === HEAD))
})

test('a students-only search keeps people who have a student record and their revision', async () => {
  const h = setup()
  const response = await call(h, 'franks', '&students=1')
  assert.equal(response.status, 200)
  const query = h.getQueries().find(entry => entry.table === 'people')
  assert.match(query.filters.find(([method]) => method === 'select')[1], /students!inner\(id,family_revision\)/)
  const body = await response.json()
  assert.equal(body.contacts[0].family_revision, 0)
})

test('an empty query never reads the database', async () => {
  const h = setup()
  const response = await call(h, '   ')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { contacts: [], truncated: false })
  assert.equal(h.getQueries().some(entry => entry.table === 'people'), false)
})

test('search terms cannot inject PostgREST operators', async () => {
  const h = setup()
  await call(h, 'franks,*()"')
  const query = h.getQueries().find(entry => entry.table === 'people')
  const expression = query.filters.find(([method]) => method === 'or')[1]
  assert.equal(/[*()"]/.test(expression), false)
})

test('missing permission and cross-tenant searches never read contacts', async () => {
  for (const [options, expected] of [[{ grants: [] }, 403], [{ anonymous: true }, 401]]) {
    const h = setup(options)
    assert.equal((await call(h)).status, expected)
    assert.equal(h.getQueries().some(entry => entry.table === 'people'), false)
  }
  const foreign = setup({ foreign: true })
  const response = await call(foreign)
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).contacts, [])
})

test('a database failure returns a generic error', async () => {
  const h = setup({ failure: true })
  const response = await call(h)
  assert.equal(response.status, 503)
  assert.doesNotMatch(JSON.stringify(await response.json()), /private synthetic failure/)
})

test('searching a person returns their whole family', () => {
  const { readFileSync } = require('node:fs')
  const { resolve } = require('node:path')
  const page = readFileSync(resolve(__dirname, '../../app/dashboard/contacts/page.tsx'), 'utf8')
  // Families, not bare people: a student's row needs the account that names it.
  assert.match(page, /page_size: '100', query: term/)
  // The filter on screen applies to the search: with "Show only active students &
  // families" on, an inactive family must not come back.
  assert.doesNotMatch(page, /delete searchFilters\.active_only/)
  assert.match(page, /filters: JSON\.stringify\(searchFilters\)/)
  // The assistant may not overrule that filter either.
  assert.match(page, /\.filter\(row => matchesContactFilters\(row, searchFilters\)\)/)
  assert.match(page, /\/api\/contacts\/families\?\$\{params\}/)
  assert.match(page, /setPagedGroups\(data\.groups\)/)
  // The browse effect yields while a search owns the table, so a page reload
  // cannot overwrite the results.
  assert.match(page, /if \(searchActive\) \{ setLoading\(false\); return \}/)
  assert.match(page, /refreshToken, searchActive, JSON\.stringify\(appliedFilters\)\]/)
  // A failed search says so instead of quietly showing the whole roster.
  const handler = page.slice(page.indexOf('const handleSearch'), page.indexOf('const clearSearch'))
  assert.match(handler, /setSearchError\(e instanceof Error \? e\.message/)
  assert.doesNotMatch(handler, /loadFullRoster/)
})

test('the assistant answers a zero result, not a filter doing its job', () => {
  const { readFileSync } = require('node:fs')
  const { resolve } = require('node:path')
  const page = readFileSync(resolve(__dirname, '../../app/dashboard/contacts/page.tsx'), 'utf8')
  const handler = page.slice(page.indexOf('const handleSearch'), page.indexOf('const clearSearch'))
  // Zero results asks the same question once with the filter dropped: if people match
  // there, the filter hid them and the assistant is never consulted.
  assert.match(handler, /const unfiltered = await fetch\(`\/api\/contacts\/families\?\$\{withoutFilters\}`/)
  assert.match(handler, /if \(Number\(unfilteredBody\?\.total\) > 0\)/)
  assert.ok(handler.indexOf('unfilteredBody') < handler.indexOf("fetch('/api/ai-filter'"),
    'the filter is ruled out before the assistant is asked')
  // With no filter on, a zero result still reaches the assistant.
  assert.match(handler, /if \(Object\.keys\(searchFilters\)\.length\)/)
})

test('typos and accents still find the same family', () => {
  const { createHarness: harvester } = require('./synthetic-harness.cjs')
  const { matchesSearchQuery } = harvester().load('lib/fuzzy-match.ts')
  const person = 'Collin Franks collin.m.franks@gmail.com (925) 532-7712'
  // One wrong or missing letter is forgiven from four letters up.
  assert.equal(matchesSearchQuery(person, 'Colin'), true)
  assert.equal(matchesSearchQuery('Faith Sanchez', 'Sanches'), true)
  assert.equal(matchesSearchQuery('Faith Sanchez', 'Sánchez'), true)
  assert.equal(matchesSearchQuery('Faith Sanchez', 'Fayth'), true)
  // Short fragments stay literal instead of fuzzing into everything.
  assert.equal(matchesSearchQuery('Zoe Morgan', 'Zq'), false)
  // Numbers are exact, and a phone number still matches by digits.
  assert.equal(matchesSearchQuery(person, '7712'), true)
  assert.equal(matchesSearchQuery(person, '7713'), false)
  // Two edits on a short surname would drag in other families.
  assert.equal(matchesSearchQuery('Collin Franks', 'Franco'), false)
  assert.equal(matchesSearchQuery('Collin Franks', 'nobodyhere'), false)
})

test('the family search uses the fuzzy matcher, not a literal substring', () => {
  const { readFileSync } = require('node:fs')
  const { resolve } = require('node:path')
  const source = readFileSync(resolve(__dirname, '../../lib/contact-family-page.ts'), 'utf8')
  assert.match(source, /from .{0,4}\/fuzzy-match/)
  assert.match(source, /matchesSearchTerm, searchTokens/)
  assert.match(source, /matchesSearchTerm\(searchText\(member\), term\)/)
  assert.doesNotMatch(source, /searchText\(member\)\.includes\(term\)/)
})
