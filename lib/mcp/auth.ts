import { resolveVerifiedMcpMembership } from '@/lib/request-context'
import { stagingIssuerEnabled, stageClaims } from './staging-oauth'
import { createHash } from 'node:crypto'

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export function configuration(tenant: string) {
  if (process.env.ENABLE_ODEON_MCP !== 'true' || !uuid.test(tenant)) return null
  try {
    const base = new URL(process.env.ODEON_MCP_ORIGIN || '')
    const issuer = new URL(process.env.ODEON_MCP_ISSUER || '')
    const staging = stagingIssuerEnabled()
    if(process.env.ENABLE_ODEON_MCP_STAGING_ISSUER==='true' && !staging) return null
    const introspection = new URL(staging ? base.origin+'/api/mcp-oauth/token' : process.env.ODEON_MCP_INTROSPECTION_URL || '')
    if ([base,issuer,introspection].some(url=>url.protocol!=='https:' || url.username || url.password || url.search || url.hash) ||
        base.pathname!=='/' || issuer.origin!==introspection.origin) return null
    // Dedicated authorization server only. A normal Supabase access token grants
    // much broader access to the Data API and must never be handed to an MCP client.
    if (issuer.origin===new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').origin) return null
    if(staging && issuer.href!==base.href) return null
    const introspectionId=staging?'internal':process.env.ODEON_MCP_INTROSPECTION_ID
    const introspectionSecret=staging?'internal':process.env.ODEON_MCP_INTROSPECTION_SECRET
    if(!introspectionId || !introspectionSecret || introspectionId.includes(':')) return null
    const clients = JSON.parse(process.env.ODEON_MCP_CLIENTS || '{}') as Record<string,string>
    const clientId = Object.hasOwn(clients,tenant) ? clients[tenant] : null
    if (typeof clientId !== 'string' || !clientId.trim() || Object.values(clients).filter(id=>id===clientId).length!==1) return null
    const path = '/api/mcp/' + tenant
    return { resource:base.origin+path, metadata:base.origin+'/.well-known/oauth-protected-resource'+path, issuer:issuer.href.replace(/\/$/,''), introspection:introspection.href, introspectionId,introspectionSecret,clientId,tenant,staging }
  } catch { return null }
}
export type Config = NonNullable<ReturnType<typeof configuration>>

/** RFC 7662 response, from the configured authorization server only.
 * Its subject is the verified Odeon/Supabase Auth UUID (not an email match).
 * One dedicated resource and OAuth client per academy. */
export function verifiedSubject(claims: Record<string,unknown>, config: Config, now=Math.floor(Date.now()/1000)) {
  const audience=Array.isArray(claims.aud)?claims.aud:[claims.aud]
  if(claims.active!==true || claims.iss!==config.issuer || audience.length!==1 || audience[0]!==config.resource ||
    claims.client_id!==config.clientId || typeof claims.sub!=='string' || !uuid.test(claims.sub) ||
    typeof claims.exp!=='number' || claims.exp<=now || typeof claims.iat!=='number' || claims.iat>now+30 || claims.exp-claims.iat>900 ||
    typeof claims.scope!=='string' || !claims.scope.split(' ').includes('odeon.read')) return null
  return claims.sub
}
export async function authenticate(request: Request, config: Config) {
  const token = /^Bearer ([A-Za-z0-9._~+\/-]{32,8192}=*)$/i.exec(request.headers.get('authorization') || '')?.[1]
  if (!token) return null
  // Introspect every request: the authorization server can revoke the grant,
  // and a fresh membership/role lookup enforces Odeon permissions independently.
  let claims:unknown
  if(config.staging) claims=await stageClaims(token,config)
  else {
  const response=await fetch(config.introspection,{
    method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),
    headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json',
      Authorization:'Basic '+Buffer.from(encodeURIComponent(config.introspectionId)+':'+encodeURIComponent(config.introspectionSecret)).toString('base64')},
    body:new URLSearchParams({token,token_type_hint:'access_token'})
  })
  if(!response.ok) throw Error('Authorization server unavailable')
  const text=await response.text()
  if(text.length>16000) throw Error('Invalid token introspection')
  claims=JSON.parse(text)
  }
  if(!claims || typeof claims!=='object' || Array.isArray(claims)) return null
  const subject=verifiedSubject(claims as Record<string,unknown>,config)
  if(!subject) return null
  const member = await resolveVerifiedMcpMembership(subject,config.tenant)
  if (!member.ok || member.context.tenantId !== config.tenant || member.context.membershipStatus !== 'active') return null
  return {context:member.context, tokenFingerprint:createHash('sha256').update(token).digest('hex').slice(0,24)}
}
