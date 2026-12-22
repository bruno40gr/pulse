/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic route fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const root = path.resolve(__dirname, '../..')

function load(file) {
  const exports = {}
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const localRequire = id => id.startsWith('.')
    ? load(path.posix.join(path.posix.dirname(file), `${id}.ts`))
    : id.startsWith('@/lib/') ? load(`lib/${id.slice('@/lib/'.length)}.ts`) : {}
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, module: { exports }, require: localRequire })
  return exports
}
const { buildFamilyPage } = load('lib/contact-family-page.ts')
const person = (id, first, last, extra = {}) => ({ id, tenant_id: HEAD, first_name: first, last_name: last, email: null, phone: null, custom_fields: {}, ...extra })

test('a family page groups one person once, keeps pagination and filters by name', () => {
  const rows = [
    person('collin', 'Collin', 'Franks', { is_student: true, student_id: 's1', account_id: 'shell', account_holder_person_id: 'collin', account_holders: [{ person_id: 'collin', account_id: 'shell', name: 'Collin Franks' }] }),
    person('aiden', 'Aiden', 'Franks', { is_student: true, student_id: 's2', account_id: 'franks', account_holder_person_id: 'collin', account_holders: [{ person_id: 'collin', account_id: 'franks', name: 'Collin Franks' }] }),
    person('zoe', 'Zoe', 'Morgan', { is_student: true, student_id: 's3', account_id: 'morgan', account_holder_name: 'Morgan family' }),
  ]
  const page = buildFamilyPage(rows, 1, 25)
  assert.equal(page.total, 2)
  const franks = page.groups.find(group => group.memberIds.includes('aiden'))
  assert.deepEqual([...franks.memberIds].sort(), ['aiden', 'collin'])
  assert.equal(page.groups.filter(group => group.memberIds.includes('collin')).length, 1)
  assert.deepEqual([...buildFamilyPage(rows, 2, 1).groups.flatMap(group => group.memberIds)].sort(), ['zoe'])
  assert.equal(buildFamilyPage(rows, 1, 25, 'morgan').total, 1)
  assert.equal(buildFamilyPage(rows, 1, 25, 'nobody').total, 0)
  assert.equal(buildFamilyPage(rows, 1, 25, 'collin franks').groups.length, 1)
})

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
      people: [
        { id: 'collin', tenant_id: HEAD, first_name: 'Collin', last_name: 'Franks', email: 'collin@example.test', phone: null, custom_fields: {}, notes_history: [{ text: 'private' }] },
        { id: 'aiden', tenant_id: HEAD, first_name: 'Aiden', last_name: 'Franks', email: null, phone: null, custom_fields: {} },
        { id: 'zoe', tenant_id: HEAD, first_name: 'Zoe', last_name: 'Morgan', email: null, phone: null, custom_fields: {} },
      ],
      students: [
        { id: 's1', tenant_id: HEAD, person_id: 'collin', account_id: 'shell' },
        { id: 's2', tenant_id: HEAD, person_id: 'aiden', account_id: 'franks' },
        { id: 's3', tenant_id: HEAD, person_id: 'zoe', account_id: 'morgan' },
      ],
      accounts: [{ id: 'shell', tenant_id: HEAD, name: 'Collin Franks' }, { id: 'franks', tenant_id: HEAD, name: 'Franks family' }, { id: 'morgan', tenant_id: HEAD, name: 'Morgan family' }],
      account_holders: [{ account_id: 'franks', tenant_id: HEAD, person_id: 'collin', is_primary: true, relationship: 'Parent' }],
      family_account_links: [],
      instructors: [{ id: 'teacher-collin', tenant_id: HEAD, person_id: 'collin' }],
      enrollments: options.enrollments ?? [{ id: 'e1', tenant_id: HEAD, student_id: 's2', instrument: 'Piano', service_type: 'private', plan_name: null, session_name: null, instructor_person_id: null }],
      funding_cases: options.funding ?? [],
    },
    errors: options.failure ? { people: { message: 'private synthetic failure' } } : {},
  })
  return h
}
const call = (h, search = '') => h.load('app/api/contacts/families/route.ts').GET(new Request(`https://synthetic.invalid/api/contacts/families?tenant=${HEAD}${search}`))

test('the endpoint returns grouped families, thin people, and page-only enrollments', async () => {
  const h = setup()
  const response = await call(h, '&page_size=1')
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.total, 2)
  assert.equal(body.groups.length, 1)
  assert.equal(body.page, 1)
  assert.equal(body.page_size, 1)
  const contact = body.contacts.find(row => row.id === 'aiden')
  assert.equal('notes_history' in contact, false)
  assert.deepEqual(contact.profile_enrollments.map(enrollment => enrollment.instrument), ['Piano'])
  assert.deepEqual([...body.contacts.map(row => row.id)].sort(), ['aiden', 'collin'])
  // Enrollments are read once for the tenant (the filters need them); only the
  // page's people travel back in the response.
  assert.ok(h.getQueries().some(entry => entry.table === 'enrollments'))
  assert.equal(body.contacts.some(row => row.id === 'zoe'), false)
})

test('the family page answers the edit capabilities the table gates on', async () => {
  // Regression: the table reads these headers to enable Edit Contact, notes and the
  // family editor. This route answered none of them, so every contact opened read-only.
  const withoutManage = await call(setup())
  assert.equal(withoutManage.headers.get('x-contacts-can-edit'), 'false')
  const withManage = await call(setup({ grants: ['contacts.read', 'contacts.manage', 'notes.read'] }))
  assert.equal(withManage.headers.get('x-contacts-can-edit'), 'true')
  assert.equal(withManage.headers.get('x-contacts-can-read-notes'), 'true')
  assert.equal(withManage.headers.get('x-contacts-can-edit-notes'), 'false')
})

test('a contact carries the same relationship badges as the flat endpoint', async () => {
  // Regression: this route fed the table on default browse and search, but sent
  // enrollments without a status and no badges, so every badge disappeared.
  const h = setup({ enrollments: [
    { id: 'e1', tenant_id: HEAD, student_id: 's2', status: 'active', instrument: 'Piano', service_type: 'private', plan_name: 'Monthly - Piano', session_name: null, instructor_person_id: null },
    { id: 'e2', tenant_id: HEAD, student_id: 's3', status: 'ended', instrument: 'Drums', service_type: 'private', plan_name: null, session_name: null, instructor_person_id: null },
    { id: 'e3', tenant_id: HEAD, student_id: 's3', status: 'ended', instrument: null, service_type: 'studio booking', plan_name: null, session_name: null, instructor_person_id: null },
  ] })
  const body = await (await call(h)).json()
  assert.deepEqual(Array.from(body.contacts.find(row => row.id === 'aiden').relationship_badges), ['Enrolled'])
  assert.deepEqual(Array.from(body.contacts.find(row => row.id === 'aiden').profile_enrollments, e => e.status), ['active'])
  assert.equal(body.contacts.find(row => row.id === 'zoe').profile_enrollments.length, 0)
  assert.deepEqual(Array.from(body.contacts.find(row => row.id === 'zoe').profile_ended_enrollments, e => e.id), ['e2'])
  assert.deepEqual(Array.from(body.contacts.find(row => row.id === 'zoe').relationship_badges), ['Disenrolled', 'Service client'])
  assert.deepEqual(Array.from(body.contacts.find(row => row.id === 'collin').relationship_badges), [])
})

test('unauthorized or unpermitted callers never read contacts', async () => {
  for (const [options, expected] of [[{ anonymous: true }, 401], [{ grants: [] }, 403]]) {
    const h = setup(options)
    assert.equal((await call(h)).status, expected)
    assert.equal(h.getQueries().some(entry => entry.table === 'people'), false)
  }
})

test('a database failure returns a generic error', async () => {
  const h = setup({ failure: true })
  const response = await call(h)
  assert.equal(response.status, 503)
  assert.doesNotMatch(JSON.stringify(await response.json()), /private synthetic failure/)
})

test('a family page can be sorted by name and filtered by client status', () => {
  const rows = [
    person('aiden', 'Aiden', 'Franks', { is_student: true, student_id: 's2', account_id: 'franks', client_status: 'active', account_holder_name: 'Franks family' }),
    person('zoe', 'Zoe', 'Morgan', { is_student: true, student_id: 's3', account_id: 'morgan', client_status: 'inactive', account_holder_name: 'Morgan family' }),
  ]
  assert.deepEqual([...buildFamilyPage(rows, 1, 25, { sort: 'name' }).groups.map(group => group.name)], ['Franks family', 'Morgan family'])
  assert.deepEqual([...buildFamilyPage(rows, 1, 25, { sort: 'name_desc' }).groups.map(group => group.name)], ['Morgan family', 'Franks family'])
  assert.equal(buildFamilyPage(rows, 1, 25, { status: 'active' }).total, 1)
  assert.deepEqual([...buildFamilyPage(rows, 1, 25, { status: 'active' }).groups.map(group => group.name)], ['Franks family'])
  assert.equal(buildFamilyPage(rows, 1, 25, { status: 'member' }).total, 0)
  assert.equal(buildFamilyPage(rows, 1, 25, { query: 'morgan', status: 'active' }).total, 0)
})

test('server filters use the table matcher, so totals agree with the drawer', async () => {
  const filtered = async filters => {
    const h = setup()
    const response = await h.load('app/api/contacts/families/route.ts').GET(new Request(
      `https://synthetic.invalid/api/contacts/families?tenant=${HEAD}&filters=${encodeURIComponent(JSON.stringify(filters))}`))
    return { status: response.status, body: await response.json() }
  }
  const piano = await filtered({ program: 'Piano' })
  assert.equal(piano.status, 200)
  assert.equal(piano.body.total, 1)
  // The filter decides which families match. The family's own adults travel with it, so
  // the row can be headed by its account holder instead of falling back to the child —
  // they are not matched by the filter, they are part of the family it matched.
  assert.deepEqual([...piano.body.groups.flatMap(group => group.memberIds)].sort(), ['aiden', 'collin'])
  assert.equal((await filtered({ program: 'Violin' })).body.total, 0)
  assert.equal((await filtered({ funded: 'yes' })).body.total, 0)
  assert.equal((await filtered({ age_min: '99' })).body.total, 0)
  // Malformed or oversized filter input is ignored rather than fatal.
  const bad = await filtered({ program: 'x'.repeat(500) })
  assert.equal(bad.status, 200)
  assert.equal(bad.body.total, 2)
})
test('an archived funding case is not funding, and the database is asked to leave it out', async () => {
  // Regression: the families endpoint read every funding case, archived ones included,
  // while the flat endpoint excluded them. The same family could read as funded in the
  // table and not in the panel, and the `funded` filter disagreed between views.
  const h = setup({
    funding: [
      { id: 'live', tenant_id: HEAD, student: { person_id: 'aiden' } },
      { id: 'archived', tenant_id: HEAD, archived_at: '2026-11-01T00:00:00+00:00', student: { person_id: 'zoe' } },
    ],
  })
  const response = await call(h, `&filters=${encodeURIComponent(JSON.stringify({ funded: 'yes' }))}`)
  assert.equal(response.status, 200)
  const body = await response.json()
  // Only the live case funds a family, so only the family it belongs to matches.
  assert.equal(body.total, 1)
  assert.deepEqual([...body.groups.flatMap(group => group.memberIds)].sort(), ['aiden', 'collin'])
  // The exclusion happens in the query, so an archived row never leaves the database.
  const read = h.getQueries().find(entry => entry.table === 'funding_cases')
  assert.ok(read, 'funding cases must still be read for the badge')
  assert.ok(read.filters.some(([method, column, value]) => method === 'is' && column === 'archived_at' && value === null),
    'the funding read must ask for live cases only')
})

test('a page read asks each table once, so no read is repeated', async () => {
  // Seven independent reads used to run four, then three in series: two round trips
  // spent waiting on nothing. This pins that each table is asked exactly once per
  // page, so a stray second read shows up here.
  const h = setup()
  assert.equal((await call(h)).status, 200)
  const tables = h.getQueries().map(entry => entry.table)
  for (const table of ['people', 'students', 'accounts', 'account_holders', 'instructors', 'enrollments', 'funding_cases']) {
    assert.equal(tables.filter(name => name === table).length, 1, `${table} must be read once per page request`)
  }
})



test('a page size above the selector maximum is capped, not rejected', async () => {
  const h = setup()
  const response = await h.load('app/api/contacts/families/route.ts').GET(new Request(`https://synthetic.invalid/api/contacts/families?tenant=${HEAD}&page_size=250`))
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.equal(body.page_size, 250)
  const huge = await h.load('app/api/contacts/families/route.ts').GET(new Request(`https://synthetic.invalid/api/contacts/families?tenant=${HEAD}&page_size=100000`))
  assert.equal((await huge.json()).page_size, 250)
  assert.equal((await h.load('app/api/contacts/families/route.ts').GET(new Request(`https://synthetic.invalid/api/contacts/families?tenant=${HEAD}&page_size=0`))).status, 200)
})

test('a student match returns the family that names the row', () => {
  const rows = [
    person('jamie', 'Jamie', 'Franks', { account_id: 'franks', account_holder_person_id: 'jamie', account_holders: [{ person_id: 'jamie', account_id: 'franks', name: 'Jamie Franks' }] }),
    person('collin', 'Collin', 'Franks', { is_student: true, student_id: 's1', account_id: 'franks', account_holder_person_id: 'jamie', account_holders: [{ person_id: 'jamie', account_id: 'franks', name: 'Jamie Franks' }] }),
    person('aiden', 'Aiden', 'Franks', { is_student: true, student_id: 's2', account_id: 'franks', account_holder_person_id: 'jamie', account_holders: [{ person_id: 'jamie', account_id: 'franks', name: 'Jamie Franks' }] }),
    person('zoe', 'Zoe', 'Morgan', { is_student: true, student_id: 's3', account_id: 'morgan' }),
  ]
  // Searching a dependent's first name alone must still produce a named family row.
  const byStudent = buildFamilyPage(rows, 1, 100, { query: 'Collin' })
  assert.equal(byStudent.total, 1)
  assert.deepEqual([...byStudent.groups[0].memberIds].sort(), ['aiden', 'collin', 'jamie'])
  assert.equal(byStudent.groups[0].parentId, 'jamie')
  // A holder-less person still returns their own row; the table falls back to them.
  const lone = buildFamilyPage(rows, 1, 100, { query: 'Zoe' }).groups[0]
  assert.deepEqual([...lone.memberIds], ['zoe'])
  assert.equal(lone.parentId, null)
})

test('the account email and phone on a family row are searchable', () => {
  // The row shows the account's name, email and phone, so typing any of them has to
  // find the family. Only the name used to be in the search text, so the address and
  // number on screen matched nothing.
  const rows = [
    person('ava', 'Ava', 'Gutierrez', { is_student: true, student_id: 's1', account_id: 'gutierrez',
      account_holder_name: 'Cecilia Gutierrez', account_holder_email: 'cecilia.gtrrz@gmail.com', account_holder_phone: '+19166779907' }),
  ]
  for (const query of ['cecilia gutierrez', 'cecilia.gtrrz@gmail.com', '9166779907', '916-677-9907']) {
    assert.equal(buildFamilyPage(rows, 1, 25, { query }).total, 1, `${query} must find the family`)
  }
  assert.equal(buildFamilyPage(rows, 1, 25, { query: 'nobody@example.com' }).total, 0)
})

test('an active filter never breaks a page holding a person with no status', () => {
  const rows = [
    person('pat', 'Pat', 'One', { client_status: 'active', is_student: true, student_id: 's1', account_id: 'one' }),
    person('sam', 'Sam', 'Two', { client_status: null, is_student: true, student_id: 's2', account_id: 'two' }),
  ]
  // The drawer applies active_only by default; a null status must narrow, not throw.
  assert.equal(buildFamilyPage(rows, 1, 10, { filters: { active_only: 'true' } }).total, 1)
  assert.equal(buildFamilyPage(rows, 1, 10, { filters: {} }).total, 2)
})

test('a name search finds a contact who has no student record', () => {
  const rows = [
    person('collin', 'Collin', 'Franks'),
    person('aiden', 'Aiden', 'Franks', { is_student: true, student_id: 's1', client_status: 'active' }),
  ]
  // Searching a name answers "where is this person", so it finds them...
  assert.equal(buildFamilyPage(rows, 1, 10, { query: 'collin' }).total, 1)
  // ...while the implicit active-only default would hide them entirely, which is
  // why the table drops that default for a search.
  assert.equal(buildFamilyPage(rows, 1, 10, { query: 'collin', filters: { active_only: 'true' } }).total, 0)
})

test('a teacher is returned with their instructor id so the badge can render', async () => {
  const h = setup()
  const body = await (await call(h)).json()
  const collin = body.contacts.find(row => row.id === 'collin')
  const aiden = body.contacts.find(row => row.id === 'aiden')
  assert.equal(collin.staff_id, 'teacher-collin')
  assert.equal(aiden.staff_id, null)
})

test('the page reports the people in every matching family, not only the page', () => {
  // "117 contacts" was one page's people read as the whole roster. The total has to
  // travel with the page so the count can say "117 of 200".
  const rows = [
    person('collin', 'Collin', 'Franks', { account_id: 'franks' }),
    person('aiden', 'Aiden', 'Franks', { is_student: true, student_id: 's1', account_id: 'franks', account_holder_person_id: 'collin', account_holders: [{ person_id: 'collin', account_id: 'franks', name: 'Collin Franks' }] }),
    person('zoe', 'Zoe', 'Morgan', { is_student: true, student_id: 's2', account_id: 'morgan' }),
  ]
  const page = buildFamilyPage(rows, 1, 1)
  assert.equal(page.total, 2)
  assert.equal(page.groups.length, 1)
  assert.equal(page.people_total, 3)
  assert.equal(buildFamilyPage(rows, 2, 1).people_total, 3)
  assert.equal(buildFamilyPage(rows, 1, 10, { query: 'nobody' }).people_total, 0)
})

test('a family whose holder was never created still names its adult', async () => {
  const body = await (await call(setup())).json()
  const zoe = body.contacts.find(row => row.id === 'zoe')
  // An explicit empty account_holders list is authoritative ("there are no holders"),
  // so sending one hid the adult the account still names: the family rendered with only
  // its student. Omitting the key lets the table show the saved account summary.
  assert.equal('account_holders' in zoe, false)
  assert.equal(zoe.account_holder_name, 'Morgan family')
  // A family with a real holder row still sends it, so no holder is ever invented.
  const aiden = body.contacts.find(row => row.id === 'aiden')
  assert.deepEqual(aiden.account_holders.map(holder => holder.person_id), ['collin'])
})

test('the endpoint sends the filtered people total with the page', async () => {
  const body = await (await call(setup(), '&page_size=1')).json()
  assert.equal(body.total, 2)
  assert.equal(body.people_total, 3)
  assert.equal(body.groups.length, 1)
})

test('a request without a page size gets the table default, not a quarter page', async () => {
  const body = await (await call(setup())).json()
  assert.equal(body.page_size, 100)
})

test('a co-holder who is a real person gets a row in the family', () => {
  const source = fs.readFileSync(path.join(root, 'app/dashboard/contacts/page.tsx'), 'utf8')
  // A second adult saved against the account was invisible: only display-only summaries
  // became rows, so a co-holder with a person record never appeared at all.
  assert.match(source, /const coHolderRows = holders\.filter\(holder => holder\.person_id && holder\.person_id !== holderPerson\?\.id/)
  assert.match(source, /\.\.\.coHolderRows\.map\(holder => \(\{/)
  // The endpoint has to carry somewhere to reach them.
  const route = fs.readFileSync(path.join(root, 'app/api/contacts/families/route.ts'), 'utf8')
  assert.match(route, /email: personById\.get\(String\(holder\.person_id\)\)\?\.email/)
  assert.match(route, /phone: personById\.get\(String\(holder\.person_id\)\)\?\.phone/)
})

test('a filter chooses which families match, it does not delete their adults', () => {
  // An account holder has no student row, so the active filter removed both adults from
  // the very family they hold: no parent could be found, the family was headed by the
  // child, and the co-holder vanished from the list.
  const rows = [
    person('athena', 'Athena', 'Fiorentino', { is_student: true, student_id: 's1', account_id: 'fam', client_status: 'member',
      account_holder_person_id: 'kat',
      account_holders: [{ person_id: 'kat', account_id: 'fam', name: 'Kat Fiorentino' }, { person_id: 'aisha', account_id: 'fam', name: 'Aisha Fiorentino' }] }),
    person('kat', 'Kat', 'Fiorentino', { account_id: null }),
    person('aisha', 'Aisha', 'Fiorentino', { account_id: null }),
  ]
  const page = buildFamilyPage(rows, 1, 10, { filters: { active_only: 'true' } })
  assert.equal(page.total, 1)
  assert.equal(page.groups[0].parentId, 'kat', 'the primary holder heads her family')
  assert.deepEqual([...page.groups[0].memberIds].sort(), ['aisha', 'athena', 'kat'])

  // The filter still decides which families are shown: an inactive family stays hidden.
  const inactive = [
    person('ava', 'Ava', 'Gutierrez', { is_student: true, student_id: 's2', account_id: 'g', client_status: 'prospect',
      account_holder_person_id: 'cec', account_holders: [{ person_id: 'cec', account_id: 'g', name: 'Cecilia Gutierrez' }] }),
    person('cec', 'Cecilia', 'Gutierrez', {}),
  ]
  assert.equal(buildFamilyPage(inactive, 1, 10, { query: 'cecilia', filters: { active_only: 'true' } }).total, 0)
  assert.equal(buildFamilyPage(inactive, 1, 10, { query: 'cecilia' }).total, 1)
})

test('opening a contact never strips the holder wiring off its list row', () => {
  const source = fs.readFileSync(path.join(root, 'app/dashboard/contacts/page.tsx'), 'utf8')
  // The single-contact payload has no holder link; merging it wholesale made the adults
  // disappear from the list behind the panel.
  assert.match(source, /account_holder_person_id: person\.account_holder_person_id \?\? row\.account_holder_person_id/)
  assert.match(source, /Array\.isArray\(person\.account_holders\) && person\.account_holders\.length/)
})

test('an account holder is labelled in the list, not only in the panel', () => {
  const source = fs.readFileSync(path.join(root, 'app/dashboard/contacts/page.tsx'), 'utf8')
  assert.match(source, /const holderBadge = <Badge size="sm" variant="neutral">Account holder<\/Badge>/)
  assert.match(source, /badge: isAccountHolder \? holderBadge : undefined/)
  const table = fs.readFileSync(path.join(root, 'components/contacts/FamilyListTable.tsx'), 'utf8')
  assert.match(table, /\{member\.badge\}/)
})

test('one relationship list, and the database accepts exactly it', () => {
  const lib = fs.readFileSync(path.join(root, 'lib/family-relationships.ts'), 'utf8')
  // The list lives once. The panel, the API gate and the function all point at it, so the
  // panel can never offer a choice the save refuses.
  const panel = fs.readFileSync(path.join(root, 'components/contacts/LiveFamilyManagement.tsx'), 'utf8')
  assert.match(panel, /import \{ DEPENDENT_RELATIONSHIPS \} from '@\/lib\/family-relationships'/)
  assert.doesNotMatch(panel, /const DEPENDENT_RELATIONSHIPS = \[/)
  const route = fs.readFileSync(path.join(root, 'app/api/contacts/family/route.ts'), 'utf8')
  // The gate normalises onto that list instead of keeping its own copy.
  assert.match(route, /normaliseRelationship\(/)
  assert.doesNotMatch(route, /'Parent \/ guardian', 'Other responsible adult'/)
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/202612041300_one_relationship_list.sql'), 'utf8')
  for (const value of ['Self', 'Child', 'Spouse', 'Sibling', 'Grandchild', 'Friend', 'Other']) {
    assert.ok(lib.includes(`'${value}'`), `${value} is declared in the one list`)
    assert.ok(sql.includes(`'${value}'`), `${value} is accepted by the database`)
  }
  // An importer no longer guesses a relationship it was never told.
  const importer = fs.readFileSync(path.join(root, 'lib/opus-import/commit.ts'), 'utf8')
  assert.doesNotMatch(importer, /relationship: 'Dependent'/)
})

test('a lead records the same relationship list as the family panel', () => {
  const editor = fs.readFileSync(path.join(root, 'components/leads/LeadStudentsEditor.tsx'), 'utf8')
  // Leads used to offer Parent/Guardian/Self/Other while the panel offered
  // Child/Spouse/Sibling/Other: two vocabularies for the same question.
  assert.match(editor, /import \{ DEPENDENT_RELATIONSHIPS, SELF_RELATIONSHIP, normaliseRelationship \} from '@\/lib\/family-relationships'/)
  assert.match(editor, /DEPENDENT_RELATIONSHIPS\.map\(value => <option key=\{value\} value=\{value\}>\{value\}<\/option>\)/)
  assert.doesNotMatch(editor, /<option value="parent">Parent<\/option>/)
  // A lead saved under the old words still shows its own value instead of a blank.
  assert.match(editor, /!normaliseRelationship\(student\.relationship_to_contact\)/)
})

test('the count under the table reports the filtered total', () => {
  const source = fs.readFileSync(path.join(root, 'app/dashboard/contacts/page.tsx'), 'utf8')
  assert.match(source, /pagedPeopleTotal/)
  assert.ok(source.includes(' of ${pagedPeople} '), 'the count names the filtered people total')
  assert.ok(source.includes(' of ${pagedTotal} '), 'the family count names the filtered family total')
  // The page's own length may never be the whole count again.
  assert.doesNotMatch(source, /TableResultCount>\{`\$\{displayed\.length\}/)
})
