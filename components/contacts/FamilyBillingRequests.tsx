'use client'

import { useEffect, useState } from 'react'
import { Button, DenseSectionPanel } from '@/components/ui'

type Review = { id: string; requester: string; kind: string; payer: string; summary: string; date: string }

export function FamilyBillingRequests({ url }: { url: string }) {
  const [rows, setRows] = useState<Review[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const endpoint = url + '&familyRequests=1'
  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint, { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (response.ok) {
        const result = await response.json()
        if (!controller.signal.aborted && Array.isArray(result)) setRows(result)
      } else if (response.status !== 403) setError(true)
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [endpoint])
  async function respond(id: string, status: string) {
    setBusy(true)
    setError(false)
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }) })
      if (!response.ok) throw Error()
      setRows(await response.json())
    } catch { setError(true) } finally { setBusy(false) }
  }
  if (!rows.length && !error) return null
  return <DenseSectionPanel title="Family billing requests" contentStyle={{ display: 'grid', gap: 16 }}>
    {error && <div role="alert">Could not confirm billing requests. Reopen Billing to refresh.</div>}
    {rows.length > 0 && <span>Review only. Issue invoices and apply billing changes separately.</span>}
    {rows.map(row => <div key={row.id}>
      <strong>{row.kind === 'payer' ? 'Change payer to ' + row.payer : 'Custom invoice'}</strong> · {row.summary}
      <p>{row.requester} · {row.date}</p>
      <Button disabled={busy} size="sm" onClick={() => respond(row.id, 'reviewed')}>Mark reviewed</Button>{' '}
      <Button disabled={busy} size="sm" variant="secondary" onClick={() => respond(row.id, 'declined')}>Decline</Button>
    </div>)}
  </DenseSectionPanel>
}
