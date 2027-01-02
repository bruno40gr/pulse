import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import { authorization, csrfValid, errorResponse, form, origin, privateHeaders } from '@/lib/mcp/oauth-http'
import { limit } from '@/lib/mcp/staging-oauth'
import { resolveVerifiedMcpMembership } from '@/lib/request-context'
export const runtime='nodejs'
export const dynamic='force-dynamic'

/** Uses the existing identity provider, but never the legacy academy-password
 * fallback or a hardcoded school. The browser receives only its own Auth cookie. */
export async function POST(request:Request) {
  try {
    if(!origin()) return errorResponse('not_found',404)
    const params=await form(request)
    if(!params) return errorResponse('invalid_request')
    const email=params.get('email')?.trim() || '',password=params.get('password') || ''
    params.delete('email');params.delete('password')
    if(!csrfValid(request,params)) return errorResponse('invalid_request')
    const config=authorization(params)
    if(!config || email.length>254 || !email.includes('@') || !password || password.length>1024) return errorResponse('invalid_request')
    if(!await limit('login:'+config.tenant,30)) return errorResponse('slow_down',429)
    params.delete('csrf')
    const response=NextResponse.redirect(new URL('/api/mcp-oauth/authorize?'+params.toString(),config.issuer),303)
    Object.entries(privateHeaders).forEach(([name,value])=>response.headers.set(name,value))
    const supabase=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL || '',process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',{
      cookies:{getAll:()=>[],setAll:(cookies)=>cookies.forEach(({name,value,options})=>response.cookies.set(name,value,{...options,secure:true,httpOnly:true,sameSite:'lax'}))}
    })
    const {data,error}=await supabase.auth.signInWithPassword({email,password})
    if(error || !data.user) return errorResponse('access_denied',403)
    const actor=await resolveVerifiedMcpMembership(data.user.id,config.tenant)
    if(!actor.ok || actor.context.membershipStatus!=='active' || actor.context.tenantId!==config.tenant) return errorResponse('access_denied',403)
    response.cookies.set('__Host-mcp-consent','',{secure:true,httpOnly:true,sameSite:'strict',path:'/',maxAge:0})
    return response
  }catch{return errorResponse('temporarily_unavailable',503)}
}
