import { configuration, authenticate } from '@/lib/mcp/auth'
import { dispatch, versions } from '@/lib/mcp/protocol'
import { runRead } from '@/lib/mcp/readers'
import { limit } from '@/lib/mcp/staging-oauth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { randomUUID } from 'node:crypto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = {'Cache-Control':'private, no-store',Vary:'Authorization, Origin'}
type Params = {params:Promise<{tenant:string}>}
const reply = (data:unknown,status=200,extra:Record<string,string>={})=>Response.json(data,{status,headers:{...headers,...extra}})
export async function POST(request:Request,{params}:Params) {
  const {tenant}=await params
  const config=configuration(tenant)
  if(!config) return reply({error:'Not found'},404)
  // Browser requests from another origin are forbidden. Server-to-server clients omit Origin.
  const origin=request.headers.get('origin')
  if(origin && origin!==new URL(config.resource).origin) return reply({error:'Forbidden origin'},403)
  try {
    const actor=await authenticate(request,config)
    if(!actor) return reply({error:'Authentication required'},401,{'WWW-Authenticate':`Bearer resource_metadata="${config.metadata}", scope="odeon.read"`})
    if(config.staging && !await limit('read:'+actor.context.membershipId,60)) return reply({error:'Rate limit exceeded'},429,{'Retry-After':'60'})
    if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json') return reply({error:'JSON required'},415)
    const version=request.headers.get('mcp-protocol-version')
    if(version && !versions.includes(version)) return reply({error:'Unsupported MCP protocol'},400)
    if(!request.body) return reply({error:'Request body required'},400)
    // Bound bytes even if the client omits or lies about Content-Length.
    const reader=request.body.getReader()
    const chunks:Uint8Array[]=[]
    let bytes=0
    for(;;){
      const {done,value}=await reader.read()
      if(done) break
      bytes+=value.byteLength
      if(bytes>32768){await reader.cancel();return reply({error:'Request too large'},413)}
      chunks.push(value)
    }
    let raw:unknown
    try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return reply({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
    const requestId=randomUUID()
    const audit:{tenant_id:string,membership_id:string,request_id:string,tool:string,outcome:string}[]=[]
    const result=await dispatch(raw,actor.context,(name,args)=>runRead(actor.context,name,args),(tool,outcome)=>{
      if(config.staging) audit.push({tenant_id:tenant,membership_id:actor.context.membershipId,request_id:requestId,tool,outcome})
      // Never log token contents, prompts, arguments or records.
      console.info(JSON.stringify({event:'odeon_mcp_tool',requestId,tenantId:tenant,membershipId:actor.context.membershipId,tokenFingerprint:actor.tokenFingerprint,tool,outcome}))
    })
    if(audit.length){ const {error}=await supabaseAdmin.from('mcp_read_audit').insert(audit);if(error) throw Error('Audit unavailable') }
    return result===null?new Response(null,{status:202,headers}):reply(result)
  } catch {
    return reply({error:'Access or source could not be verified'},503)
  }
}
export async function GET(request:Request,{params}:Params) {
  const config=configuration((await params).tenant)
  if(!config) return reply({error:'Not found'},404)
  const origin=request.headers.get('origin')
  if(origin && origin!==new URL(config.resource).origin) return reply({error:'Forbidden origin'},403)
  try {
    if(!await authenticate(request,config)) return reply({error:'Authentication required'},401,{'WWW-Authenticate':`Bearer resource_metadata="${config.metadata}", scope="odeon.read"`})
    return reply({error:'SSE streams are not supported; use POST'},405,{Allow:'POST'})
  }catch{return reply({error:'Access could not be verified'},503)}
}
