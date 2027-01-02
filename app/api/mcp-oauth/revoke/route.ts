import { client, errorResponse, form, origin, privateHeaders } from '@/lib/mcp/oauth-http'
import { hash, limit } from '@/lib/mcp/staging-oauth'
import { supabaseAdmin } from '@/lib/supabase/admin'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export async function POST(request:Request) {
  try {
    if(!origin()) return errorResponse('not_found',404)
    const params=await form(request),config=params&&client(params)
    if(!params || !config || request.headers.has('authorization') || params.has('client_secret')) return errorResponse('invalid_client',401)
    if(!await limit('revoke:'+config.tenant,120)) return errorResponse('slow_down',429)
    const token=params.get('token') || ''
    if(/^[A-Za-z0-9_-]{43}$/.test(token)){
      const digest=hash(token)
      const {error}=await supabaseAdmin.from('mcp_oauth_grants').update({revoked_at:new Date().toISOString()})
        .eq('tenant_id',config.tenant).eq('client_id',config.clientId).or('access_hash.eq.'+digest+',refresh_hash.eq.'+digest)
      if(error) throw Error('Could not revoke grant')
    }
    return new Response(null,{status:200,headers:privateHeaders})
  }catch{return errorResponse('temporarily_unavailable',503)}
}
