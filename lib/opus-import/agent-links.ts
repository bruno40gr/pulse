import { createHash, randomBytes } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { ImportReportType } from './model'

/** Supervised one-time links and durable machine connections share the token table. */
export const AGENT_LINK_TTL_MS = 20 * 60 * 1000
export const AGENT_LINK_LABEL_PREFIX = 'agent-link:'
export const AGENT_CONNECTION_LABEL_PREFIX = 'agent-connection:'
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

type AgentLinkRow = {
  id: string
  tenant_id: string
  label: string
  created_at: string
  last_used_at: string | null
  active: boolean
}

export type AgentLinkSummary = {
  id: string
  report_type: ImportReportType
  created_at: string
  expires_at: string
  used_at: string | null
}

export type AgentLinkLookup =
  | { ok: true; tokenId: string; tenantId: string; reportType: ImportReportType; expiresAt: string }
  | { ok: false; reason: 'invalid' | 'expired' }

export type AgentConnectionSummary = {
  id: string
  report_type: ImportReportType
  created_at: string
  last_used_at: string | null
}

export type AgentConnectionLookup =
  | { ok: true; tokenId: string; tenantId: string; reportType: ImportReportType; mode: 'connection' }
  | { ok: false; reason: 'invalid' }

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function label(reportType: ImportReportType): string {
  return `${AGENT_LINK_LABEL_PREFIX}${reportType}`
}

function connectionLabel(reportType: ImportReportType): string {
  return `${AGENT_CONNECTION_LABEL_PREFIX}${reportType}`
}

function connectionReportTypeFromLabel(value: string): ImportReportType | null {
  if (value === `${AGENT_CONNECTION_LABEL_PREFIX}attendance`) return 'attendance'
  if (value === `${AGENT_CONNECTION_LABEL_PREFIX}subscriptions`) return 'subscriptions'
  return null
}

function reportTypeFromLabel(value: string): ImportReportType | null {
  if (value === `${AGENT_LINK_LABEL_PREFIX}attendance`) return 'attendance'
  if (value === `${AGENT_LINK_LABEL_PREFIX}subscriptions`) return 'subscriptions'
  return null
}

function expiresAt(createdAt: string): string {
  return new Date(Date.parse(createdAt) + AGENT_LINK_TTL_MS).toISOString()
}

export async function createAgentLink(tenantId: string, reportType: ImportReportType) {
  const token = randomBytes(32).toString('base64url')
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .insert({ tenant_id: tenantId, label: label(reportType), token_hash: hashToken(token), active: true })
    .select('id, created_at')
    .single()
  if (error || !data) throw error || new Error('Agent link could not be created.')
  const createdAt = typeof data.created_at === 'string' ? data.created_at : new Date().toISOString()
  return {
    token,
    link: {
      id: data.id as string,
      report_type: reportType,
      created_at: createdAt,
      expires_at: expiresAt(createdAt),
      used_at: null,
    } satisfies AgentLinkSummary,
  }
}

export async function createAgentConnection(tenantId: string, reportType: ImportReportType) {
  const token = randomBytes(32).toString('base64url')
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .insert({ tenant_id: tenantId, label: connectionLabel(reportType), token_hash: hashToken(token), active: true })
    .select('id, created_at')
    .single()
  if (error || !data) throw error || new Error('Agent connection could not be created.')
  return {
    token,
    connection: {
      id: data.id as string,
      report_type: reportType,
      created_at: typeof data.created_at === 'string' ? data.created_at : new Date().toISOString(),
      last_used_at: null,
    } satisfies AgentConnectionSummary,
  }
}

export async function listAgentConnections(tenantId: string): Promise<AgentConnectionSummary[]> {
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .select('id, label, created_at, last_used_at, active')
    .eq('tenant_id', tenantId)
    .eq('active', true)
    .like('label', `${AGENT_CONNECTION_LABEL_PREFIX}%`)
    .order('created_at', { ascending: false })
  if (error) throw error
  return ((data || []) as AgentLinkRow[]).flatMap(row => {
    const reportType = connectionReportTypeFromLabel(row.label)
    if (!reportType) return []
    return [{
      id: row.id,
      report_type: reportType,
      created_at: row.created_at,
      last_used_at: row.last_used_at,
    }]
  })
}

export async function authenticateAgentConnection(token: string): Promise<AgentConnectionLookup> {
  if (!TOKEN_PATTERN.test(token)) return { ok: false, reason: 'invalid' }
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .select('id, tenant_id, label, active')
    .eq('token_hash', hashToken(token))
    .maybeSingle()
  if (error || !data || data.active !== true) return { ok: false, reason: 'invalid' }
  const reportType = connectionReportTypeFromLabel(String(data.label))
  if (!reportType || typeof data.id !== 'string' || typeof data.tenant_id !== 'string') return { ok: false, reason: 'invalid' }
  return { ok: true, tokenId: data.id, tenantId: data.tenant_id, reportType, mode: 'connection' }
}

export async function touchAgentConnection(tokenId: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', tokenId)
    .eq('active', true)
  if (error) throw error
}

export async function revokeAgentConnection(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .update({ active: false })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('active', true)
    .like('label', `${AGENT_CONNECTION_LABEL_PREFIX}%`)
    .select('id')
  if (error) throw error
  return Array.isArray(data) && data.length === 1
}

export async function listAgentLinks(tenantId: string): Promise<AgentLinkSummary[]> {
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .select('id, label, created_at, last_used_at, active')
    .eq('tenant_id', tenantId)
    .eq('active', true)
    .like('label', `${AGENT_LINK_LABEL_PREFIX}%`)
    .order('created_at', { ascending: false })
  if (error) throw error
  const now = Date.now()
  return ((data || []) as AgentLinkRow[]).flatMap(row => {
    const reportType = reportTypeFromLabel(row.label)
    if (!reportType) return []
    const expires = expiresAt(row.created_at)
    if (Date.parse(expires) <= now) return []
    return [{
      id: row.id,
      report_type: reportType,
      created_at: row.created_at,
      expires_at: expires,
      used_at: row.last_used_at,
    }]
  })
}

export async function authenticateAgentLink(token: string): Promise<AgentLinkLookup> {
  if (!TOKEN_PATTERN.test(token)) return { ok: false, reason: 'invalid' }
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .select('id, tenant_id, label, created_at, active')
    .eq('token_hash', hashToken(token))
    .maybeSingle()
  if (error || !data || data.active !== true) return { ok: false, reason: 'invalid' }
  const reportType = reportTypeFromLabel(String(data.label))
  if (!reportType || typeof data.id !== 'string' || typeof data.tenant_id !== 'string') return { ok: false, reason: 'invalid' }
  const expires = expiresAt(String(data.created_at))
  if (Date.parse(expires) <= Date.now()) return { ok: false, reason: 'expired' }
  return { ok: true, tokenId: data.id, tenantId: data.tenant_id, reportType, expiresAt: expires }
}

/** Consume only after a batch is staged. A failed or concurrent consume leaves the link reusable. */
export async function consumeAgentLink(tokenId: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - AGENT_LINK_TTL_MS).toISOString()
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .update({ active: false, last_used_at: new Date().toISOString() })
    .eq('id', tokenId)
    .eq('active', true)
    .gt('created_at', cutoff)
    .select('id')
  if (error) throw error
  return Array.isArray(data) && data.length === 1
}

export async function revokeAgentLink(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('opus_import_runner_tokens')
    .update({ active: false })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('active', true)
    .like('label', `${AGENT_LINK_LABEL_PREFIX}%`)
    .select('id')
  if (error) throw error
  return Array.isArray(data) && data.length === 1
}
