import { createBrowserClient } from '@supabase/ssr'
import { accountDataReviewFetch } from '@/lib/account-data-review'

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: accountDataReviewFetch } }
  )
}