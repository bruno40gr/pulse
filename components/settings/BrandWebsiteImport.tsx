'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { Input } from '@/components/ui/Input'
import { requestBrandSource } from '@/lib/brand-portal'
import { colors, radius, spacing, typography } from '@/lib/tokens'

type WebsiteIdentity = { url: string; canEmbed: boolean; colors: string[]; heading: string; body: string }

export function BrandSwatch({ name, hex }: { name: string; hex: string }) {
  return <span role="img" aria-label={`${name} ${hex}`} title={`${name} ${hex}`} style={{
    display: 'inline-block', flexShrink: 0, width: spacing['3xl'], height: spacing['3xl'],
    borderRadius: radius.sm, border: `1px solid ${colors.border}`, background: hex,
  }} />
}

export default function BrandWebsiteImport({ tenant, website, onApply }: {
  tenant: string; website: string; onApply: (identity: WebsiteIdentity) => void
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
    try {
      setResult(await requestBrandSource<WebsiteIdentity>(tenant, 'website', { url: url.trim() }))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Studio could not open this website.')
    } finally {
      setBusy(false)
    }
  }

  return <Disclosure summary="Import from website">
    <div style={{ ...stack, paddingBlock: spacing.md }}>
      <Input label="Public website URL" type="url" placeholder="https://your-school.com" maxLength={2048}
        value={url} disabled={busy} onChange={event => { setUrl(event.target.value); setResult(null); setError(''); setStatus('') }} />
      <div><Button type="button" variant="secondary" disabled={busy || !url.trim()} onClick={() => void inspect()}>
        {busy ? 'Reading website…' : 'Inspect website'}
      </Button></div>
      {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
      {result && <>
        <a href={result.url} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>Open source website</a>
        {result.canEmbed
          ? <iframe title="Brand website preview" src={result.url} sandbox="" referrerPolicy="no-referrer" loading="lazy"
            style={{ width: '100%', height: '18rem', border: `1px solid ${colors.border}`, borderRadius: radius.md }} />
          : <p style={{ ...typography.helper, color: colors.textSecondary, margin: 0 }}>This site limits embedding. Open it in a new tab to see the source.</p>}
        {result.colors.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }} aria-label="Suggested website colors">
          {result.colors.map(hex => <span key={hex} style={{ display: 'grid', justifyItems: 'center', gap: spacing.xs, ...typography.helper }}>
            <BrandSwatch name="Suggested color" hex={hex} />{hex}
          </span>)}
        </div>}
        {result.heading && <span>Suggested heading font · {result.heading}</span>}
        {result.body && <span>Suggested body font · {result.body}</span>}
        {!result.colors.length && !result.heading && !result.body
          ? <p role="status" style={{ margin: 0 }}>Studio could not find a palette or fonts. You can enter them below.</p>
          : <div><Button type="button" variant="secondary" onClick={() => {
            onApply(result)
            setStatus('Suggestions added to your draft. Edit and save your visual identity below.')
          }}>Use suggested colors and fonts</Button></div>}
      </>}
      {status && <p role="status" style={{ color: colors.success, margin: 0 }}>{status}</p>}
    </div>
  </Disclosure>
}
