/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic catalogue and calendar, no provider. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { tuitionOutlook } = require('./synthetic-harness.cjs').createHarness().load('lib/contact-tuition-outlook.ts')
const input = {
  tenant:'t',account:'a',month:'2027-01-01',
  services:[{id:'service',values:{name:'Piano',formats:'["private"]',scheduling:'["Recurring appointments"]',
    durations:'30, 60',planIds:'[]'}}],
  plans:[{id:'plan',values:{kind:'Subscription',basis:'Per scheduled lesson',cadence:'Monthly',
    durationPrices:'[{"minutes":30,"price":"40"},{"minutes":60,"price":"80"}]',first:'Full amount'}}],
  subscriptions:[{student:'s',enrollment:'e',format:'private',title:'Piano',lessons:4,length:30,complete:true}],
}
const project = (changes={},history=[]) => tuitionOutlook({...input,subscriptions:[{...input.subscriptions[0],...changes}]},'t','a',history)[0]
test('school rate and confirmed lessons drive tuition without cards, imported history or a guessed payment date',()=>{
  assert.equal(project().estimate,16000)
  assert.equal(project().provisional,true)
  assert.equal(project({length:60,lessons:5}).estimate,40000)
  assert.equal(project().issue,undefined)
  const history=[{student:'s',enrollment:'e',priceCents:3600}]
  assert.equal(project({},history).reference,3600)
  assert.equal(project({},history).estimate,16000)
  assert.equal(project({student:'other'},history).reference,undefined)
  assert.equal(project({title:'Unknown'},history).rate,undefined)
})
test('no account bleed, arbitrary fallback plan, mixed lengths, partial calendar or unsupported class pricing',()=>{
  assert.throws(()=>tuitionOutlook(input,'t','other'))
  assert.throws(()=>tuitionOutlook(input,'other','a'))
  assert.throws(()=>tuitionOutlook({...input,subscriptions:input.subscriptions.concat(input.subscriptions)},'t','a'))
  assert.equal(tuitionOutlook({...input,plans:input.plans.concat(input.plans)},'t','a')[0].estimate,undefined)
  for (const change of [{length:null},{lessons:0},{lessons:-1},{minutes:'60'},{complete:false},{plan:'missing'},{format:'group'}])
    assert.equal(project(change).estimate,undefined)
})
test('verified terms supersede the catalogue and only uncovered verified totals expose an invoice date',()=>{
  const terms={rate:20000,basis:'Fixed amount',cadence:'Monthly',period:{issue:'2026-12-28',total:12000,covered:false}}
  const result=project({terms})
  assert.equal(result.rate,20000)
  assert.equal(result.verifiedTotal,12000)
  assert.equal(result.issue,'2026-12-28')
  assert.equal(result.estimate,undefined)
  terms.period.covered=true
  assert.equal(project({terms}).verifiedTotal,undefined)
})

test('flat per-lesson prices work and damaged rate tables do not silently fall back',()=>{
  const read=durationPrices=>tuitionOutlook({...input,plans:[{id:'p',values:{...input.plans[0].values,price:'25',durationPrices}}]},'t','a')[0]
  assert.equal(read('').estimate,10000)
  for (const table of ['[{}]','[{"minutes":30,"price":"40"},{}]','bad']) assert.equal(read(table).estimate,undefined)
})
