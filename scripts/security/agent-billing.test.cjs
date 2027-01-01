/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const {createHarness} = require('./synthetic-harness.cjs')
const {billingRequest,billingAnswer} = createHarness().load('lib/agent/billing.ts')
const charge = {id:'inv-101',reference:'A101',description:'Piano',student:'s',due:'2027-01-01',cents:12000,paid:5000,credit:1000,discount:500,draft:false}
const account = {tenantId:'school',accountId:'a',accountName:'Test',holders:[{id:'h',name:'Jean Lane'}],students:[{id:'s',name:'Alex Lane'}],charges:[charge,{...charge,id:'draft',draft:true}],transactions:[]}
const sub = {tenantId:'school',enrollmentId:'e',studentId:'s',studentName:'Alex Lane',accountId:'a',holders:account.holders,
  accountName:'Test',programName:'Piano',startsOn:'2026-01-01',historyComplete:true,terms:[{startsOn:'2026-01-01',rateCents:12000,cadence:'Monthly'}]}
const ask=(q,prior,accounts=[account],subs=[sub])=>billingAnswer(q,billingRequest(q,prior),'school','2027-01-15',accounts,subs)
test('billing explains issued amounts, excludes drafts and follows the account',()=>{
  const first=ask('How much does Alex Lane owe?')
  assert.match(first.answer,/55.00 outstanding.*55.00 overdue/)
  assert.match(ask('What about applied credits?',first.schedule).answer,/A101 · \$10.00/)
  assert.match(ask('How much will they pay next month?',first.schedule).answer,/2027-02-01/)
  assert.match(ask('Explain invoice #A101').answer,/5.00 discount.*50.00 paid.*55.00 remaining/)
  assert.equal(ask('Explain invoice draft').status,'clarify')
  assert.equal(billingRequest('Apply a credit to Alex Lane'),null)
  assert.equal(billingRequest('Does she have a makeup credit?',first.schedule),null)
})
test('ambiguous, stale and missing account data cannot return invented balances',()=>{
  const q='Balance for Jean Lane'
  assert.equal(ask(q,null,[account,{...account,accountId:'b'}]).status,'clarify')
  assert.equal(ask(q,null,[]).status,'unavailable')
  assert.equal(ask(q,null,[{...account,balancesVerified:false}]).status,'unavailable')
  assert.equal(ask(q,null,[{...account,tenantId:'elsewhere'}]).status,'unavailable')
  assert.equal(ask('Their balance',{kind:'billing',account:'b',name:'jean lane'}).status,'clarify')
})
test('next month uses tuition terms and freezes and does not promise a bill',()=>{
  const q='How much will Alex Lane pay next month?'
  assert.match(ask(q,null,[]).answer,/2027-02-01.*Monthly equivalents.*120.00/s)
  assert.match(ask(q,null,[],[{...sub,freezes:[{startsOn:'2027-01-31',returnsOn:'2027-03-01'}]}]).answer,/paused/)
  assert.match(ask(q,null,[],[{...sub,terms:[]}]).answer,/Rate unavailable/)
})
