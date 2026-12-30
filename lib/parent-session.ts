import { createServerClient, type CookieOptions } from '@supabase/ssr'
import type { NextResponse } from 'next/server'

const name = 'odeon-parent'
const path = '/api/academy/parent-portal'
export function parentCodesEnabled() {
  return process.env.ENABLE_PARENT_PORTAL === 'true' && process.env.ENABLE_PARENT_ACCESS === 'true' &&
    process.env.ENABLE_PARENT_EMAIL_CODES === 'true'
}

export function parentCookies(request: Request) {
  return (request.headers.get('cookie') || '').split(';').flatMap(entry => {
    const [key, ...rest] = entry.trim().split('=')
    return /^odeon-parent(?:\.\d+)?$/.test(key) ? [{ name: key, value: rest.join('=') }] : []
  })
}

// Never mix staff credentials with the portal. Publish session cookies only
// after the verified Auth user has claimed the approved school account.
export function parentSession(request: Request) {
  const current = parentCookies(request)
  const pending = new Map<string, { value: string; options: CookieOptions }>()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw Error('Missing Auth configuration')
  const client = createServerClient(url, key, {
    cookieOptions: { name, path },
    cookies: {
      getAll: () => current,
      setAll: updates => { for (const item of updates) pending.set(item.name, item) },
    },
  })
  function apply(response: NextResponse, clear = false) {
    const scope = { path, httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production' }
    if (clear) {
      for (const item of current) response.cookies.set(item.name, '', { ...scope, maxAge: 0 })
    } else {
      for (const [key, item] of pending) response.cookies.set(key, item.value, { ...item.options, ...scope })
    }
    return response
  }
  return { auth: client.auth, apply }
}
