'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Notice } from '@/components/ui/Notice'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { PageContainer } from '@/components/ui/PageContainer'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { colors, radius, spacing, typography } from '@/lib/tokens'

type Invitation = { person_name: string; account_name: string; email: string; expires_at: string; terms_version: string; terms_body: string; terms_sha256: string }

/** The account holder completes this. Staff never accept terms for another person. */
export default function AcceptInvitationPage() {
  const [token, setToken] = useState('')
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState('')
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1) || window.location.search).get('token') || ''
    setToken(value)
    if (!value) { setError('This link is missing its invitation code.'); return }
    let active = true
    void fetch('/api/register/accept', { cache: 'no-store', headers: { 'X-Invitation': value } })
      .then(async response => { const body = await response.json(); if (!response.ok) throw new Error(body.error || 'This invitation could not be loaded.'); return body as Invitation })
      .then(body => { if (active) setInvitation(body) })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'This invitation could not be loaded.') })
    return () => { active = false }
  }, [])

  async function accept() {
    if (busy || !checked) return
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/register/accept', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Acceptance could not be recorded.')
      setAccepted(String(body.accepted_at || ''))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Acceptance could not be recorded.') }
    finally { setBusy(false) }
  }

  return <PageContainer maxWidth="760px">
    <main style={{ display: 'grid', gap: spacing.lg, maxWidth: 760, margin: '0 auto', padding: `${spacing.xl} 0`, color: colors.text }}>
      <h1 style={{ fontFamily: typography.fontDisplay, fontSize: typography.size2xl, fontWeight: typography.weightSemibold, color: colors.text, margin: 0 }}>Account registration</h1>
      {!invitation && !error && <LoadingSkeleton label="Loading invitation" />}
      {error && <Notice variant="warning">{error}</Notice>}
      {!invitation && !error && !busy && token === '' && <Notice>Ask the school for a new invitation link.</Notice>}
      {accepted ? <>
        <Notice>Registration complete. You accepted version {invitation?.terms_version} on {new Date(accepted).toLocaleString()}. A copy is held by the school.</Notice>
        <p style={{ ...typography.bodySmall, color: colors.textSecondary }}>Nothing was charged and no payment method was saved.</p>
      </> : invitation && <>
        <p>{invitation.person_name || invitation.email} · {invitation.account_name}</p>
        <p style={{ ...typography.bodySmall, color: colors.textSecondary }}>This link expires {new Date(invitation.expires_at).toLocaleString()} and can be used once.</p>
        <section aria-label={`Terms version ${invitation.terms_version}`} style={{ display: 'grid', gap: spacing.sm }}>
          <SectionTitle as="h2" variant="card">Terms and conditions · {invitation.terms_version}</SectionTitle>
          <div style={{ maxHeight: '45dvh', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: spacing.md, border: `1px solid ${colors.border}`, borderRadius: radius.md, background: colors.surface }}>{invitation.terms_body}</div>
        </section>
        <Checkbox label={`I am ${invitation.person_name || 'the account holder'} and I have read and accept these terms (${invitation.terms_version}).`} checked={checked} onChange={event => setChecked(event.target.checked)} disabled={busy} />
        {error && <Notice variant="warning">{error}</Notice>}
        <Button disabled={busy || !checked} onClick={() => void accept()}>{busy ? 'Recording acceptance…' : 'Accept terms and finish registration'}</Button>
      </>}
    </main>
  </PageContainer>
}
