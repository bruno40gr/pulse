/* eslint-disable @typescript-eslint/no-require-imports -- Offline scheduler request contracts. */
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHarness}=require('./synthetic-harness.cjs')
const file='app/api/internal/calendar-recurrence/route.ts'
const secret='synthetic-calendar-generation-secret-32-bytes'
const request=(authorization=`Bearer ${secret}`,query='')=>new Request(`http://synthetic.invalid/api/internal/calendar-recurrence${query}`,{headers:{authorization}})
const result=()=>({busy:false,attempted:3,ready:2,blocked:1,failed:0})
function harness(env={},data=result(),error=null){
  const h=createHarness()
  h.setScenario({env:{CALENDAR_RECURRENCE_SECRET:secret,ENABLE_OPERATIONAL_CALENDAR_RECURRENCE_GENERATION:'true',...env},rpcResult:({name,payload})=>{
    assert.equal(name,'run_calendar_recurrence_generation');assert.equal(payload.p_limit,10)
    return {data,error}
  }})
  return h
}
test('worker denies missing/wrong/short secrets, disabled runs and caller selectors without storage calls',async()=>{
  for(const [env,req,status] of [[{},request(''),401],[{},request('Bearer incorrect'),401],[{CALENDAR_RECURRENCE_SECRET:''},request(),401],[{CALENDAR_RECURRENCE_SECRET:'short'},request('Bearer short'),401],[{ENABLE_OPERATIONAL_CALENDAR_RECURRENCE_GENERATION:'false'},request(),404],[{},request(undefined,'?tenant=any'),400]]){
    const h=harness(env),r=await h.load(file).GET(req)
    assert.equal(r.status,status);assert.equal(h.getQueries().length,0)
  }
})
test('worker returns only safe bounded summaries; busy/retry responses work',async()=>{
  for(const data of [result(),{busy:true,attempted:0,ready:0,blocked:0,failed:0},{busy:false,attempted:1,ready:0,blocked:0,failed:1}]){
    const h=harness({},data),r=await h.load(file).GET(request())
    assert.equal(r.status,200);assert.deepEqual(await r.json(),data)
    assert.equal(r.headers.get('cache-control'),'private, no-store')
    assert.equal(h.getQueries().filter(q=>q.operation==='rpc').length,1)
  }
})
test('worker scrubs database failures and refuses malformed or leaky receipts',async()=>{
  for(const [data,error] of [[null,{message:'private source detail'}],[null,null],[[],null],[{...result(),source:'private'},null],[{...result(),ready:11},null],[{...result(),blocked:-1},null],[{...result(),ready:'2'},null],[{...result(),attempted:0},null],[{...result(),busy:true},null]]){
    const r=await harness({},data,error).load(file).GET(request())
    assert.equal(r.status,503);assert.ok(!(await r.text()).includes('private source detail'))
  }
})