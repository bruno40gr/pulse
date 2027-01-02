import { client, errorResponse, form, origin, privateHeaders } from '@/lib/mcp/oauth-http'
import { challengeFor, hash, limit, randomToken, redirectUri, validVerifier } from '@/lib/mcp/staging-oauth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { resolveVerifiedMcpMembership } from '@/lib/request-context'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export async function POST(request:Request) {
  try {
    if(!origin()) return errorResponse('not_found',404)
    if(request.headers.has('authorization')) return errorResponse('invalid_client',401)
    const params=await form(request)
    const config=params&&client(params)
    if(!params || !config || params.has('client_secret')) return errorResponse('invalid_client',401)
    if(!await limit('exchange:'+config.tenant,120)) return errorResponse('slow_down',429)
    const kind=params.get('grant_type'), raw=params.get(kind==='authorization_code'?'code':'refresh_token') || ''
    if(!['authorization_code','refresh_token'].includes(kind || '')) return errorResponse('unsupported_grant_type')
    if(!/^[A-Za-z0-9_-]{43}$/.test(raw)) return errorResponse('invalid_grant')
    const verifier=params.get('code_verifier') || ''
    if(kind==='authorization_code' && (!validVerifier(verifier) || params.get('redirect_uri')!==redirectUri)) return errorResponse('invalid_grant')
    const access=randomToken(), refresh=randomToken()
    const {data:subject,error}=await supabaseAdmin.rpc('mcp_oauth_exchange',{
      p_tenant:config.tenant,p_client:config.clientId,p_kind:kind,p_hash:hash(raw),
      p_challenge:challengeFor(verifier),p_redirect:params.get('redirect_uri') || '',
      p_access:hash(access),p_refresh:hash(refresh)
    })
    if(error) throw Error('Grant exchange failed')
    if(typeof subject!=='string') return errorResponse('invalid_grant')
    const actor=await resolveVerifiedMcpMembership(subject,config.tenant)
    if(!actor.ok || actor.context.membershipStatus!=='active' || actor.context.tenantId!==config.tenant) {
      await supabaseAdmin.from('mcp_oauth_grants').update({revoked_at:new Date().toISOString()}).eq('access_hash',hash(access))
      return errorResponse('invalid_grant')
    }
    return Response.json({access_token:access,token_type:'Bearer',expires_in:600,refresh_token:refresh,scope:'odeon.read'},{headers:privateHeaders})
  } catch {return errorResponse('temporarily_unavailable',503)}
}
