/* eslint-disable @typescript-eslint/no-require-imports -- Offline family report fixtures. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
h.setScenario({})
const { portalRecords } = h.load('lib/academy/parent-portal-records.ts')
const { answerFamilyQuestion: answer, requestedRecord, familyBalance } = h.load('lib/academy/parent-ask.ts')
const now = new Date('2028-02-07T03:00:00Z') // Sunday evening in California
function example(other='Maya') {
  return portalRecords({
    accountId:'a',holderName:'Taylor',holder:{id:'parent',firstName:'Taylor'},today:'2028-02-06',
    students:[{id:'one',firstName:'Alex',lastName:'Lane',notes:[]},{id:'two',firstName:other,lastName:'Song',notes:[]}],
    lessons:['one','two','outside'].map((studentId,i)=>({studentId,id:'event'+i,date:i?'2028-02-07':'2028-02-06',
      time:'20:30',duration:30,teacher:'Chris',program:i?'Voice':'Piano',timezone:'America/Los_Angeles'})),
    subscriptions:[{studentId:'one',rate:12500,program:'Piano',starts:'2028-01-01',cadence:'Monthly'}],
    credits:[{studentId:'two',program:'Voice',duration:30,expires:'2028-04-01'},{studentId:'outside',program:'Hidden'}],
    invoices:[{id:'a1',date:'2028-01-10',due:'2028-02-01',total:15000,paid:5000,credit:1000,description:'Piano'},
      {id:'a2',date:'2028-02-01',due:'2028-02-06',total:5000,paid:0,description:'Guitar'}],billingComplete:true,
  })
}
test('Ask uses the Billing totals, exact source invoices and run date, including partial payments', () => {
  const family=example()
  assert.equal(familyBalance(family).due,15000)
  const report=answer(family,'How much do I owe?')
  assert.equal(report.title,'$150.00 due')
  assert.equal(report.lines.length,2)
  assert.match(report.lines[0].text,/Jan 10, 2028.*150.00/)
  assert.match(report.lines[0].details.join(' '),/Piano.*50.00 applied.*100.00 due/)
  assert.ok(!JSON.stringify(report).includes('source'))
  assert.match(report.scope,/Taylor.*Feb 6, 2028/)
  assert.equal(answer(family,'Which invoices are overdue?').title,'$100.00 overdue')
  assert.equal(answer(family,'Why is my balance $350?').title,report.title)
  family.billingComplete=false
  assert.match(answer(family,'My balance').title,/unavailable/)
})
test('Ask uses school-local week and month boundaries and the same filtered upcoming lessons', () => {
  const family=example()
  const weekly=answer(family,'Lessons this week',now)
  assert.equal(weekly.lines.length,1)
  assert.match(weekly.lines[0].text,/Alex Lane.*Piano/)
  assert.match(weekly.scope,/Jan 31, 2028.*Feb 6, 2028.*Pacific Time/)
  assert.match(answer(family,'Lessons next week',now).lines[0].text,/Maya/)
  assert.equal(answer(family,'Lessons this month',now).lines.length,2)
  assert.equal(answer(family,'Lessons next month',now).lines.length,0)
  family.lessons[1].timezone='America/New_York'
  assert.match(answer(family,'Lessons this week',now).title,/can’t verify/)
})
test('Ask scopes family reports and refuses to guess identities, amounts or operations', () => {
  const family=example()
  assert.match(answer(family,'When is my next lesson?').lines[0].text,/Alex Lane/)
  assert.match(answer(family,"When is Maya’s next lesson?").lines[0].text,/Maya Song/)
  assert.match(answer(example('Alex'),"When is Alex Song’s next lesson?").lines[0].text,/Alex Song/)
  assert.match(answer(example('Alex'),"When is Alex's next lesson?").title,/Which student/)
  assert.equal(answer(family,'How many makeup credits do I have?').title,'1 available makeup credit')
  assert.equal(answer(family,'Makeup credits for Alex').lines.length,0)
  assert.match(answer(family,'Show my subscriptions').lines[0].text,/Piano.*125.00/)
  assert.match(answer(family,'How much did I pay last year?').title,/can’t verify/)
  for(const q of ['Cancel my next lesson','Pay my balance','My balance in 2025','What does Sam owe?', 'Lessons for Sam','Show internal notes','Refund my last payment']) {
    const result=answer(family,q)
    assert.equal(result.lines,undefined)
    assert.doesNotMatch(result.title,/\$|Piano|Voice|Hidden/)
  }
})

test('Ask distinguishes amounts invoiced from amounts due and clarifies missing periods', () => {
  const family=example()
  assert.equal(answer(family,'How much was I billed last month?').title,'$150.00 invoiced')
  assert.equal(answer(family,'Invoices for February 2028').title,'$50.00 invoiced')
  assert.match(answer(family,'Invoices for February').title,/year/)
  assert.match(answer(family,'Invoices for February 2027').title,/can’t verify/)
  assert.equal(answer(family,'How many lessons does Maya have next week?', now).lines.length,1)
  assert.match(answer(family,'When do my makeup credits expire?').lines[0].text,/Apr 1, 2028/)
})

test('Ask only offers explicit portal destinations and never guesses a student', () => {
  const family = example()
  for (const q of ['When is my next lesson?', 'What is my balance?', 'Show my subscriptions', 'Cancel my lesson', 'Open https://other.invalid']) {
    assert.equal(requestedRecord(family, q), undefined)
    assert.equal(answer(family, q).destination, undefined)
  }
  assert.equal(requestedRecord(family, 'Show me Alex’s account').destination.student, 'one')
  assert.equal(requestedRecord(family, 'Open profile for Maya Song').destination.student, 'two')
  assert.equal(requestedRecord(family, 'Open account for Taylor').destination, undefined)
  assert.equal(requestedRecord(example('Alex'), "View Alex's profile").destination, undefined)
  assert.equal(requestedRecord(example('Alex'), "View Alex Song's profile").destination.student, 'two')
  const previous = answer(family, 'When is my next lesson?').context
  assert.equal(requestedRecord(family, 'Show me their account', previous).destination.student, 'one')
  assert.equal(requestedRecord(family, "Open this person's account").destination, undefined)
  family.children = family.children.slice(1)
  assert.equal(requestedRecord(family, 'Show me their account', previous).destination, undefined)
})

test('Ask resolves only one visible invoice in context and rechecks it on opening', () => {
  const family = example()
  const follow = 'Let me see that invoice'
  assert.equal(requestedRecord(family, follow).destination, undefined)
  assert.equal(requestedRecord(family, follow, answer(family, 'How much do I owe?').context).destination, undefined)
  const context = answer(family, 'What is overdue?').context
  assert.equal(requestedRecord(family, follow, context).destination.invoice, 'a1')
  for (const q of ['Open invoice #a1', 'Show me the January 2028 invoice', 'View invoice dated January 10, 2028'])
    assert.equal(requestedRecord(family, q).destination.invoice, 'a1')
  family.data.invoices.shift()
  assert.equal(requestedRecord(family, follow, context).destination, undefined)
  assert.equal(requestedRecord(family, 'Open invoice #a1').destination, undefined)
})
