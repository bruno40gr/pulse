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

test('two schools reopen independent prices, policies and eligibility with no load writes or agreement changes', async () => {
  const db = { north: seed(), south: seed() }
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
