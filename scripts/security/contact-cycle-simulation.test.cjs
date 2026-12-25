/* eslint-disable @typescript-eslint/no-require-imports -- Offline school catalogue and calendar. */
const test = require('node:test')
const assert = require('node:assert/strict')
const { simulateTuition } = require('./synthetic-harness.cjs').createHarness().load('lib/contact-cycle-simulation.ts')
const scope = { tenant:'school',account:'a',student:'s',enrollment:'e' }
const start='2027-01-01',end='2027-02-01'
const sub = { ...scope, startsOn:start,anchor:start,plan:'monthly',service:'piano',level:'level1',minutes:30,
  calendar:{start,end,complete:true,confirmed:['05','12','19','26'].map(id=>({id,date:'2027-01-'+id,minutes:30}))} }
const settings = { version:1,enabledLevels:['level1'],materials:[],discounts:[],discountPolicy:{combination:'best',order:'percentage-first'} }
function run(changes={},plan={},batch={},format='private') {
  const setup = {
    school:[{id:'school',values:{catalogueSettings:JSON.stringify(settings)}}],
    services:[{id:'piano',values:{name:'Piano',formats:JSON.stringify([format]),scheduling:'["Recurring appointments"]',
      durations:'30, 60',levelIds:'["level1"]',planIds:'["monthly"]',ownPrice:"Uses the school's pricing"}}],
    plans:[{id:'monthly',values:{kind:'Subscription',basis:'Per scheduled lesson',cadence:'Monthly',first:'Full amount',price:'50.25',fee:'0',deposit:'0',...plan}}],
  }
  return simulateTuition({tenant:'school',account:'a',day:start,revision:7,setup,subscriptions:[{...sub,...changes}],coverage:[],...batch})
}
test('lesson moves across cycle or service start require review; same-window moves count once',()=>{
  const move=originalDate=>run({startsOn:'2027-01-04',calendar:{...sub.calendar,
    confirmed:[{...sub.calendar.confirmed[0],originalDate}]}},{first:'Remaining scheduled lessons'})
  for(const day of ['2026-12-31','2027-01-03','2027-02-01']) assert.equal(move(day).grossTuitionCents,null)
  assert.equal(move('2027-01-04').grossTuitionCents,5025)
})
test('shared lessons preserve individual coverage, partial starts and agreed class prices',()=>{
  for(const format of ['group','semi']){
    const subscriptions=[{...sub,format},{...sub,format,student:'s2',enrollment:'e2',startsOn:'2027-01-14',
      override:{cents:3100,evidence:'individual agreement'}}]
    const period={...scope,start,end}
    const simulate=coverage=>run({},{first:'Remaining scheduled lessons'},{subscriptions,coverage},format)
    const r=simulate([period])
    assert.equal(r.rows[0].status,'covered')
    assert.equal(r.rows[1].remainingLessons,2)
    assert.equal(r.grossTuitionCents,6200)
    assert.equal(simulate(null).grossTuitionCents,null)
    assert.equal(simulate([{...period,start:'2027-01-10'}]).grossTuitionCents,null)
    assert.equal(run({format}).grossTuitionCents,null)
  }
})
test('a repeatable cycle uses school pricing and no history or payment provider',()=>{
  const r=run()
  assert.equal(r.grossTuitionCents,20100)
  assert.deepEqual(r,run())
  assert.equal(r.rows[0].terms.revision,7)
  assert.equal(run({startsOn:'2027-01-14'},{first:'Remaining scheduled lessons'}).grossTuitionCents,10050)
  assert.equal(run({override:{cents:3600,evidence:'school agreement'}}).grossTuitionCents,14400)
  assert.equal(run({override:{cents:3600,evidence:''}}).grossTuitionCents,null)
})
test('end-of-month anchors survive February and fixed weekly plans need no lesson count',()=>{
  for(const cadence of ['Monthly','Weekly','Every two weeks']){
    const r=run({anchor:'2027-01-31',startsOn:'2027-01-31',calendar:undefined},{basis:'Fixed amount',cadence},{day:'2027-02-28'})
    assert.equal(r.grossTuitionCents,5025)
    assert.equal(r.rows[0].end,{'Monthly':'2027-03-31','Weekly':'2027-03-07','Every two weeks':'2027-03-14'}[cadence])
  }
})
test('coverage blocks duplicates without suppressing siblings or adjacent periods',()=>{
  const line={...scope,start,end}
  const sibling={...sub,student:'s2',enrollment:'e2'}
  const r=run({},{},{coverage:[line],subscriptions:[sub,sibling]})
  assert.equal(r.rows[0].status,'covered')
  assert.equal(r.grossTuitionCents,20100)
  assert.equal(run({},{},{coverage:[{...line,start:end,end:'2027-03-01'}]}).grossTuitionCents,20100)
  assert.equal(run({},{},{coverage:[{...line,start:'2027-01-10'}]}).grossTuitionCents,null)
  assert.equal(run({},{},{coverage:null}).grossTuitionCents,null)
  for(const mismatch of [{account:'b'},{tenant:'other'},{student:'wrong'}])
    assert.throws(()=>run({},{},{coverage:[{...line,...mismatch}]}))
  assert.throws(()=>run({},{},{subscriptions:[sub,sub]}))
})
test('do not present a partial account total when one subscription needs review',()=>{
  for(const change of [{anchor:''},{plan:''},{endsBefore:'2027-01-10'},{calendar:{...sub.calendar,complete:false}},
    {calendar:{...sub.calendar,confirmed:[sub.calendar.confirmed[0],sub.calendar.confirmed[0]]}}]){
    assert.equal(run({},{},{subscriptions:[sub,{...sub,student:'s2',enrollment:'e2',...change}]}).grossTuitionCents,null)
  }
})
