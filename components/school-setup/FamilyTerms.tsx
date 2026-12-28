'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { spacing } from '@/lib/tokens'

type Holder = {
  account_id: string; person_id: string; account: string; holder: string; email: string | null
  invitation: string | null; expires_at: string | null; revoked_at: string | null
  sent: boolean; delivery_failed: boolean; accepted_at: string | null
}
type Review = { version: string; versions: string[]; rows: Holder[]; body: string; canSend: boolean }

function status(row: Holder) {
  if (row.accepted_at) return 'Accepted · ' + new Date(row.accepted_at).toLocaleString()
  if (!row.invitation) return 'No invitation'
  if (row.revoked_at) return 'Withdrawn'
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return 'Expired'
  if (row.delivery_failed) return 'Delivery failed'
  return row.sent ? 'Submitted for delivery · awaiting acceptance' : 'Delivery unconfirmed'
}

export default function FamilyTerms({ tenant }: { tenant: string }) {
  const [data,setData] = useState<Review>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [search,setSearch] = useState('')
  const [pending,setPending] = useState(false)
  const [delivery,setDelivery] = useState<Record<string,string>>({})
  const [confirm,setConfirm] = useState<Holder>()
  const [page,setPage] = useState(0)

  async function request(payload: object) {
    const res = await fetch('/api/academy/invitations?tenant=' + encodeURIComponent(tenant), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    })
    const result = await res.json()
    if (!res.ok) throw Error(result.error || 'Unable to load invitations.')
    return result
  }

  async function run(task: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try { await task() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Check invitation status before retrying.') }
    finally { setBusy(false) }
  }

  async function load(version: string | null, index = 0) {
    setConfirm(undefined)
    const result = await request({ action: 'review', version, page: index })
    setData(result)
    setPage(index)
  }

  const matches = data?.rows?.slice(0,100).filter(row => (!pending || !row.accepted_at) &&
    [row.account,row.holder,row.email].join(' ').toLowerCase().includes(search.toLowerCase().trim()))
  return <details onToggle={event => {
    if (event.currentTarget.open) void run(() => load(null))
  }}>
    <summary>Published terms and family responses</summary>
    <div style={{ display: 'grid', minWidth: 0, gap: spacing.md, marginTop: spacing.md, overflowWrap: 'anywhere' }}>
      {busy && <LoadingSkeleton label="Checking invitations" rows={1} />}
      {error && <p role="alert">{error}</p>}
      {data && !data.version && <p>No published terms.</p>}
      {data?.version && <>
        <Select label="Published version" value={data.version} disabled={busy} onChange={e => void run(() => load(e.target.value))}>
          {data.versions.map(v => <option key={v}>{v}</option>)}
        </Select>
        <details><summary>Read this version</summary><p style={{ whiteSpace: 'pre-wrap' }}>{data.body}</p></details>
        {!data.canSend && <p>Private invitation email is not configured for this school.</p>}
        <Input label="Find a family on this page" type="search" value={search} onChange={e => setSearch(e.target.value)} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setPending(!pending)}>{pending ? 'Show all' : 'Awaiting acceptance'}</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(() => load(data.version,page))}>Refresh</Button>
          {page > 0 && <Button type="button" disabled={busy} onClick={() => void run(() => load(data.version,page-1))}>Previous page</Button>}
          {data.rows.length > 100 && <Button type="button" disabled={busy} onClick={() => void run(() => load(data.version,page+1))}>Next page</Button>}
        </div>
        {!matches?.length && <p>No matching account holders on this page.</p>}
        <div style={{ maxHeight: '50vh', overflowY: 'auto', display: 'grid', gap: spacing.lg }}>
          {matches?.map(row => <div key={row.account_id + row.person_id}>
            <strong>{row.account} · {row.holder}</strong>
            <p>{row.invitation && delivery[row.invitation] && !row.accepted_at && row.sent && !row.revoked_at &&
              status(row) !== 'Expired' ? delivery[row.invitation] + ' · awaiting acceptance' : status(row)}</p>
            {row.sent && row.invitation && !row.accepted_at && data.canSend && <>
              <Button type="button" disabled={busy} variant="secondary" onClick={() => void run(async () => {
                const result = await request({ action: 'delivery', id: row.invitation })
                setDelivery({ ...delivery, [String(row.invitation)]: result.status })
              })}>Check delivery</Button>

            </>}
            {!row.accepted_at && !row.email && <p>No email on file.</p>}
            {data.canSend && row.email && !row.accepted_at && (!row.sent || row.revoked_at || status(row) === 'Expired') &&
              (confirm === row ? <>
                <p>Email version {data.version} to {row.email}?</p>
                <Button type="button" disabled={busy} onClick={() => void run(async () => {
                  const result = await request({ action: 'invite', account_id: row.account_id, person_id: row.person_id,
                    email: row.email, terms_version: data.version })
                  if (!result.submitted) throw Error('Delivery unconfirmed. Refresh before retrying.')
                  await load(data.version,page)
                })}>Send invitation</Button>
                <Button type="button" disabled={busy} variant="secondary" onClick={() => setConfirm(undefined)}>Cancel</Button>
              </> : <Button type="button" disabled={busy} variant="secondary" onClick={() => setConfirm(row)}>Invite account holder</Button>)}
          </div>)}
        </div>
      </>}
    </div>
  </details>
}
