'use client'

import { useEffect, useState } from 'react'
import { pageStyle, cardStyle } from '@/components/account/LoginForm'
import HeadlinerLogo from '@/components/academy/layout/HeadlinerLogo'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { colors, spacing, typography } from '@/lib/tokens'

async function post(tenant: string, body: object) {
  const response = await fetch('/api/academy/parent-portal/email?tenant=' + encodeURIComponent(tenant), {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  return response.ok && (await response.json()).ok === true
}

export const signOutParent = (tenant: string) => post(tenant, { action: 'logout' }).catch(() => false)

export function ParentLogin({ tenant, onSuccess }: { tenant: string; onSuccess: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)
  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function submit(verify: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    const ok = await post(tenant, verify ? { action: 'verify', email, code } : { action: 'send', email }).catch(() => false)
    setBusy(false)
    if (!ok) {
      setError(verify ? 'We couldn’t verify this code. Check the latest email or request a new code.' : 'Couldn’t request a code. Please try again.')
      return
    }
    if (verify) { onSuccess(); return }
    setSent(true)
    setCode('')
    setWait(60)
  }

  return <main style={pageStyle}>
    <form style={{ ...cardStyle, display: 'grid', gap: spacing.lg }} onSubmit={event => { event.preventDefault(); void submit(sent) }}>
      <HeadlinerLogo height={40} />
      <h1 style={{ ...typography.h2, margin: 0 }}>Parent portal</h1>
      {sent ? <>
        <p role="status" style={{ ...typography.body, margin: 0, overflowWrap: 'anywhere' }}>
          If {email} has access, you’ll receive a code by email. Enter it within 10 minutes.
        </p>
        <Input key="code" autoFocus label="Verification code" autoComplete="one-time-code" inputMode="numeric"
          pattern="[0-9]{6,10}" required maxLength={10} value={code} disabled={busy} onChange={event => setCode(event.target.value.trim())} />
      </> : <Input key="email" label="Email address" type="email" autoComplete="email" required maxLength={254}
        value={email} disabled={busy} onChange={event => setEmail(event.target.value)} />}
      {error && <p role="alert" style={{ ...typography.bodySmall, margin: 0, color: colors.error }}>{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Please wait…' : sent ? 'Verify and sign in' : 'Email me a code'}</Button>
      {sent && <>
        <Button type="button" variant="secondary" disabled={busy || wait > 0} onClick={() => void submit(false)}>
          {wait ? 'Resend code in ' + wait + 's' : 'Resend code'}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => { setSent(false); setCode(''); setError('') }}>Use another email</Button>
      </>}
    </form>
  </main>
}
