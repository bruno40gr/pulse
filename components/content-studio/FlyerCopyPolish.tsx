'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { colors, spacing } from '@/lib/tokens'

export type FlyerCopy = { headline: string; supportingText: string; ctaLabel: string }

/**
 * One polish for the whole flyer message: headline, supporting text and call to action are
 * read together so the three say one thing, in the school's saved voice.
 */
export default function FlyerCopyPolish({ tenant, copy, onApply, disabled }: {
  tenant: string
  copy: FlyerCopy
  onApply: (copy: FlyerCopy) => void
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const empty = !copy.headline.trim() && !copy.supportingText.trim() && !copy.ctaLabel.trim()

  const polish = async () => {
    if (busy || empty) return
    setBusy(true)
    setError('')
    controller.current = new AbortController()
    try {
      const response = await fetch(`/api/website-content/generate?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.current.signal,
        body: JSON.stringify({ field: 'flyerContent', ...copy }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'AI Polish couldn’t finish. Please try again.')
      const content = result.content as Partial<FlyerCopy> | undefined
      if (!content || typeof content.headline !== 'string' || typeof content.supportingText !== 'string' ||
        typeof content.ctaLabel !== 'string') throw new Error('AI Polish couldn’t finish. Your copy hasn’t changed.')
      onApply({ headline: content.headline, supportingText: content.supportingText, ctaLabel: content.ctaLabel })
    } catch (issue) {
      if (!controller.current?.signal.aborted) setError(issue instanceof Error ? issue.message : 'AI Polish couldn’t finish. Your copy hasn’t changed.')
    } finally { setBusy(false) }
  }

  return <div style={{ display: 'grid', gap: spacing.sm }}>
    <div>
      <Button type="button" variant="secondary" disabled={busy || disabled || empty} aria-busy={busy} onClick={() => void polish()}>
        {busy ? 'Polishing…' : 'AI Polish'}
      </Button>
    </div>
    {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
  </div>
}