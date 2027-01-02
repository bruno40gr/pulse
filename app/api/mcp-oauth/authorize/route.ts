import { authorization, consentDigest, csrfValid, errorResponse, escapeHtml, form, member, origin, privateHeaders } from '@/lib/mcp/oauth-http'
import { hash, limit, randomToken, redirectUri } from '@/lib/mcp/staging-oauth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getSupabaseAuthUserId } from '@/lib/request-context'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const cookie='__Host-mcp-consent'
export async function GET(request:Request) {
  try {
    const url=new URL(request.url), params=url.searchParams, config=authorization(params)
    if(!config || url.search.length>8192) return errorResponse('invalid_request')
    if(!await getSupabaseAuthUserId(request)) {
      const nonce=randomToken()
      const fields=[...params.entries(),['csrf',nonce]].map(([k,v])=>'<input type="hidden" name="'+escapeHtml(k)+'" value="'+escapeHtml(v)+'">').join('')
      return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sign in to Odeon staging</title><main><h1>Sign in to Odeon staging</h1><p>Use your fictional academy test account. Only read-only ChatGPT access is supported.</p><form method="post" action="/api/mcp-oauth/login">'+fields+'<label>Email <input type="email" name="email" autocomplete="username" required></label><label>Password <input type="password" name="password" autocomplete="current-password" required></label><button>Sign in</button></form></main></html>',{headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Set-Cookie':cookie+'='+consentDigest(params,nonce)+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=300'}})
    }
    const actor=await member(request,config.tenant)
    if(!actor) return errorResponse('access_denied',403)
    if(!await limit('consent:'+actor.membershipId,15)) return errorResponse('slow_down',429)
    const {data,error}=await supabaseAdmin.from('tenants').select('name').eq('id',config.tenant).single()
    if(error || !data) return errorResponse('access_denied',403)
    const nonce=randomToken()
    const fields=[...params.entries(),['csrf',nonce]].map(([k,v])=>'<input type="hidden" name="'+escapeHtml(k)+'" value="'+escapeHtml(v)+'">').join('')
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connect Odeon</title><main><h1>Connect ChatGPT to Odeon staging</h1><p>Academy: '+escapeHtml(data.name)+'</p><p>Allow read-only access to scheduling, attendance, staffing, enrollment and billing, limited to your academy permissions. No changes can be made. This connection expires within 24 hours.</p><form method="post" action="/api/mcp-oauth/authorize">'+fields+'<button name="decision" value="approve">Allow access</button> <button name="decision" value="deny">Cancel</button></form></main></html>',{headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Set-Cookie':cookie+'='+consentDigest(params,nonce)+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=300'}})
  } catch {return errorResponse('temporarily_unavailable',503)}
}
export async function POST(request:Request) {
  try {
    if(!origin()) return errorResponse('not_found',404)
    const params=await form(request)
    if(!params || !csrfValid(request,params)) return errorResponse('invalid_request')
    const config=authorization(params)
    if(!config || !['approve','deny'].includes(params.get('decision') || '')) return errorResponse('invalid_request')
    const actor=await member(request,config.tenant)
    if(!actor?.authUserId) return errorResponse('access_denied',403)
    if(!await limit('consent:'+actor.membershipId,15)) return errorResponse('slow_down',429)
    const target=new URL(redirectUri)
    target.searchParams.set('state',params.get('state') || '')
    target.searchParams.set('iss',config.issuer)
    if(params.get('decision')==='deny') target.searchParams.set('error','access_denied')
    else {
      const code=randomToken()
      const {error}=await supabaseAdmin.from('mcp_oauth_grants').insert({
        tenant_id:config.tenant,subject:actor.authUserId,client_id:config.clientId,redirect_uri:redirectUri,
        challenge:params.get('code_challenge'),code_hash:hash(code),code_expires_at:new Date(Date.now()+120000).toISOString()
      })
      if(error) throw Error('Could not create grant')
      target.searchParams.set('code',code)
    }
    return new Response(null,{status:303,headers:{...privateHeaders,Location:target.href,'Set-Cookie':cookie+'=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'}})
  } catch {return errorResponse('temporarily_unavailable',503)}
}
