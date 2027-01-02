import { origin, errorResponse, privateHeaders } from '@/lib/mcp/oauth-http'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export async function GET() {
  const base=origin()
  if(!base) return errorResponse('not_found',404)
  return Response.json({issuer:base,authorization_endpoint:base+'/api/mcp-oauth/authorize',
    token_endpoint:base+'/api/mcp-oauth/token',revocation_endpoint:base+'/api/mcp-oauth/revoke',
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],
    code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],
    revocation_endpoint_auth_methods_supported:['none'],scopes_supported:['odeon.read'],
    authorization_response_iss_parameter_supported:true},{headers:privateHeaders})
}
