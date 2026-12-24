/* eslint-disable @typescript-eslint/no-require-imports -- Offline snapshot tests */
const test = require('node:test')
const assert = require('node:assert/strict')
const {schoolCycle}=require('./synthetic-harness.cjs').createHarness().load('lib/contact-school-cycle.ts')
const settings = JSON.stringify({version:1,enabledLevels:['level1'],materials:[],discounts:[],
  discountPolicy:{combination:'best',order:'percentage-first'}})
const service={id:'p',values:{name:'Piano',formats:'["private"]',scheduling:'["Recurring appointments"]',
  durations:'30, 60',levelIds:'["level1"]',planIds:'[]'}}
const plan={id:'m',values:{kind:'Subscription',basis:'Per scheduled lesson',cadence:'Monthly',
  first:'Full amount',price:'40',fee:'0',deposit:'0'}}
const row={account:'a',student:'s',enrollment:'e',format:'private',title:'Piano',service:null,plan:null,
  minutes:'30',level:'1',terms:false,linked:false,complete:true,lessons:[['2027-01-03',30],['2027-01-10',30]]}
const data={month:'2027-01-01',revision:3,settings,services:[service],plans:[plan],expected:1,rows:[row]}
test('school cycle proposes links only in memory and never converts projected tuition into a balance',()=>{
  const original=JSON.stringify(data)
  const r=schoolCycle(data)
  assert.equal(r.rows[0].service,'p')
  assert.equal(r.rows[0].plan,'m')
  assert.equal(r.summary.needsServiceLinks,1)
  assert.equal(r.summary.assumedSchoolRates,1)
  assert.equal(r.summary.candidateSubtotalCents,8000)
  assert.equal(r.summary.amountDue,null)
  assert.deepEqual(r,schoolCycle(data))
  assert.equal(JSON.stringify(data),original)
})
test('isolate unresolved students and preserve the selected plan and school pricing',()=>{
  const other={id:'other',values:{...plan.values,price:'25'}}
  const rows=[{...row,plan:'other'}, {...row,enrollment:'f',student:'s2',account:'b'}]
  const r=schoolCycle({...data,plans:[plan,other],rows,expected:2})
  assert.equal(r.summary.candidateSubtotalCents,5000)
  assert.equal(r.rows[1].status,'review')
  assert.equal(r.summary.amountDue,null)
})
test('hold mixed or incomplete lessons, mismatched identities, unconfigured levels and recorded terms',()=>{
  for(const changes of [{complete:false},{format:'group'},{account:null},{plan:'unknown'},{service:'unknown'},
    {level:'4'},{terms:true},{lessons:[]},{lessons:[['2027-01-03',60]]},{lessons:[['2027-02-01',30]]},
    {lessons:[row.lessons[0],row.lessons[0]]}]){
    const r=schoolCycle({...data,rows:[{...row,...changes}]})
    assert.equal(r.summary.candidates,0)
    assert.equal(r.rows[0].status,'review')
  }
})
test('reject truncated, duplicated and cross-account snapshots',()=>{
  assert.throws(()=>schoolCycle({...data,expected:2}))
  assert.throws(()=>schoolCycle({...data,expected:2,rows:[row,row]}))
  assert.throws(()=>schoolCycle({...data,expected:2,rows:[row,{...row,enrollment:'f',account:'b'}]}))
})
