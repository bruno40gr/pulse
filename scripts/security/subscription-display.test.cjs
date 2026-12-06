/* eslint-disable @typescript-eslint/no-require-imports -- Browser-safe formatting checks. */
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHarness}=require('./synthetic-harness.cjs')
const {subscriptionDate,subscriptionTime,nextSubscriptionDate}=createHarness().load('lib/subscription-display.ts')
test('subscription dates and times are readable without browser timezone conversion',()=>{
  assert.equal(subscriptionDate('2027-01-12'),'Jan 12, 2027')
  assert.equal(subscriptionTime('00:00'),'12:00 AM')
  assert.equal(subscriptionTime('12:30'),'12:30 PM')
  assert.equal(subscriptionTime('16:30'),'4:30 PM')
  assert.equal(nextSubscriptionDate('2028-02-28'),'2028-02-29')
  assert.equal(nextSubscriptionDate('2026-12-31'),'2027-01-01')
})