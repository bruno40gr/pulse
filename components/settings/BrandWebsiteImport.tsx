'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { requestBrandSource } from '@/lib/brand-portal'
import type { WebsiteIdentity } from '@/lib/brand-website'
import { colors, radius, spacing } from '@/lib/tokens'


export function BrandSwatch({ name, hex }: { name: string; hex: string }) {
  return <span role="img" aria-label={`${name} ${hex}`} title={`${name} ${hex}`} style={{
    display: 'inline-block', flexShrink: 0, width: spacing['3xl'], height: spacing['3xl'],
    borderRadius: radius.sm, border: `1px solid ${colors.border}`, background: hex,
  }} />
}

export default function BrandWebsiteImport({ tenant, website, onApply }: {
  tenant: string; website: string; onApply: (identity: WebsiteIdentity) => void | Promise<void>
}) {
  const [url, setUrl] = useState(website)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stack = { display: 'grid', gap: spacing.md }

  async function inspect() {
    setBusy(true)
    setError('')
    try {
      const identity = await requestBrandSource<WebsiteIdentity>(tenant, 'website', { url: url.trim() })
      if (!identity.colors.length && !identity.heading && !identity.body && !identity.logos?.length) {
        throw new Error('No branding could be detected from this page.')
      }
      await onApply(identity)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The website could not be read. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <div style={{ ...stack, paddingBlock: spacing.md }}>
      <Input label="Website" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" placeholder="your-school.com" maxLength={2048}
        value={url} disabled={busy} onChange={event => { setUrl(event.target.value); setError('') }} />
      <div><Button type="button" variant="secondary" disabled={busy || !url.trim()} onClick={() => void inspect()}>
        {busy ? 'Importing brand…' : 'Import brand'}
      </Button></div>
      {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    </div>
}
