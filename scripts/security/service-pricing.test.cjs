/* eslint-disable @typescript-eslint/no-require-imports -- Class price contract. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const {
  setupAreas, validateSetup, classPricesVary, servicePricePrefill,
  mergeServiceValues, schoolLessonLengths, serviceDurationRates, serviceDurations, trimServiceRates, ownPriceChoices, pricingName, planLabelFor, durationRates,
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

test('the school prices the lengths it actually teaches', () => {
  // Private lessons run 30 or 60 minutes; 45 is the group length (Tiny Keys, Little Rockers).
  const privateClass = service({ name: 'Piano', durations: '30, 60', ownPrice: own })
  assert.equal(JSON.stringify(serviceDurations(privateClass)), '[30,60]')
  assert.match(validateSetup(services, privateClass), /price for each lesson length/i)
  assert.equal(validateSetup(services, service({ durations: '30, 60', ownPrice: own, durationPrices: rates([{ minutes: 30, price: '60' }, { minutes: 60, price: '90' }]) })), null)
  // A 45-minute group class is asked for one price, not three.
  const group = service({ name: 'Tiny Keys', durations: '45', formats: '["group"]', ownPrice: own, durationPrices: rates([{ minutes: 45, price: '35' }]) })
  assert.equal(validateSetup(services, group), null)
  assert.equal(JSON.stringify(serviceDurations(group)), '[45]')
  // The prefill never invents the length a private class does not teach.
  assert.equal(JSON.stringify(servicePricePrefill(service({ durations: '30, 60' }), [plan()])), JSON.stringify([{ minutes: 30, price: '50' }, { minutes: 60, price: '50' }]))
})

test('another school runs different lengths, and nothing here assumes ours', () => {
  // Not Odeon: private lessons at 45 minutes, groups at 50. The code must follow the record, not us.
  const elsewhere = service({ name: 'Violin', durations: '45, 50', ownPrice: own })
  assert.equal(JSON.stringify(serviceDurations(elsewhere)), '[45,50]')
  assert.match(validateSetup(services, elsewhere), /price for each lesson length/i)
  assert.equal(validateSetup(services, service({ durations: '45, 50', ownPrice: own, durationPrices: rates([{ minutes: 45, price: '55' }, { minutes: 50, price: '65' }]) })), null)
  // Nothing forces a 30 or a 60 at them.
  assert.equal(JSON.stringify(servicePricePrefill(elsewhere, [plan()])), JSON.stringify([{ minutes: 45, price: '50' }, { minutes: 50, price: '50' }]))
})

test('a plan name says the price, not the plumbing', () => {
  const names = [
    pricingName(plan({ durationPrices: rates([{ minutes: 30, price: '40' }, { minutes: 60, price: '80' }]) }).values),
    pricingName(plan({ kind: 'Single lesson', price: '40' }).values),
    pricingName(plan({ basis: 'Fixed amount', price: '160' }).values),
    pricingName(plan({ kind: 'Lesson pack', price: '400', visits: '10' }).values),
  ]
  assert.equal(names[0], '$40 / $80 per lesson, billed monthly')
  assert.equal(names[1], '$40 per lesson')
  assert.equal(names[2], '$160 per month')
  assert.equal(names[3], '$400 for 10 lessons')
  for (const name of names) for (const word of ['subscription', 'USD', 'fixed amount', 'once']) assert.doesNotMatch(name, new RegExp(word, 'i'))
  // Cents survive.
  assert.equal(pricingName(plan({ kind: 'Single lesson', price: '40.5' }).values), '$40.50 per lesson')
  // The fee and deposit stay, because they change what a family pays.
  assert.equal(pricingName(plan({ kind: 'Single lesson', price: '40', fee: '50' }).values), '$40 per lesson, plus $50 sign-up fee')
})

test('dropping a length drops its price, so a save is never blocked by a stale one', () => {
  const priced = service({ durations: '30, 60', ownPrice: own, durationPrices: rates([{ minutes: 30, price: '60' }, { minutes: 45, price: '70' }, { minutes: 60, price: '90' }]) })
  // A price for a length the class no longer offers would block the save with a confusing message.
  assert.match(validateSetup(services, priced), /price for each lesson length/i)
  const trimmed = service({ ...priced, durationPrices: trimServiceRates(priced, '30, 60') })
  assert.equal(validateSetup(services, trimmed), null)
  assert.equal(JSON.stringify(serviceDurationRates(trimmed)), JSON.stringify([{ minutes: 30, price: '60' }, { minutes: 60, price: '90' }]))
})

test('the box quotes the price the class will actually be charged', () => {
  const subscription = plan({ durationPrices: rates([{ minutes: 30, price: '40' }, { minutes: 60, price: '80' }]) })
  const own = service({ ownPrice: ownPriceChoices[1], durationPrices: rates([{ minutes: 30, price: '60' }, { minutes: 60, price: '120' }]) })
  assert.equal(planLabelFor(subscription, own), '$60 / $120 per lesson, billed monthly')
  assert.equal(planLabelFor(subscription, service()), '$40 / $80 per lesson, billed monthly')
  // Every plan shape quotes the class's price, including one that is not priced by length.
  assert.equal(planLabelFor(plan({ kind: 'Single lesson', price: '40' }), own), '$60 / $120 per lesson')
  // Without a price of its own, the class quotes the plan's.
  assert.equal(planLabelFor(plan({ kind: 'Single lesson', price: '40' }), service()), '$40 per lesson')
})

test('a bulk edit leaves alone what it was not given', () => {
  const after = mergeServiceValues(service({ name: 'Piano', durations: '45', minAge: '4', maxAge: '7' }), { formats: ['group'] })
  assert.equal(after.name, 'Piano')
  assert.equal(after.durations, '45')
  assert.equal(after.minAge, '4')
  assert.equal(after.formats, '["group"]')
})

test('the school says once which lengths it teaches', () => {
  // Owner, 6 December: ours runs 30 and 60 only; a school that teaches two must never be asked for three.
  assert.equal(JSON.stringify(schoolLessonLengths({ lessonLengths: '30, 60' })), '[30,60]')
  assert.equal(JSON.stringify(schoolLessonLengths({ lessonLengths: ' 60 , 30 ' })), '[30,60]')
  // Blank answers fall back rather than inventing a set.
  assert.equal(schoolLessonLengths({ lessonLengths: '' }).length, 0)
  // Nonsense is dropped instead of becoming a length.
  assert.equal(JSON.stringify(schoolLessonLengths({ lessonLengths: '30, forty, 60, 2' })), '[30,60]')
  const school = setupAreas.find(area => area.id === 'school')
  const filled = { ...school.defaults, name: 'Odeon', email: 'hello@odeon.test', phone: '555 0100', timezone: 'America/Los_Angeles' }
  assert.equal(validateSetup(school, { ...filled, lessonLengths: '30, 60' }), null)
  assert.match(validateSetup(school, { ...filled, lessonLengths: '30, abc' }), /lesson lengths in minutes/i)
})

test('the words are the owner words', () => {
  assert.equal(ownPriceChoices.join('|'), "Uses the school's pricing|Has its own price")
  for (const choice of ownPriceChoices) assert.doesNotMatch(choice, /override|exception|fallbac/i)
  const source = readFileSync(join(__dirname, '../../components/academy/content-studio-prototype/school-setup/SchoolSetup.tsx'), 'utf8')
  assert.match(source, /classPricesVary\(data\.services \|\| \[\]\) && <p[^>]*>Class prices vary by service</)
})
