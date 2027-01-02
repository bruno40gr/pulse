import { configuration } from '@/lib/mcp/auth'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET(_request:Request,{params}:{params:Promise<{tenant:string}>}) {
  const config=configuration((await params).tenant)
  if(!config) return Response.json({error:'Not found'},{status:404})
  return Response.json({resource:config.resource,authorization_servers:[config.issuer],scopes_supported:['odeon.read'],bearer_methods_supported:['header']},{headers:{'Cache-Control':'no-store'}})
}
