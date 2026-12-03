'use client'

import { useEffect, useState } from 'react'
import { Button, Notice, PageContainer, PageHeader, SurfacePanel } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { colors, spacing, typography } from '@/lib/tokens'

type Validation = { report_type: 'attendance' | 'subscriptions'; expires_at: string }
type Result = { batch_id: string; report_type: 'attendance' | 'subscriptions'; summary: Record<string, number> }

export default function AgentImportClient() {
  const [token, setToken] = useState('')
  const [checking, setChecking] = useState(true)
  const [validation, setValidation] = useState<Validation | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)

  useEffect(() => {
    const value = window.location.hash.slice(1).trim()
    setToken(value)
    if (!value) { setChecking(false); setError('This upload link is incomplete or has expired.'); return }
    void fetch('/api/agent/import/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: value }),
    }).then(async response => {
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'This upload link is no longer valid.')
      setValidation(data as Validation)
      setError('')
    }).catch(cause => setError(cause instanceof Error ? cause.message : 'This upload link is no longer valid.'))
      .finally(() => setChecking(false))
  }, [])

  async function upload() {
    if (!file || !token || uploading) return
    setUploading(true)
    setError('')
    try {
      const form = new FormData()
      form.set('token', token)
      form.set('file', file)
      const response = await fetch('/api/agent/import', { method: 'POST', body: form })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'The CSV could not be uploaded.')
      setResult(data as Result)
      window.history.replaceState({}, '', '/agent/import')
      setToken('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The CSV could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  return <PageContainer>
    <PageHeader title="Upload import" />
    <SurfacePanel style={{ maxWidth: 680, display: 'grid', gap: spacing.lg }}>
      {checking ? <LoadingSkeleton label="Checking upload link" variant="cards" rows={2} /> : result ? <>
        <div>
          <h2 style={{ ...typography.h2, color: colors.text, margin: 0 }}>Upload accepted</h2>
          <p style={{ ...typography.body, color: colors.textSecondary, margin: `${spacing.sm} 0 0` }}>
            {result.report_type === 'attendance' ? 'Attendance' : 'Subscriptions'} import staged for review.
          </p>
        </div>
        <div style={{ ...typography.bodySmall, color: colors.textSecondary }}>
          {result.summary.total} rows · {result.summary.review || 0} need review
        </div>
        <p style={{ ...typography.body, color: colors.text, margin: 0 }}>An admin can review and approve it in Imports.</p>
      </> : validation ? <>
        <div>
          <h2 style={{ ...typography.h2, color: colors.text, margin: 0 }}>{validation.report_type === 'attendance' ? 'Attendance import' : 'Subscriptions import'}</h2>
          <p style={{ ...typography.bodySmall, color: colors.textSecondary, margin: `${spacing.xs} 0 0` }}>Link expires {new Date(validation.expires_at).toLocaleTimeString()}.</p>
        </div>
        <label style={{ display: 'grid', gap: spacing.sm, ...typography.body, color: colors.text }}>
          CSV file
          <input type="file" accept=".csv,text/csv" onChange={event => setFile(event.target.files?.[0] || null)} />
        </label>
        {error && <Notice variant="error">{error}</Notice>}
        <div><Button onClick={() => void upload()} disabled={!file || uploading}>{uploading ? 'Uploading…' : 'Upload CSV'}</Button></div>
      </> : <Notice variant="error">{error || 'This upload link is no longer valid.'}</Notice>}
    </SurfacePanel>
  </PageContainer>
}
