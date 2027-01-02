import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { ACCESS_COOKIE_NAME, getAccessScope, readAccessSession } from '@/lib/access'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireAccountAdministrator } from '@/lib/request-context'
import { DEFAULT_TENANT } from '@/lib/tenant'
import { findLoginMembership } from '@/lib/membership-logins'
import { accountDataReviewEnabled, accountDataReviewFetch } from '@/lib/account-data-review'

/** One page view issues many requests; each used to repeat the same membership query. Cached for a
 * short window so a burst costs one lookup. Access revocation still lands within the TTL. */
const MEMBERSHIP_TTL_MS = 30_000
type Membership = Awaited<ReturnType<typeof findLoginMembership>>
const membershipCache = new Map<string, { membership: Membership | null; at: number }>()
function rememberMembership(authUserId: string, membership: Membership | null) {
  if (membershipCache.size >= 500) {
    const oldest = membershipCache.keys().next()
    if (!oldest.done) membershipCache.delete(oldest.value)
  }
  membershipCache.set(authUserId, { membership, at: Date.now() })
}

export async function middleware(request: NextRequest) {
  // Before public/webhook/import bypasses: a review must never send or save.
  if (accountDataReviewEnabled() && (
    !['GET', 'HEAD'].includes(request.method)
    || request.nextUrl.pathname.startsWith('/api/') && ![
      '/api/contacts', '/api/contacts/family', '/api/contacts/billing', '/api/funding/cases',
    ].includes(request.nextUrl.pathname)
    || request.nextUrl.pathname.startsWith('/auth/')
  )) return NextResponse.json({ error: 'This review is read-only.' }, { status: 403 })
  const startedAt = Date.now()
  const host = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    request.nextUrl.hostname
  )
    ?.split(':')[0]
    ?.toLowerCase()
  const pathname = request.nextUrl.pathname
  // The family shell contains no data. The schedule route verifies the
  // separate family cookie and its grant before returning any personal data.
  if (process.env.ENABLE_PARENT_PORTAL === 'true' && process.env.ENABLE_PARENT_ACCESS === 'true' &&
      process.env.ENABLE_PARENT_EMAIL_CODES === 'true' && (
        (pathname === '/parent-portal' && request.method === 'GET') ||
        (pathname === '/api/academy/parent-portal/email' && request.method === 'POST') ||
        (((pathname === '/api/academy/parent-portal' && request.method === 'GET') ||
          (pathname === '/api/academy/parent-portal/lesson-changes' && (request.method === 'GET' || request.method === 'POST')) ||
          ((pathname === '/api/academy/parent-portal/makeups' || pathname === '/api/academy/parent-portal/notes' || pathname === '/api/academy/parent-portal/billing' || pathname === '/api/academy/parent-portal/contact' || pathname === '/api/academy/parent-portal/dependents' || pathname === '/api/academy/parent-portal/lessons') && request.method === 'POST')) &&
          request.cookies.getAll().some(c => /^odeon-parent(?:\.\d+)?$/.test(c.name)))
      )) {
    const response = NextResponse.next({ request })
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
  // The staging-only deployment has no public application, legacy login or write routes.
  const mcpPath = pathname === '/.well-known/oauth-authorization-server' ||
    /^\/api\/mcp-oauth\/(authorize|login|token|revoke)$/.test(pathname) ||
    /^\/api\/mcp\/[0-9a-f-]{36}$/.test(pathname) ||
    /^\/\.well-known\/oauth-protected-resource\/api\/mcp\/[0-9a-f-]{36}$/.test(pathname)
  if (mcpPath) return NextResponse.next({request})
  if (process.env.ENABLE_ODEON_MCP_STAGING_ISSUER === 'true') return NextResponse.json({error:'Not found'},{status:404})
  // Import routes authenticate themselves: runner Bearer tokens for upload/status,
  // and an Owner/Admin membership for review/approval.
  if (pathname === '/api/imports/opus' || pathname.startsWith('/api/imports/opus/')) return NextResponse.next({ request })
  // Agent import links authenticate themselves with a single-use token in the
  // request body. The token never appears in the URL path.
  if (pathname === '/agent/import' || pathname.startsWith('/api/agent/import')) return NextResponse.next({ request })
  const isBetaPath = pathname === '/odeon-demo' || pathname.startsWith('/odeon-demo/') || pathname === '/beta' || pathname.startsWith('/beta/')
  // Read-only website delivery authenticates its own server token; public assets
  // independently verify that the image belongs to currently published content.
  if (request.method === 'GET' && (pathname === '/api/website-content/public' || pathname === '/api/website-content/public/assets')) return NextResponse.next({ request })
  // Static, non-personal fallback avatar must also load through image optimization.
  if (pathname === '/avatars/staff-default.svg' || /^\/avatars\/staging-(owner|admin|staff|assistant|tester)\.svg$/.test(pathname)) return NextResponse.next({ request })
  // Twilio cannot present a Pulse session. These handlers authenticate requests
  // using Twilio's signed webhook headers, so bypass session middleware entirely.
  // The internal reconciliation handler separately requires a strong bearer secret.
  if (pathname === '/api/twilio/webhook' || pathname === '/api/twilio/status' || pathname === '/api/calls/status'
    || pathname === '/api/internal/sms-reconcile' || pathname === '/api/internal/gmail-sync') {
    return NextResponse.next({ request })
  }
  // RSVP capture is public; the guest-list endpoint remains session protected.
  if (pathname === '/api/event-rsvps/public' && request.method === 'POST') return NextResponse.next({ request })
  const isPublicPath = pathname === '/login'
    || pathname === '/signup'
    || pathname === '/claim'
    || pathname === '/register/accept'
    || pathname === '/api/register/accept'
    || pathname === '/forgot-password'
    || pathname === '/reset-password'
    || pathname.startsWith('/auth/')
    || pathname === '/demo'
    || pathname.startsWith('/api/access/')
    || pathname === '/api/account/claim'
    || pathname === '/api/account/confirm'
    || pathname === '/api/account/recovery'
    || pathname === '/api/intake'
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: accountDataReviewFetch },
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            request.cookies.set({ name, value, ...options })
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set({ name, value, ...options })
          )
        },
      },
    }
  )

  // These identity paths are independent. Run both complete checks concurrently.
  //
  // Cost note: this runs on every matched request, and one dashboard view issues about nine API
  // calls. Two things keep that affordable without weakening the check:
  //  - getClaims() verifies the session JWT locally (keys are cached) instead of asking Auth over
  //    the network on every request.
  //  - the membership lookup is cached for 30 seconds per auth user, so a burst of requests costs
  //    one query, not nine. Revoking access still lands within the TTL.
  let verifiedLogin = false
  const personalAccess = (async () => {
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
    const claim = claimsData?.claims as { sub?: unknown } | undefined
    const authUserId = typeof claim?.sub === 'string' ? claim.sub : ''
    if (claimsError || !authUserId) return null
    verifiedLogin = true
    const cached = membershipCache.get(authUserId)
    if (cached && Date.now() - cached.at < MEMBERSHIP_TTL_MS) return cached.membership
    const membership = await findLoginMembership(authUserId)
    const active = membership?.status === 'active' ? membership : null
    rememberMembership(authUserId, active)
    return active
  })()
  const legacyAccess = (async () => {
    const legacySession = await readAccessSession(request.cookies.get(ACCESS_COOKIE_NAME)?.value)
    let legacyAuthorized = false
    let legacyMembershipId: string | undefined
    if (legacySession) {
      const scope = getAccessScope(legacySession.actor)
      if (scope.kind === 'demo') {
        legacyAuthorized = true
      } else {
        const { data } = await supabaseAdmin
          .from('tenant_memberships')
          .select('id')
          .eq('person_id', legacySession.actor.personId)
          .eq('legacy_access_enabled', true)
          .in('status', ['unclaimed', 'invited', 'active'])
          .maybeSingle()
        legacyAuthorized = Boolean(data)
        legacyMembershipId = data?.id
      }
    }
    return { legacySession, legacyAuthorized, legacyMembershipId }
  })()
  const [personalMembership, { legacySession, legacyAuthorized, legacyMembershipId }] = await Promise.all([personalAccess, legacyAccess])

  if (request.method === 'GET' && /^\/api\/(leads|contacts)\/[^/]+$/.test(pathname)) {
    console.info('[slidepanel][middleware]', { pathname, durationMs: Date.now() - startedAt })
  }

  const isAuthorized = legacyAuthorized || Boolean(personalMembership)
  // Only the two family APIs and the portal shell accept a verified login
  // without a staff membership. The APIs still check the database grant.
  if (!isAuthorized && verifiedLogin && !request.headers.has('X-Pulse-Workspace') &&
      process.env.ENABLE_PARENT_PORTAL === 'true' && process.env.ENABLE_PARENT_ACCESS === 'true' &&
      ((request.method === 'GET' && (pathname === '/parent-portal' || pathname === '/api/academy/parent-portal')) ||
       (request.method === 'POST' && pathname === '/api/academy/parent-portal/claim'))) {
    supabaseResponse.headers.set('Cache-Control', 'private, no-store')
    return supabaseResponse
  }
  const requestedTenant = request.nextUrl.searchParams.get('tenant')

  if (pathname.startsWith('/api/') && personalMembership && requestedTenant && requestedTenant !== personalMembership.tenant_id) {
    return NextResponse.json({ error: 'You do not have access to this account.' }, { status: 403 })
  }

  if (pathname.startsWith('/api/') && !isPublicPath) {
    // Match request-context's legacy-first resolution. The client hint can only
    // reject a stale tab's request; it never establishes identity or access.
    const workspace = legacyAuthorized ? legacyMembershipId : personalMembership?.id
    const expected = request.headers.get('X-Pulse-Workspace')
    if (!isAuthorized || (expected && expected !== workspace)) {
      return NextResponse.json({ error: 'Sign in to continue.' }, {
        status: 401, headers: { 'X-Pulse-Session': 'required', 'Cache-Control': 'private, no-store' },
      })
    }
    if (pathname === '/api/account/session' && request.method === 'GET') {
      const response = NextResponse.json({
        workspace: workspace ?? null,
        expiresAt: legacyAuthorized ? legacySession?.expiresAt : null,
      }, { headers: { 'Cache-Control': 'private, no-store' } })
      // A session check can itself rotate the Supabase refresh cookie.
      supabaseResponse.cookies?.getAll().forEach(cookie => response.cookies.set(cookie))
      return response
    }
  }

  // Tenant isolation: a demo session may only read its own demo tenant.
  if (pathname.startsWith('/api/') && legacySession) {
    const scope = getAccessScope(legacySession.actor)
    if (scope.kind === 'demo') {
      if (requestedTenant && requestedTenant !== scope.tenantId) {
        return NextResponse.json({ error: 'You do not have access to this account.' }, { status: 403 })
      }
    }
  }

  if (!isPublicPath && !isAuthorized) {
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('next', pathname + request.nextUrl.search)
    return NextResponse.redirect(loginUrl)
  }

  // Beta is a preview of fictional sample data, so any signed-in member of this
  // school may open it: the shared password session, and personal owner, admin or
  // staff accounts. Cross-tenant selection and anonymous visitors stay blocked.
  // Design, Website content and the prototype lab keep the stricter personal
  // administrator check.
  if (isBetaPath) {
    if (!legacySession) {
      const requestedTenantMatches = !requestedTenant || requestedTenant === personalMembership?.tenant_id
      if (!personalMembership || !requestedTenantMatches) return NextResponse.redirect(new URL('/dashboard/settings', request.url))
    }
  } else if (pathname === '/dashboard/design' || pathname.startsWith('/dashboard/design/')
    || pathname === '/dashboard/website-content' || pathname.startsWith('/dashboard/website-content/')
    || pathname === '/content-studio-prototype' || pathname.startsWith('/content-studio-prototype/')) {
    const tenantId = requestedTenant || personalMembership?.tenant_id || DEFAULT_TENANT
    const designAccess = await requireAccountAdministrator(request, tenantId)
    if (!designAccess.ok) return NextResponse.redirect(new URL('/dashboard/settings', request.url))
  }

  if (host === 'heycohen.headlinerma.com' && pathname === '/') {
    return NextResponse.rewrite(new URL('/dashboard', request.url))
  }

  if (host === 'leads.headlinerma.com' && pathname === '/') {
    return NextResponse.redirect(new URL('/dashboard/leads', request.url))
  }

  if (isBetaPath) {
    supabaseResponse.headers.set('X-Robots-Tag', 'noindex, nofollow')
    supabaseResponse.headers.set('Cache-Control', 'private, no-store')
  }
  return supabaseResponse
}

export const config = {
  // Static files do not need a session. Every matched request costs a middleware invocation plus a
  // Supabase auth round-trip and a membership lookup, so keep images, fonts and icons out of it.
  matcher: ['/api/:path*', '/auth/:path*', '/((?!_next/static|_next/image|favicon.ico|avatars/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?|ttf)$).*)'],
}