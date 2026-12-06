import { supabaseAdmin } from './admin'

// The standalone CRM project is retired. Its tables (lead_intakes, crm_contacts,
// lead_events, follow_ups, gmail_*) live in Odeon, so this name resolves to the
// same client. Keeping it means routes written against the old name need no edit,
// and no deployment has to configure CRM_* credentials that no longer exist.
export const crmSupabaseAdmin = supabaseAdmin

