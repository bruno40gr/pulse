/**
 * AI Insights settings: how eagerly the school is alerted. Retention, billing and
 * growth intelligence, so it belongs with Insights, not with brand identity.
 */
'use client'

import { useEffect, useState } from 'react'
import { Button, Modal, ModalBody, ModalHeader } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { ControlButton } from '@/components/ui/ControlButton'
import { colors, interaction, spacing, typography } from '@/lib/tokens'

const FOCUS_OPTIONS = [
  { value: 'retention', label: 'Retention' },
  { value: 'billing', label: 'Billing' },
  { value: 'growth', label: 'Growth' },
]

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The settings could not be saved.'
}

export function AiHighlightsSettings({ tenantId }: { tenantId: string }) {
  const [threshold, setThreshold] = useState(3)
  const [focusAreas, setFocusAreas] = useState<string[]>(['retention', 'billing', 'growth'])
  const [storedBaseFontSize, setStoredBaseFontSize] = useState(16)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch(`/api/pulse-settings?tenant=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data && !data.error) {
          setThreshold(data.highlight_threshold ?? 3)
          setFocusAreas(data.focus_areas?.length ? data.focus_areas : ['retention', 'billing', 'growth'])
          setStoredBaseFontSize(data.base_font_size ?? 16)
        }
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [tenantId])

  const handleSave = async () => {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const res = await fetch(`/api/pulse-settings?tenant=${tenantId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ highlight_threshold: threshold, focus_areas: focusAreas, base_font_size: storedBaseFontSize }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const toggleFocus = (value: string) => {
    setFocusAreas(prev => prev.includes(value) ? prev.filter(f => f !== value) : [...prev, value])
  }

  return (
    <div>

      {loading ? (
        <LoadingSkeleton label="Loading settings" />
      ) : (
        <div style={{ marginTop: spacing.xl }}>
            {/* Threshold */}
            <div style={{ marginBottom: spacing.xl }}>
              <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightMedium, color: colors.text }}>
                Highlight threshold: {threshold}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm, maxWidth: '480px' }}>
                <span style={{ fontSize: typography.sizeXs, color: colors.textMuted, whiteSpace: 'nowrap' }}>Catch more</span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={threshold}
                  onChange={e => setThreshold(Number(e.target.value))}
                  style={{ flex: 1, accentColor: interaction.selected, cursor: 'pointer' }}
                />
                <span style={{ fontSize: typography.sizeXs, color: colors.textMuted, whiteSpace: 'nowrap' }}>Only clear signals</span>
              </div>
            </div>

            {/* Focus areas */}
            <div style={{ marginBottom: spacing.xl }}>
              <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightMedium, color: colors.text, marginBottom: spacing.sm }}>
                Focus areas
              </div>
              <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
                {FOCUS_OPTIONS.map(f => {
                  const active = focusAreas.includes(f.value)
                  return (
                    <ControlButton kind="tab" selected={active}
                      key={f.value}
                      onClick={() => toggleFocus(f.value)}

                    >
                      {f.label}
                    </ControlButton>
                  )
                })}
              </div>
            </div>

            {error && <p style={{ color: colors.error, fontSize: typography.sizeBase }}>{error}</p>}
            {saved && <p style={{ color: colors.success, fontSize: typography.sizeBase }}>Saved</p>}

          <Button variant="primary" onClick={handleSave} disabled={saving || focusAreas.length === 0}>
            {saving ? 'Saving...' : 'Save highlights'}
          </Button>
        </div>
      )}
    </div>
  )
}

/* ───────────────────────── Personal account ───────────────────────── */


/** One control on Insights: the settings open in a dialog, never a permanent card. */
export function AiInsightsSettingsButton({ tenantId }: { tenantId: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button variant="secondary" onClick={() => setOpen(true)}>AI insights settings</Button>
    <Modal isOpen={open} ariaLabel="AI insights settings" size="sm" onClose={() => setOpen(false)}>
      <ModalHeader title="AI insights settings" onClose={() => setOpen(false)} />
      <ModalBody><AiHighlightsSettings tenantId={tenantId} /></ModalBody>
    </Modal>
  </>
}
