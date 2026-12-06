/* eslint-disable @typescript-eslint/no-require-imports -- Class price contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const {
  setupAreas, validateSetup, classPricesVary, servicePricePrefill,
  serviceDurationRates, serviceDurations, ownPriceChoices, pricingName, durationRates,
} = h.load('lib/school-setup-content.ts')

const services = setupAreas.find(area => area.id === 'services')
const service = (values = {}) => ({
  name: 'Piano',
  durations: '30, 45, 60',
  formats: '["private"]',
  scheduling: '["Recurring appointments"]',
  levelIds: '["level1"]',
  minAge: '5',
  maxAge: '12',
  ownPrice: ownPriceChoices[0],
  planIds: '["monthly"]',
  ...values,
})
const own = ownPriceChoices[1]
const rates = list => JSON.stringify(list)
const plan = (values = {}) => ({
  id: 'monthly',
  values: { kind: 'Subscription', basis: 'Per scheduled lesson', cadence: 'Monthly', price: '50', fee: '0', deposit: '0', ...values },
})

test('a service uses the plan price until it says otherwise', () => {
  assert.equal(validateSetup(services, service()), null)
  assert.equal(JSON.stringify(serviceDurationRates(service())), '[]')
  assert.equal(classPricesVary([{ id: 'piano', values: service() }]), false)
})

test('its own price needs a number for every length the service offers', () => {
  const priced = service({ ownPrice: own })
  assert.match(validateSetup(services, priced), /price for each lesson length/i)
  assert.match(validateSetup(services, service({ ownPrice: own, durationPrices: rates([{ minutes: 30, price: '60' }]) })), /price for each lesson length/i)
  assert.equal(validateSetup(services, service({ ownPrice: own, durationPrices: rates([{ minutes: 30, price: '60' }, { minutes: 45, price: '70' }, { minutes: 60, price: '80' }]) })), null)
})

test('lengths follow the service, not a fixed three', () => {
  const only45 = service({ durations: '45', ownPrice: own, durationPrices: rates([{ minutes: 45, price: '70' }]) })
  assert.equal(validateSetup(services, only45), null)
  assert.match(validateSetup(services, service({ durations: '45', ownPrice: own, durationPrices: rates([{ minutes: 30, price: '60' }, { minutes: 45, price: '70' }]) })), /price for each lesson length/i)
  assert.equal(JSON.stringify(serviceDurations(service({ durations: '60, 30, 45' }))), '[30,45,60]')
})

test('the numbers come from the plan, so the owner edits rather than types', () => {
  const priced = plan({ durationPrices: rates([{ minutes: 30, price: '40' }, { minutes: 45, price: '50' }, { minutes: 60, price: '60' }]) })
  assert.equal(JSON.stringify(servicePricePrefill(service(), [priced])), JSON.stringify([{ minutes: 30, price: '40' }, { minutes: 45, price: '50' }, { minutes: 60, price: '60' }]))
  // A plan with one flat price prefills that same number, and a length the plan never names stays blank.
  assert.equal(JSON.stringify(servicePricePrefill(service(), [plan()])), JSON.stringify([{ minutes: 30, price: '50' }, { minutes: 45, price: '50' }, { minutes: 60, price: '50' }]))
  assert.equal(JSON.stringify(servicePricePrefill(service(), [])), JSON.stringify([{ minutes: 30, price: '' }, { minutes: 45, price: '' }, { minutes: 60, price: '' }]))
})

test('one class having its own price changes nothing else', () => {
  const priced = plan({ durationPrices: rates([{ minutes: 30, price: '40' }]) })
  const before = pricingName(priced.values)
  const ownClass = service({ ownPrice: own, durationPrices: rates([{ minutes: 30, price: '99' }, { minutes: 45, price: '99' }, { minutes: 60, price: '99' }]) })
  assert.equal(classPricesVary([{ id: 'piano', values: service() }, { id: 'trumpet', values: ownClass }]), true)
  assert.equal(pricingName(priced.values), before)
  assert.equal(JSON.stringify(durationRates(priced.values)), JSON.stringify([{ minutes: 30, price: '40' }]))
  // The other class still reads the plan's price.
  assert.equal(JSON.stringify(serviceDurationRates(service())), '[]')
})

test('the words are the owner words', () => {
  assert.equal(ownPriceChoices.join('|'), 'Uses the plan price|Has its own price')
  for (const choice of ownPriceChoices) assert.doesNotMatch(choice, /override|exception|fallbac/i)
  const source = readFileSync(join(__dirname, '../../beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx'), 'utf8')
  assert.match(source, /classPricesVary\(data\.services \|\| \[\]\) && <p[^>]*>Class prices vary by service</)
})
