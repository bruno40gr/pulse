import { createClient } from '@supabase/supabase-js'

// The standalone CRM project is retired; every deployment uses ODEON. Keep this
// client name for the routes that were written against it, and reuse ODEON when no
// separate CRM credentials are configured.
const url = process.env.CRM_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!
const key = process.env.CRM_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!

export const crmSupabaseAdmin = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
})
