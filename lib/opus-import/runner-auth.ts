import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'

export function importRunnerTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export type ImportRunnerIdentity = {
  tokenId: string
  tenantId: string
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,200})$/i.exec(header.trim())
  return match ? match[1] : null
}

/** Runner credentials can upload and read their own batch status; they cannot approve. */
export async function authenticateImportRunner(request: Request): Promise<ImportRunnerIdentity | null> {
  const token = bearerToken(request)
  if (!token) return null
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .select('id, tenant_id, active')
    .eq('token_hash', importRunnerTokenHash(token))
    .maybeSingle()
  if (error || !data || data.active !== true || typeof data.tenant_id !== 'string') return null
  void supabaseAdmin
    .from('opus_import_runner_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', data.id)
    .then(() => undefined, () => undefined)
  return { tokenId: data.id, tenantId: data.tenant_id }
}
