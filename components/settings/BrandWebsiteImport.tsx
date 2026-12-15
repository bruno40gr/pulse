'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { requestBrandSource } from '@/lib/brand-portal'
import type { WebsiteIdentity } from '@/lib/brand-website'
import { colors, radius, spacing, typography } from '@/lib/tokens'


export function BrandSwatch({ name, hex }: { name: string; hex: string }) {
  return <span role="img" aria-label={`${name} ${hex}`} title={`${name} ${hex}`} style={{
    display: 'inline-block', flexShrink: 0, width: spacing['3xl'], height: spacing['3xl'],
    borderRadius: radius.sm, border: `1px solid ${colors.border}`, background: hex,
  }} />
}

export default function BrandWebsiteImport({ tenant, website, onApply, applyLabel, onReset }: {
  tenant: string; website: string; onApply: (identity: WebsiteIdentity) => void | Promise<void>; applyLabel?: string; onReset?: () => void
}) {
  const [url, setUrl] = useState(website)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<WebsiteIdentity | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const stack = { display: 'grid', gap: spacing.md }

  async function inspect() {
    setBusy(true)
    setResult(null)
    setError('')
    setStatus('')
    onReset?.()
    try {
      const identity = await requestBrandSource<WebsiteIdentity>(tenant, 'website', { url: url.trim() })
      setResult(identity)
      if (!applyLabel) await onApply(identity)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Studio could not open this website.')
    } finally {
      setBusy(false)
    }
  }

  return <div style={{ ...stack, paddingBlock: spacing.md }}>
      <Input label="Website" type="url" placeholder="https://your-school.com" maxLength={2048}
        value={url} disabled={busy} onChange={event => { setUrl(event.target.value); setResult(null); setError(''); setStatus(''); onReset?.() }} />
      <div><Button type="button" variant="secondary" disabled={busy || !url.trim()} onClick={() => void inspect()}>
        {busy ? 'Reading website…' : 'Read website'}
      </Button></div>
      {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
      {result && <>
        <a href={result.url} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>Open source website</a>
        {result.colors.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }} aria-label="Suggested website colors">
          {result.colors.map(hex => <span key={hex} style={{ display: 'grid', justifyItems: 'center', gap: spacing.xs, ...typography.helper }}>
            <BrandSwatch name="Suggested color" hex={hex} />{hex}
          </span>)}
        </div>}
        {result.heading && <span>Display · {result.heading}</span>}
        {result.body && <span>Body · {result.body}</span>}
        {result.warnings?.map(warning => <p key={warning} role="status" style={{ ...typography.helper, color: colors.textSecondary, margin: 0 }}>{warning}</p>)}
        {!result.colors.length && !result.heading && !result.body
          ? <p role="status" style={{ margin: 0 }}>No colors or fonts were found. You can add them manually.</p>
          : applyLabel && <div><Button type="button" variant="secondary" onClick={() => {
            onApply(result)
            setStatus('Added to your draft.')
          }}>{applyLabel}</Button></div>}
      </>}
      {status && <p role="status" style={{ color: colors.success, margin: 0 }}>{status}</p>}
    </div>
}
