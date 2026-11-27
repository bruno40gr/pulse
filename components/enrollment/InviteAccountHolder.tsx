'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'

type Terms = { version: string; published_at: string }

async function call(url: string, body?: unknown) {
  const response = await fetch(url, { cache: 'no-store', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'The invitation could not be created.')
  return data
}

/** Owner-only invite. The family accepts; staff never records acceptance. */
export function InviteAccountHolder({ tenantId, accountId, personId, email }: { tenantId: string; accountId: string; personId: string; email: string }) {
  const endpoint = `/api/academy/invitations?tenant=${encodeURIComponent(tenantId)}`
  const [terms, setTerms] = useState<Terms[] | null>(null)
  const [version, setVersion] = useState('v1')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState('')
  const [to, setTo] = useState(email)
  const [link, setLink] = useState('')
  const [expires, setExpires] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void call(endpoint).then(body => {
      if (!active) return
      const rows: Terms[] = Array.isArray(body.terms) ? body.terms : []
      setTerms(rows)
      if (rows[0]) setSelected(rows[0].version)
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [endpoint])

  async function publish() {
    setBusy(true); setError('')
    try {
      await call(endpoint, { action: 'publish_terms', version, body: text })
      const body = await call(endpoint)
      const rows: Terms[] = Array.isArray(body.terms) ? body.terms : []
      setTerms(rows); setSelected(version); setText('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Terms could not be published.') }
    finally { setBusy(false) }
  }

  async function invite() {
    setBusy(true); setError(''); setLink('')
    try {
      const body = await call(endpoint, { action: 'invite', account_id: accountId, person_id: personId, email: to.trim(), terms_version: selected })
      setLink(`${window.location.origin}${body.accept_path}`)
      setExpires(String(body.expires_at || ''))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The invitation could not be created.') }
    finally { setBusy(false) }
  }

  return <DenseSectionPanel title="Account-holder registration">
    <Notice>The family completes registration and accepts the terms themselves. This creates a single-use link and does not email anyone yet, and it records no acceptance on their behalf.</Notice>
    {error && <Notice variant="warning">{error}</Notice>}
    {terms === null ? <p>Loading published terms…</p> : terms.length === 0 ? <>
      <p>No terms have been published for this school. Publish a version first; published versions can never be edited, so a change becomes a new version.</p>
      <FieldGrid>
        <Input label="Version" value={version} maxLength={40} onChange={event => setVersion(event.target.value)} />
      </FieldGrid>
      <Textarea label="Terms and conditions text" value={text} rows={8} maxLength={200000} onChange={event => setText(event.target.value)} />
      <Button disabled={busy || version.trim().length < 1 || text.trim().length < 20} onClick={() => void publish()}>{busy ? 'Publishing…' : 'Publish terms version'}</Button>
    </> : <>
      <FieldGrid>
        <Select label="Published terms" value={selected} onChange={event => setSelected(event.target.value)}>{terms.map(term => <option key={term.version} value={term.version}>{term.version} · {new Date(term.published_at).toLocaleDateString()}</option>)}</Select>
        <Input label="Send invitation to" type="email" value={to} onChange={event => setTo(event.target.value)} />
      </FieldGrid>
      <Button disabled={busy || !selected || !to.trim()} onClick={() => void invite()}>{busy ? 'Creating…' : 'Create invitation link'}</Button>
      {link && <>
        <p>Single-use link, expires {expires ? new Date(expires).toLocaleString() : 'in 7 days'}. Copy it now — it is not shown again.</p>
        <Input label="Invitation link" readOnly value={link} onFocus={event => event.currentTarget.select()} />
        <Button variant="secondary" onClick={() => void navigator.clipboard?.writeText(link)}>Copy link</Button>
      </>}
    </>}
  </DenseSectionPanel>
}
