/* eslint-disable @typescript-eslint/no-require-imports -- Offline School Setup round trips. */
const test = require('node:test')
const assert = require('node:assert/strict')
const h = require('./synthetic-harness.cjs').createHarness()
const { bulkPlanStates, mergeServiceValues, ownPriceChoices, newDiscountCondition, evaluateDiscount } = h.load('lib/school-setup-content.ts')
const { readCatalogueSettings, withCatalogueSettings } = h.load('lib/catalogue-settings.ts')
const { createAcademyWorkspaceProjection } = h.load('lib/academy/academy-workspace-projection.ts')
const { createAcademyWorkspaceWriter } = h.load('lib/academy/academy-workspace-writer.ts')
const { subscriptionRate, classCatalogueRate } = h.load('lib/contact-subscription-rate.ts')
const rates = rows => JSON.stringify(rows.map(([minutes, price]) => ({ minutes, price: String(price) })))
const legacy = { name: 'Cello', durations: '30, 60', formats: '["private"]', levelIds: '["level1"]', scheduling: '["Recurring appointments"]' }
const assign = values => mergeServiceValues(values, { planIds: ['monthly'] })

test('assigning a model records the displayed school price and keeps service exceptions', () => {
  assert.equal(assign(legacy).ownPrice, ownPriceChoices[0])
  assert.equal(mergeServiceValues(legacy, { formats: ['semi'] }).ownPrice, undefined)
  assert.equal(mergeServiceValues(legacy, { planIds: [] }).ownPrice, undefined)
  const own = { ...legacy, ownPrice: ownPriceChoices[1], durationPrices: rates([[30,35],[60,35]]) }
  assert.deepEqual({ ...assign(own) }, { ...own, planIds: '["monthly"]' })
})

test('bulk plan checkboxes show all, some and none independently of service order', () => {
  const services = [['monthly'], ['monthly', 'single']].map(ids => ({ values: { planIds: JSON.stringify(ids) } }))
  const plans = ['monthly', 'single', 'other'].map(id => ({ id }))
  for (const rows of [services, [...services].reverse()]) {
    assert.deepEqual({ ...bulkPlanStates(rows, plans) }, { monthly: true, single: 'mixed', other: false })
  }
})

test('bulk plan edits replay only changed checkboxes on each selected service', () => {
  const own = { ...legacy, planIds: '["single","archived"]', ownPrice: ownPriceChoices[1], durationPrices: rates([[30,64],[60,96]]) }
  const add = { initialPlanIds: [], planIds: ['monthly'] }
  assert.deepEqual({ ...mergeServiceValues(legacy, add) }, { ...legacy, planIds: '["monthly"]', ownPrice: ownPriceChoices[0] })
  const updated = mergeServiceValues(own, add)
  assert.deepEqual({ ...updated }, { ...own, planIds: '["single","archived","monthly"]' })
  assert.deepEqual(mergeServiceValues(updated, add), updated)
  const remove = { initialPlanIds: ['monthly','other'], planIds: ['other'] }
  assert.deepEqual({ ...mergeServiceValues(updated, remove) }, own)
  assert.deepEqual({ ...mergeServiceValues(legacy, { ...remove, formats: ['semi'] }) }, { ...legacy, formats: '["semi"]' })
})

const seed = () => ({ revision: 1, state: {
  snapshot: { data: { accounts: [{ id: 'payer', agreements: [{ rate: '17' }] }], students: [], lessons: [] }, makeups: {} },
  setup: { teachers: [], locations: [], policies: [], services: [{ id: 'solo', values: legacy }, { id: 'room', values: { name: 'Studio' } }] },
} })
const rule = (id, amount, tuitionScope) => ({ id, name: id, amount, unit: '%', match: 'all', tuitionScope,
  conditions: [newDiscountCondition(id, tuitionScope ? 'status' : 'familyStudents')] })

function workspace(db) {
  function open(tenant) {
    const projection = createAcademyWorkspaceProjection(db[tenant].state)
    const writer = createAcademyWorkspaceWriter({ tenant, ...db[tenant], prepareState: projection.persist,
      onSaved: projection.acknowledge, onStatus() {}, onError: assert.fail,
      request: async (url, init) => {
        assert.equal(url, `/api/academy/workspace?tenant=${tenant}`)
        const { revision, state } = JSON.parse(init.body)
        assert.equal(revision, db[tenant].revision)
        db[tenant] = { revision: revision + 1, state }
        return Response.json({ revision: revision + 1 })
      } })
    return { setup: projection.state.setup, save: setup => writer.save({ ...projection.state, setup }) }
  }
  return open
}

test('one instrument retains format and length through enrollment and legacy school pricing', async () => {
  const { lessonFormats, serviceDurations, selection } = h.load('lib/school-setup-content.ts')
  const { enrollmentProposal } = h.load('lib/enrollment/native-enrollment.ts')
  const { schoolTerms } = h.load('lib/contact-school-cycle.ts')
  const db = { north: seed() }
  const open = workspace(db)
  const { setup, save } = open('north')
  setup.services[0].values = assign({ ...legacy, formats: '["private","semi"]' })
  setup.plans = [{ id: 'monthly', values: { kind: 'Subscription', basis: 'Per scheduled lesson', cadence: 'Monthly',
    first: 'Full amount', fee: '0', deposit: '0', price: '40', durationPrices: rates([[30,40],[60,80]]) } }]
  assert.equal(await save(withCatalogueSettings(setup, { version: 1, enabledLevels: ['level1'], materials: [], discounts: [],
    discountPolicy: { combination: 'best', order: 'percentage-first' } }, {})), true)
  const saved = open('north').setup
  const service = saved.services[0]
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
  const person = { id: id(1), firstName: 'Test', lastName: 'Student', email: 'student@example.test', phone: '', birthday: '1990-01-01' }
  const school = { revision: db.north.revision, services: saved.services, through_date: '2027-01-31', blocks: [], occurrences: [],
    teachers: [{ id: id(2), name: 'Tutor' }], rooms: [{ location_id: 'site', room_id: 'room', capacity: 3, service_ids: [service.id] }] }
  const quote = row => schoolTerms({ month: '2027-01-01', revision: school.revision, settings: saved.school[0].values.catalogueSettings,
    services: saved.services, plans: saved.plans, expected: 1, rows: [row] }).rows[0]
  const choices = []
  for (const format of selection(service.values.formats)) for (const minutes of serviceDurations(service.values)) {
    const lesson = { id: 'lesson', serviceId: service.id, service: lessonFormats.find(item => item.id === format).label,
      levelId: 'level1', duration: String(minutes), teacher: 'Tutor', start: '2027-01-04', time: '10:00', frequency: 'Monthly subscription' }
    const draft = { contact: person, student: person, additionalStudents: [], payment: 'later', consent: {}, lessons: [lesson] }
    const [sent] = enrollmentProposal({ draft }, school, id(3), { lesson: { enrollment: id(4), series: id(5) } }).lessons
    choices.push([sent.service_id, sent.format, sent.duration_minutes])
    const row = { account: 'payer', student: sent.student_key, enrollment: sent.enrollment_id, service: sent.service_id,
      format: sent.format, minutes: String(sent.duration_minutes), level: sent.level_id, plan: 'monthly', linked: true,
      terms: false, complete: true, lessons: [] }
    // This legacy plan has only standard rates. The plan is supplied separately from enrollment.
    assert.equal(quote(row).catalogueRate?.amountCents, minutes === 30 ? 4000 : 8000)
    for (const change of [{ format: 'group' }, { minutes: '45' }, { terms: true }]) {
      assert.equal(quote({ ...row, ...change }).status, 'review')
    }
  }
  assert.deepEqual(choices, [['solo','private',30], ['solo','private',60], ['solo','semi-private',30], ['solo','semi-private',60]])
  assert.deepEqual(db.north.state.snapshot, seed().state.snapshot)
})

test('two schools reopen independent prices, policies and eligibility with no load writes or agreement changes', async () => {
  const db = { north: seed(), south: seed() }
  const open = workspace(db)
  const exceptions = [['Band','group',60,35], ['Little Rockers','group',45,25], ['Tiny Keys group','group',45,35], ['Tiny Keys private','private',30,40], ['Duo','semi',30,35]]
  for (const tenant of ['north','south']) {
    const { setup, save } = open(tenant)
    assert.equal(await save(setup), true)
    assert.equal(db[tenant].revision, 1)
    const north = tenant === 'north'
    setup.plans = [{ id: 'monthly', values: { kind: 'Subscription', basis: 'Per scheduled lesson', cadence: 'Monthly', first: 'Full amount', fee: '0', deposit: '0', price: '40', durationPrices: rates([[30,north ? 40 : 56],[60,80]]) } }]
    setup.services[0].values = assign(setup.services[0].values)
    if (north) for (const [name,format,minutes,price] of exceptions) setup.services.push({ id: name, values: assign({
      ...legacy, name, formats: JSON.stringify([format]), durations: String(minutes), ownPrice: ownPriceChoices[1], durationPrices: rates([[minutes,price]]),
    }) })
    assert.equal(await save(withCatalogueSettings(setup, { version: 1, enabledLevels: ['level1'], materials: [],
      discounts: north ? [rule('Extra','10','additional'),rule('Teacher','50','teacher')] : [rule('Siblings','7')],
      discountPolicy: { combination: north ? 'best' : 'combine', order: 'percentage-first' },
    }, {})), true)
  }
  const before = JSON.stringify(db.south)
  const { setup, save } = open('north')
  const settings = readCatalogueSettings(setup)
  settings.discounts[0].name = 'Second and later'
  assert.equal(await save(withCatalogueSettings(setup, settings, {})), true)
  const reopened = open('north').setup
  const { discounts, discountPolicy } = readCatalogueSettings(reopened)
  assert.equal(discounts[0].name, 'Second and later')
  assert.equal(discountPolicy.combination, 'best')
  for (const [i, scope] of ['additional','teacher'].entries()) {
    assert.equal(discounts[i].tuitionScope, scope)
    const facts = { status: 'active', familyStudents: '1' }
    assert.equal(evaluateDiscount(discounts[i], facts), 'missing-data')
    assert.equal(evaluateDiscount(discounts[i], facts, { [scope]: true }), 'eligible')
    assert.equal(evaluateDiscount(discounts[i], facts, { [scope]: false }), 'not-eligible')
  }
  for (const [service,format,minutes,price] of [['solo','private',30,40],['solo','private',60,80],...exceptions]) {
    const request = { service, minutes, level: 'level1', plan: 'monthly' }
    const rate = format === 'private' ? subscriptionRate(reopened, request) : classCatalogueRate(reopened, request, format)
    assert.equal(rate?.amountCents, price * 100, service)
  }
  assert.equal(JSON.stringify(db.south), before)
  const other = open('south').setup
  assert.equal(readCatalogueSettings(other).discountPolicy.combination, 'combine')
  assert.equal(readCatalogueSettings(other).discounts[0].conditions[0].field, 'familyStudents')
  assert.equal(subscriptionRate(other, { service:'solo', minutes:30, level:'level1', plan:'monthly' })?.amountCents, 5600)
  for (const { state } of Object.values(db)) {
    assert.deepEqual(state.snapshot, seed().state.snapshot)
    assert.deepEqual(state.setup.services[1], seed().state.setup.services[1])
  }
})

test('format edits survive reopening without changing other lengths, tenants or agreements', async () => {
  const { editFormatPrices, lessonRatesFor, normalizePricing } = h.load('lib/school-setup-content.ts')
  const db = { north: seed(), south: seed() }, open = workspace(db)
  const other = JSON.stringify(db.south)
  for (const price of ['70', '73', '70']) {
    const { setup, save } = open('north')
    setup.services[0].values = assign({ ...legacy, formats: '["private","semi"]' })
    const plan = setup.plans?.[0]?.values || { kind: 'Subscription', basis: 'Per scheduled lesson', cadence: 'Monthly', first: 'Full amount', fee: '0', deposit: '0', price: '40', durationPrices: rates([[30,40],[60,80]]) }
    setup.plans = [{ id: 'monthly', values: normalizePricing(editFormatPrices(plan, 'semi', rates([[30,35],[60,price]]))) }]
    assert.equal(await save(setup), true)
    const saved = open('north').setup.plans[0].values
    assert.equal(JSON.stringify(['private','semi'].flatMap(format => lessonRatesFor(saved,format).map(row => row.price))), JSON.stringify(['40','80','35',price]))
    assert.deepEqual(db.north.state.snapshot, seed().state.snapshot)
    assert.deepEqual(db.north.state.setup.services[1], seed().state.setup.services[1])
    assert.equal(JSON.stringify(db.south), other)
  }
})

test('format tables fail closed, including absent non-private rows and conflicting suggestions', () => {
  const { lessonRatesFor, setupAreas, validateSetup, servicePricePrefill, missingLessonPrice, servicePriceDraft, savedServicePricing } = h.load('lib/school-setup-content.ts')
  const area = setupAreas.find(area => area.id === 'services')
  const row = { format:'semi', minutes:30, price:'35' }
  const values = { ...assign(legacy), formats:'["private","semi"]', ownPrice:ownPriceChoices[1], durationPrices:rates([[30,40],[60,80]]) }
  const partial = { ...values, formatDurationPrices:JSON.stringify([row]) }
  assert.match(validateSetup(area,partial), /60 minutes/)
  assert.equal(lessonRatesFor(partial,'semi').length,1)
  assert.equal(lessonRatesFor(partial,'group').length,0)
  assert.equal(lessonRatesFor(partial,'private')[1].price,'80')
  for (const invalid of ['{','[]','null',JSON.stringify([row,row]), ...[{format:'semi-private'},{price:35},{price:'1.234'},{minutes:4},{minutes:481},{minutes:30.5}].map(change => JSON.stringify([{...row,...change}]))]) {
    const bad = { ...values, formatDurationPrices:invalid }
    assert.ok(validateSetup(area,bad))
    assert.equal(lessonRatesFor(bad,'private').length,0)
  }
  const plan = {id:'monthly',values:{kind:'Subscription',basis:'Per scheduled lesson',durationPrices:values.durationPrices,formatDurationPrices:JSON.stringify([row,{...row,minutes:60,price:'70'}])}}
  const school = savedServicePricing({...partial,ownPrice:ownPriceChoices[0]})
  assert.equal('formatDurationPrices' in school,false)
  assert.equal(missingLessonPrice(school,plan.values),null)
  const draft = servicePriceDraft(school,[plan])
  assert.equal(lessonRatesFor(draft,'semi')[1].price,'70')
  assert.equal(mergeServiceValues(draft,{planIds:[]}).formatDurationPrices,draft.formatDurationPrices)
  assert.equal(servicePriceDraft(draft,[]).formatDurationPrices,draft.formatDurationPrices)
  const second = {id:'other',values:{...plan.values,durationPrices:rates([[30,55],[60,80]])}}
  for (const links of [['monthly','other'],['other','monthly']]) {
    const service = {...school,planIds:JSON.stringify(links)}
    assert.equal(servicePricePrefill(service,[plan,second])[0].price,'')
    assert.equal(servicePricePrefill(service,[plan,second],'semi')[0].price,'35')
  }
})

test('school levels apply to every lesson without replacing unrelated levels or prices', async () => {
  const { levelIds, hasSchoolLevel, setupAreas, validateSetup } = h.load('lib/school-setup-content.ts')
  const area = setupAreas.find(item => item.id === 'services')
  const db = { north: seed() }, open = workspace(db)
  const { setup, save } = open('north')
  const lessons = ['Band','Little Rockers','Cello'].map((name,index) => ({ id:name, values:assign({ ...legacy, name,
    formats:index === 2 ? '["private","semi"]' : '["group"]', levelIds:JSON.stringify([levelIds[index % 2]]),
    ownPrice:ownPriceChoices[1], durationPrices:rates([[30,40],[60,80]]) }) }))
  for (const {values} of lessons) {
    for (const level of levelIds) assert.equal(validateSetup(area,{...values,levelIds:JSON.stringify([level])}),null)
    const empty = mergeServiceValues(values,{initialLevelIds:JSON.parse(values.levelIds),levelIds:[]})
    assert.equal(hasSchoolLevel(empty,levelIds),false)
    assert.match(validateSetup(area,empty),/school level/)
    assert.equal(hasSchoolLevel(values,['level5']),false)
  }
  const change = {initialLevelIds:['level1'],levelIds:['level1','level3']}
  setup.services = lessons.map(item => ({...item,values:mergeServiceValues(item.values,change)}))
  assert.equal(await save(setup),true)
  const saved = open('north').setup.services
  for (const [index,item] of lessons.entries()) {
    const expected = JSON.stringify([...JSON.parse(item.values.levelIds),'level3'])
    assert.deepEqual({...saved[index].values},{...item.values,levelIds:expected})
    const restored = mergeServiceValues(saved[index].values,{initialLevelIds:change.levelIds,levelIds:change.initialLevelIds})
    assert.deepEqual({...restored},{...item.values})
  }
  assert.deepEqual(db.north.state.snapshot,seed().state.snapshot)
})

test('mixed school levels edit only touched choices, independent of row order', () => {
  const { bulkLevelStates, editedChecks } = h.load('lib/school-setup-content.ts')
  const rows = ['level1','level2'].map(id => ({values:{...legacy,levelIds:JSON.stringify([id,'level3'])}}))
  for (const services of [rows,[...rows].reverse()]) {
    const initial = bulkLevelStates(services,['level1','level2','level3','level4'])
    assert.deepEqual({...initial},{level1:'mixed',level2:'mixed',level3:true,level4:false})
    const {added,removed} = editedChecks(initial,{...initial,level1:true,level3:false})
    assert.deepEqual([...added],['level1'])
    assert.deepEqual([...removed],['level3'])
    assert.deepEqual(rows.map(row => mergeServiceValues(row.values,{levelIds:added,initialLevelIds:removed}).levelIds),['["level1"]','["level2","level1"]'])
  }
})

test('saved format tables cannot silently revert to legacy prices or lose malformed rows', () => {
  const { editFormatPrices, removedPriceError } = h.load('lib/school-setup-content.ts')
  const before = editFormatPrices({basis:'Per scheduled lesson',durationPrices:rates([[30,40]])},'semi',rates([[30,35]]))
  const after = editFormatPrices(before,'semi','[]')
  assert.match(removedPriceError(before,after,false),/semi-private/)
  assert.equal(removedPriceError(undefined,after,false),null)
  assert.match(removedPriceError(before,{...before,durationPrices:''},false),/standard/)
  assert.equal(removedPriceError(before,{...after,ownPrice:ownPriceChoices[0]},true),null)
  const bad = {...before,formatDurationPrices:'[{}]'}
  assert.equal(editFormatPrices(bad,'group',rates([[30,45]])),bad)
})


test('Billing resolves only offered format and length pairs from saved school pricing', () => {
  const plan = { id: 'monthly', values: { kind: 'Subscription', basis: 'Per scheduled lesson', cadence: 'Monthly',
    first: 'Full amount', fee: '0', deposit: '0', price: '40', durationPrices: rates([[30,40],[45,50]]) } }
  const service = { id: 'mixed', values: { name: 'Mixed', formats: '["group","private"]', durations: '30, 45',
    scheduling: '["Recurring appointments"]', levelIds: '["level1"]', planIds: '["monthly"]',
    ownPrice: "Uses the school's pricing", offeredPairs: JSON.stringify([{ format: 'private', minutes: 30 }, { format: 'group', minutes: 45 }]) } }
  const setup = { school: [{ id: 'school', values: { catalogueSettings: JSON.stringify({ version: 1, enabledLevels: ['level1'],
    materials: [], discounts: [], discountPolicy: { combination: 'best', order: 'percentage-first' } }) } }], services: [service], plans: [plan] }
  const request = minutes => ({ service: 'mixed', plan: 'monthly', level: 'level1', minutes })
  assert.equal(subscriptionRate(setup, request(30))?.amountCents, 4000)
  assert.equal(subscriptionRate(setup, request(45)), null)
  assert.equal(classCatalogueRate(setup, request(45), 'group')?.amountCents, 5000)
  assert.equal(classCatalogueRate(setup, request(30), 'group'), null)
})

test('explicit offerings constrain only their service and never infer availability from missing prices', () => {
  const { setupAreas, validateSetup, offeredLengths, missingLessonPrice, editFormatPrices } = h.load('lib/school-setup-content.ts')
  const area = setupAreas.find(a => a.id === 'services')
  const pairs = [{ format:'group', minutes:45 }, { format:'private', minutes:30 }]
  const rows = pairs.map((pair,i) => ({ ...pair, price:i ? '40' : '35' }))
  const values = { ...assign(legacy), defaultFormat:'group', formats:'["group","private"]', durations:'30, 45', offeredPairs:JSON.stringify(pairs), ownPrice:ownPriceChoices[1], formatDurationPrices:JSON.stringify(rows) }
  assert.equal(validateSetup(area,values),null)
  const { savedServicePricing } = h.load('lib/school-setup-content.ts')
  const saved = savedServicePricing(values)
  assert.equal(saved.durationPrices, rates([[30,40],[45,35]]))
  assert.equal(savedServicePricing(editFormatPrices(saved,'group',rates([[45,36]]))).durationPrices, rates([[30,40],[45,36]]))
  const shared = { ...saved, offeredPairs:JSON.stringify([...pairs,{format:'group',minutes:30}]), formatDurationPrices:JSON.stringify([...rows,{format:'group',minutes:30,price:'32'}]) }
  assert.equal(savedServicePricing(shared).durationPrices,undefined)
  assert.equal(offeredLengths(values,'group').join(), '45')
  assert.equal(offeredLengths(values,'private').join(), '30')
  assert.equal(offeredLengths({...values,offeredPairs:undefined},'private').join(), '30,45')
  assert.match(missingLessonPrice({...values,offeredPairs:undefined},values), /private price for 45/)
  assert.ok(validateSetup(area,editFormatPrices(values,'private','[]')))
  assert.ok(validateSetup(area,{...values,defaultFormat:'semi'}))
  assert.ok(validateSetup(area,{...values,formatDurationPrices:JSON.stringify([...rows,{...rows[0],minutes:30}])}))
  for (const offeredPairs of ['{','null','[]',JSON.stringify([pairs[0]]),JSON.stringify([...pairs,pairs[1]]),JSON.stringify([...pairs,{format:'semi',minutes:45}])]) {
    assert.ok(validateSetup(area,{...values,offeredPairs}))
    assert.equal(offeredLengths({...values,offeredPairs},'private').length,0)
  }
  assert.equal(validateSetup(area,mergeServiceValues(values,{levelIds:['level2']})),null)
})
