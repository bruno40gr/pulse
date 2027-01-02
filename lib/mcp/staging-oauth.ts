import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Config } from './auth'

// Deliberately pinned to the isolated, fictional Odeon database. Never enable this
// issuer for real academy data without independent review and separate approval.
export function stagingIssuerEnabled() {
  try {
    return process.env.ENABLE_ODEON_MCP_STAGING_ISSUER==='true' &&
      new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').origin==='https://xpnygavujqmzkdmcktdm.supabase.co'
  } catch { return false }
}
export const hash = (value:string)=>createHash('sha256').update(value).digest('hex')
export const randomToken = ()=>randomBytes(32).toString('base64url')
export const challengeFor = (value:string)=>createHash('sha256').update(value).digest('base64url')
export const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect'
export function safeEqual(a:string,b:string) {
  const x=Buffer.from(a),y=Buffer.from(b)
  return x.length===y.length && timingSafeEqual(x,y)
}
export function validVerifier(value:string) {return /^[A-Za-z0-9._~-]{43,128}$/.test(value)}
export async function limit(bucket:string,max:number) {
  const {data,error}=await supabaseAdmin.rpc('mcp_oauth_limit',{p_bucket:bucket,p_limit:max})
  if(error) throw Error('OAuth rate limiter unavailable')
  return data===true
}
export async function stageClaims(token:string,config:Config):Promise<Record<string,unknown>> {
  if(!stagingIssuerEnabled()) return {active:false}
  const {data,error}=await supabaseAdmin.from('mcp_oauth_grants')
    .select('subject,access_issued_at,access_expires_at').eq('tenant_id',config.tenant)
    .eq('client_id',config.clientId).eq('access_hash',hash(token)).is('revoked_at',null)
    .gt('access_expires_at',new Date().toISOString()).maybeSingle()
  if(error) throw Error('OAuth grant lookup unavailable')
  if(!data) return {active:false}
  return {active:true,iss:config.issuer,aud:config.resource,client_id:config.clientId,sub:data.subject,
    scope:'odeon.read',iat:Math.floor(Date.parse(data.access_issued_at)/1000),exp:Math.floor(Date.parse(data.access_expires_at)/1000)}
}
