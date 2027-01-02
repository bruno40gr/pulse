/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHarness,HEAD,DEMO}=require('./synthetic-harness.cjs')
const {createHash}=require('node:crypto')
const base='https://staging-mcp.example'
const user='10000000-0000-0000-0000-000000000001'
const redirect='https://chatgpt.com/connector_platform_oauth_redirect'
const digest=s=>createHash('sha256').update(s).digest('hex')
const verifier='A'.repeat(43)
const challenge=createHash('sha256').update(verifier).digest('base64url')
const env={ENABLE_ODEON_MCP:'true',ENABLE_ODEON_MCP_STAGING_ISSUER:'true',
  NEXT_PUBLIC_SUPABASE_URL:'https://xpnygavujqmzkdmcktdm.supabase.co',ODEON_MCP_ORIGIN:base,
  ODEON_MCP_ISSUER:base,ODEON_MCP_CLIENTS:JSON.stringify({[HEAD]:'client-a',[DEMO]:'client-b'})}
const params=(tenant=HEAD)=>new URLSearchParams({client_id:tenant===HEAD?'client-a':'client-b',
  resource:base+'/api/mcp/'+tenant,redirect_uri:redirect,scope:'odeon.read',response_type:'code',
  code_challenge:challenge,code_challenge_method:'S256',state:'state'})
const request=(route,p,headers={})=>new Request(base+route,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',...headers},body:p})
function setup(extra={}){
  const h=createHarness()
  h.setScenario({env,authUser:{id:user},fixtures:{tenants:[{id:HEAD,name:'Fictional <A>'},{id:DEMO,name:'Fictional B'}],
    tenant_memberships:[{id:'member-a',tenant_id:HEAD,person_id:'person-a',auth_user_id:user,status:'active',role_id:'role-a'}],
    roles:[{id:'role-a',tenant_id:HEAD,key:'owner'}]},rpcResults:{mcp_oauth_limit:true,mcp_oauth_exchange:user},...extra})
  return h
}
test('staging issuer is fail closed and publishes exact OAuth metadata',async()=>{
  const h=setup()
  const r=await h.load('app/.well-known/oauth-authorization-server/route.ts').GET()
  assert.equal(r.status,200)
  const m=await r.json()
  assert.equal(m.issuer,base)
  assert.equal(m.authorization_response_iss_parameter_supported,true)
  assert.deepEqual(m.code_challenge_methods_supported,['S256'])
  for(const bad of [{...env,NEXT_PUBLIC_SUPABASE_URL:'https://production.example'},{...env,ENABLE_ODEON_MCP:'false'}]){
    const x=setup({env:bad})
    assert.equal(x.load('lib/mcp/auth.ts').configuration(HEAD),null)
    assert.equal((await x.load('app/.well-known/oauth-authorization-server/route.ts').GET()).status,404)
  }
})
test('authorization requires exact resource, redirect URI, scope, PKCE and active membership',async()=>{
  const h=setup(), route=h.load('app/api/mcp-oauth/authorize/route.ts')
  const get=p=>route.GET(new Request(base+'/api/mcp-oauth/authorize?'+p))
  for(const [k,v] of [['resource',base+'/api/mcp/'+DEMO],['redirect_uri','https://evil.example'],['scope','odeon.write'],['code_challenge_method','plain']]){
    const p=params();p.set(k,v);assert.equal((await get(p)).status,400)
  }
  assert.equal((await get(params(DEMO))).status,403)
  const response=await get(params())
  assert.equal(response.status,200)
  assert.match(await response.text(),/Fictional &lt;A&gt;/)
  assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/)
})
test('consent POST requires same-origin CSRF and issues only a hashed single-use code',async()=>{
  const h=setup(), route=h.load('app/api/mcp-oauth/authorize/route.ts'), nonce='N'.repeat(43), p=params()
  p.set('csrf',nonce);p.set('decision','approve')
  assert.equal((await route.POST(request('/api/mcp-oauth/authorize',p))).status,400)
  const canonical=params();canonical.sort()
  const headers={origin:base,cookie:'__Host-mcp-consent='+digest(nonce+':'+canonical.toString())}
  const modified=new URLSearchParams(p);modified.set('state','tampered')
  assert.equal((await route.POST(request('/api/mcp-oauth/authorize',modified,headers))).status,400)
  const r=await route.POST(request('/api/mcp-oauth/authorize',p,headers))
  assert.equal(r.status,303)
  const target=new URL(r.headers.get('location'));assert.equal(target.origin,'https://chatgpt.com')
  assert.equal(target.searchParams.get('iss'),base);assert.equal(target.searchParams.get('state'),'state')
  const insert=h.getQueries().find(q=>q.table==='mcp_oauth_grants'&&q.operation==='insert')
  assert.equal(insert.payload.code_hash,digest(target.searchParams.get('code')))
  assert.equal(insert.payload.tenant_id,HEAD)
})
test('token exchange binds client, resource and PKCE; opaque values never stored in plaintext',async()=>{
  const h=setup(), route=h.load('app/api/mcp-oauth/token/route.ts')
  const p=new URLSearchParams({client_id:'client-a',resource:base+'/api/mcp/'+HEAD,grant_type:'authorization_code',code:'C'.repeat(43),code_verifier:verifier,redirect_uri:redirect})
  const other=new URLSearchParams(p);other.set('resource',base+'/api/mcp/'+DEMO)
  assert.equal((await route.POST(request('/api/mcp-oauth/token',other))).status,401)
  const bad=new URLSearchParams(p);bad.set('code_verifier','short')
  assert.equal((await route.POST(request('/api/mcp-oauth/token',bad))).status,400)
  const response=await route.POST(request('/api/mcp-oauth/token',p));assert.equal(response.status,200)
  const token=await response.json()
  const exchange=h.getQueries().find(q=>q.table==='mcp_oauth_exchange')
  assert.equal(exchange.payload.p_challenge,challenge)
  assert.equal(exchange.payload.p_access,digest(token.access_token))
  assert.equal(exchange.payload.p_refresh,digest(token.refresh_token))
  assert.equal(exchange.payload.p_tenant,HEAD)
})
test('staging resource lookup requires exact tenant, client and existing membership',async()=>{
  const raw='Z'.repeat(43), now=Date.now()
  const h=setup({fixtures:{mcp_oauth_grants:[{tenant_id:HEAD,client_id:'client-a',subject:user,access_hash:digest(raw),access_issued_at:new Date(now-1000).toISOString(),access_expires_at:new Date(now+500000).toISOString(),revoked_at:null}],
    tenant_memberships:[{id:'member-a',tenant_id:HEAD,person_id:'person-a',auth_user_id:user,status:'active',role_id:'role-a'}],
    roles:[{id:'role-a',tenant_id:HEAD,key:'owner'}]},enforceRangeFilters:true})
  const a=h.load('lib/mcp/auth.ts')
  const call=tenant=>a.authenticate(new Request(base+'/api/mcp/'+tenant,{headers:{Authorization:'Bearer '+raw}}),a.configuration(tenant))
  assert.equal((await call(HEAD)).context.tenantId,HEAD)
  assert.equal(await call(DEMO),null)
})
test('OAuth login uses verified academy-specific membership, never the legacy app login',async()=>{
  const nonce='Q'.repeat(43), p=params(), canonical=params();canonical.sort()
  p.set('csrf',nonce);p.set('email','fictional@example.invalid');p.set('password','test-only-password')
  const headers={origin:base,cookie:'__Host-mcp-consent='+digest(nonce+':'+canonical.toString())}
  let signIns=0
  const h=setup({serverClient:(_url,_key,{cookies})=>({auth:{signInWithPassword:async({email,password})=>{
    signIns++;assert.equal(email,'fictional@example.invalid');assert.equal(password,'test-only-password')
    cookies.setAll([{name:'sb-test',value:'test-only-session',options:{path:'/'}}])
    return {data:{user:{id:user}},error:null}
  }}})})
  const login=h.load('app/api/mcp-oauth/login/route.ts')
  assert.equal((await login.POST(request('/api/mcp-oauth/login',p))).status,400)
  assert.equal(signIns,0)
  const success=await login.POST(request('/api/mcp-oauth/login',p,headers))
  assert.match(success.headers.get('location'),/\/api\/mcp-oauth\/authorize\?/)
  assert.match(success.headers.get('set-cookie'),/sb-test=test-only-session; Path=\/; HttpOnly/)
  const foreign=params(DEMO), foreignCanonical=params(DEMO);foreignCanonical.sort();foreign.set('csrf',nonce)
  foreign.set('email','fictional@example.invalid');foreign.set('password','test-only-password')
  const denied=await login.POST(request('/api/mcp-oauth/login',foreign,{origin:base,cookie:'__Host-mcp-consent='+digest(nonce+':'+foreignCanonical.toString())}))
  assert.equal(denied.status,403);assert.equal(denied.headers.get('set-cookie'),null)
})
