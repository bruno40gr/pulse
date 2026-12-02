#!/usr/bin/env node
/**
 * Create one runner token for the Opus1 importer.
 *
 *   OPUS_IMPORT_TENANT_ID=<tenant uuid> SUPABASE_SERVICE_ROLE_KEY=... \
 *   NEXT_PUBLIC_SUPABASE_URL=... node scripts/create-opus-import-token.mjs
 *
 * The plaintext token is printed once and is never stored. Only its SHA-256 hash
 * is written to opus_import_runner_tokens.
 */
import { createHash, randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY
const tenantId = process.env.OPUS_IMPORT_TENANT_ID
if (!url || !serviceRole || !tenantId) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and OPUS_IMPORT_TENANT_ID.')
  process.exit(1)
}

const token = randomBytes(32).toString('base64url')
const tokenHash = createHash('sha256').update(token).digest('hex')
const supabase = createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } })
const { data, error } = await supabase
  .from('opus_import_runner_tokens')
  .insert({ tenant_id: tenantId, label: process.env.OPUS_IMPORT_TOKEN_LABEL || 'Opus1 importer', token_hash: tokenHash })
  .select('id, label, tenant_id, created_at')
  .single()
if (error) {
  console.error(error.message)
  process.exit(1)
}

console.log(`Created runner token ${data.id} for tenant ${data.tenant_id}.`)
console.log(`Token (copy now, it will not be shown again): ${token}`)
