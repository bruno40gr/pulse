/** Opt-in local review boundary. Never enables writes, including RPCs sent with GET. */
export function accountDataReviewEnabled() {
  return process.env.ACCOUNT_DATA_REVIEW_READ_ONLY === '1'
    || process.env.NEXT_PUBLIC_ACCOUNT_DATA_REVIEW_READ_ONLY === '1'
}

export function reviewRequestAllowed(method: string, pathname: string) {
  return ['GET', 'HEAD'].includes(method.toUpperCase())
    && (pathname.startsWith('/rest/v1/') && !pathname.startsWith('/rest/v1/rpc/')
      || pathname === '/auth/v1/user' || pathname === '/auth/v1/.well-known/jwks.json')
}

/** Database GETs can invoke functions, so method-only filtering is insufficient. */
export const accountDataReviewFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (accountDataReviewEnabled()) {
    const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (!configuredUrl || url.origin !== new URL(configuredUrl).origin
      || !reviewRequestAllowed(request.method, url.pathname)) {
      return Response.json({ error: 'This review is read-only.' }, { status: 403 })
    }
  }
  return fetch(input, init)
}