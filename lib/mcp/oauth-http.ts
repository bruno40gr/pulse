import { configuration } from './auth'
import { stagingIssuerEnabled, redirectUri, safeEqual, hash } from './staging-oauth'
import { getSupabaseAuthUserId, resolveVerifiedMcpMembership } from '@/lib/request-context'

export const privateHeaders={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
export const errorResponse=(error:string,status=400)=>Response.json({error},{status,headers:privateHeaders})
export function origin() {
  if(!stagingIssuerEnabled() || process.env.ENABLE_ODEON_MCP!=='true') return null
  try { const url=new URL(process.env.ODEON_MCP_ORIGIN || ''); return url.protocol==='https:' && url.href===url.origin+'/' ? url.origin : null } catch {return null}
}
export function client(params:URLSearchParams) {
  const base=origin()
  if(!base || params.getAll('resource').length!==1 || params.getAll('client_id').length!==1) return null
  const resource=params.get('resource') || ''
  if(!resource.startsWith(base+'/api/mcp/')) return null
  const config=configuration(resource.slice((base+'/api/mcp/').length))
  return config?.staging && config.resource===resource && config.clientId===params.get('client_id') ? config : null
}
export function authorization(params:URLSearchParams) {
  const config=client(params)
  if(!config || [...params.keys()].some(k=>params.getAll(k).length!==1) ||
    params.get('response_type')!=='code' || params.get('redirect_uri')!==redirectUri ||
    params.get('scope')!=='odeon.read' || params.get('code_challenge_method')!=='S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge') || '') ||
    !params.get('state') || (params.get('state') || '').length>1024) return null
  return config
}
export async function form(request:Request) {
  if(request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded' || !request.body) return null
  const reader=request.body.getReader(), chunks:Uint8Array[]=[]
  let size=0
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return null}chunks.push(value)}
  const params=new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
  if([...params.keys()].some(k=>params.getAll(k).length!==1)) return null
  return params
}
export async function member(request:Request,tenant:string) {
  const subject=await getSupabaseAuthUserId(request)
  if(!subject) return null
  const result=await resolveVerifiedMcpMembership(subject,tenant)
  return result.ok && result.context.membershipStatus==='active' && result.context.tenantId===tenant ? result.context : null
}
export function consentDigest(params:URLSearchParams,nonce:string) {
  const canonical=new URLSearchParams(params);canonical.delete('csrf');canonical.delete('decision');canonical.sort()
  return hash(nonce+':'+canonical.toString())
}
export function csrfValid(request:Request,params:URLSearchParams) {
  const nonce=params.get('csrf') || ''
  const cookie=request.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-mcp-consent='))?.split('=')[1] || ''
  return request.headers.get('origin')===origin() && /^[a-f0-9]{64}$/.test(cookie) && nonce.length===43 && safeEqual(cookie,consentDigest(params,nonce))
}
export const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] || c))
