'use client'

import { useEffect, useState } from 'react'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { spacing } from '@/lib/tokens'

type Evidence = { account_name: string; student_name: string; service: string; accepted: boolean; source_version: string | null }

export function OpusTerms({ tenant }: { tenant: string }) {
  const [records, setRecords] = useState<Evidence[]>()
  const [error, setError] = useState(false)
  const [search, setSearch] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/academy/opus-terms?tenant=' + encodeURIComponent(tenant), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (response.status === 403) return []
        if (!response.ok) throw Error()
        const { records } = await response.json()
        if (!Array.isArray(records)) throw Error()
        return records
      })
      .then(rows => { if (!controller.signal.aborted) setRecords(rows) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [tenant])
  if (error) return <p role="alert">Could not load Opus1 acceptance history.</p>
  if (!records) return <LoadingSkeleton rows={1} label="Loading acceptance history" />
  if (!records.length) return null
  const matches = records.filter(r => [r.account_name,r.student_name,r.service].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return <details>
    <summary>Opus1 terms accepted for {records.filter(r => r.accepted).length} of {records.length} subscriptions</summary>
    <div style={{ display: 'grid', gap: spacing.md, marginTop: spacing.md, overflowWrap: 'anywhere' }}>
      <Input label="Find a family, student or service" type="search" value={search} onChange={e => setSearch(e.target.value)} />
      {matches.length === 0 && <p>No matching subscriptions.</p>}
      <div style={{ maxHeight: '45vh', overflowY: 'auto', display: 'grid', gap: spacing.md }}>
        {matches.map((r,i) => <div key={i}>
          <strong>{[r.account_name, r.student_name, r.service].filter(Boolean).join(' · ')}</strong>
          <p>{r.accepted ? '✓ Accepted in Opus1 · ' + r.source_version : 'No Opus1 acceptance on file'}</p>
        </div>)}
      </div>
    </div>
  </details>
}

export function EnrollmentVersion({ tenant, timezone, text, effective, version }: {
  tenant: string; timezone?: string; text: string; effective: string; version: number
}) {
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [published,setPublished] = useState(false)
  let today: string
  try {
    today = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone || undefined }).format(new Date())
  } catch { return <p>Check your school timezone before publishing.</p> }
  if (today < effective) return <p>Available to publish from {effective}.</p>
  async function publish() {
    setBusy(true)
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
      const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
      const name = effective + '-v' + version + '-' + fingerprint.slice(0,12)
      const response = await fetch('/api/academy/invitations?tenant=' + encodeURIComponent(tenant), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish_terms', version: name, body: text }),
      })
      const result = await response.json()
      if (!response.ok || result.version !== name || result.sha256 !== fingerprint) {
        setMessage(result.error || 'Could not confirm publication. Check the enrollment version before retrying.')
        return
      }
      setMessage('Available in enrollment as ' + name + '. No invitations sent.')
      setPublished(true)
    } catch { setMessage('Check the enrollment version before retrying.') }
    finally { setBusy(false) }
  }
  return <div>
    {!published && <Button type="button" variant="secondary" disabled={busy} onClick={publish}>Make available for enrollment</Button>}
    {message && <p role="status">{message}</p>}
  </div>
}
