/**
 * Brand identity: logos, voice, colours, typography and reference designs. Owned by
 * the brand portal, and reachable from Content & Creative.
 */
'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import BrandVoiceSettings, { type BrandVoice } from '@/components/settings/BrandVoiceSettings'
import BrandPortalPanels from '@/components/settings/BrandPortalPanels'
import { brandPortalUrl, type BrandPortal } from '@/lib/brand-portal'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import type { SettingsStyles } from '@/components/settings/settings-styles'

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The brand settings could not be saved.'
}

export function BrandTab({ tenantId, canAccessDesignSystem, inputS, labelS, hintS, cardS, sectionTitleS, sectionSubS }: { tenantId: string; canAccessDesignSystem: boolean } & SettingsStyles) {
  const [logoUrl, setLogoUrl] = useState('')
  const [darkLogoUrl, setDarkLogoUrl] = useState('')
  const [brandVoice, setBrandVoice] = useState<BrandVoice>({ voice: '', text: '', source: '', examples: '' })
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [portal, setPortal] = useState<BrandPortal | null>(null)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const load = async (url: string) => {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      return data
    }
    void Promise.allSettled([
      load(`/api/brand-settings?tenant=${encodeURIComponent(tenantId)}&view=portal`),
      load(brandPortalUrl(tenantId)),
    ]).then(([brand, portalData]) => {
      if (controller.signal.aborted) return
      if (brand.status === 'fulfilled') {
        const data = brand.value
        setLogoUrl(data.logo_on_white_url || '')
        setDarkLogoUrl(data.logo_on_dark_url || '')
        setBrandVoice({ voice: data.brand_voice || '', text: data.brand_markdown || '', source: data.brand_source || '', examples: data.brand_writing_examples ?? (portalData.status === 'fulfilled' ? portalData.value?.design?.voiceExamples : '') ?? '' })
      } else {
        setLoadError('Brand settings could not be loaded. Reload the page to try again.')
      }
      if (portalData.status === 'fulfilled') setPortal(portalData.value)
      setLoading(false)
    })
    return () => controller.abort()
  }, [tenantId])

  const saveBrand = async (changes: Record<string, string>) => {
    const response = await fetch(`/api/brand-settings?tenant=${encodeURIComponent(tenantId)}&view=portal`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    })
    if (!response.ok) throw new Error((await response.json()).error)
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await saveBrand({ logo_on_white_url: logoUrl, logo_on_dark_url: darkLogoUrl })
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const uploadLogo = async (event: React.ChangeEvent<HTMLInputElement>, setUrl: (url: string) => void) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploadingLogo(true)
    setError('')
    setSaved(false)
    try {
      const form = new FormData()
      form.set('file', file)
      const response = await fetch(`/api/account/email-signoff/logo?tenant=${encodeURIComponent(tenantId)}&scope=brand`, { method: 'POST', body: form })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setUrl(data.url)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setUploadingLogo(false)
    }
  }

  if (loading) return <LoadingSkeleton label="Loading brand settings" variant="cards" rows={4} />
  if (loadError) return <p role="alert" style={{ color: colors.error }}>{loadError}</p>

  return (
    <>
      {/* Logo */}
      <div style={cardS}>
        <h2 style={sectionTitleS}>Logo</h2>
        <p style={sectionSubS}>We recommend adding two versions of your logo, for use on white and dark backgrounds.</p>
        <p style={hintS}>Logo uploads are stored in public Supabase Storage so they can appear in emails and published artwork. A pasted link keeps the image at its existing host.</p>
        <div style={{ marginTop: spacing.xl }}>
          <label htmlFor="logo-on-white" style={labelS}>Logo on white</label>
          <input id="logo-on-white" type="url" maxLength={2048} value={logoUrl} onChange={e => setLogoUrl(e.target.value)} placeholder="https://yourbrand.com/logo-on-white.png" style={inputS} />
          <label htmlFor="upload-logo-on-white" style={labelS}>Upload logo on white</label>
          <input id="upload-logo-on-white" style={inputS} type="file" accept="image/png,image/jpeg,image/webp" disabled={saving || uploadingLogo} onChange={event => void uploadLogo(event, setLogoUrl)} />
          {logoUrl && (
            <img src={logoUrl} alt="Logo on white preview" style={{ marginTop: spacing.md, maxHeight: '64px', borderRadius: radius.md, background: '#fff', padding: spacing.sm }} />
          )}
          <label htmlFor="logo-on-dark" style={{ ...labelS, marginTop: spacing.xl }}>Logo on dark</label>
          <input id="logo-on-dark" type="url" maxLength={2048} value={darkLogoUrl} onChange={e => setDarkLogoUrl(e.target.value)} placeholder="https://yourbrand.com/logo-on-dark.png" style={inputS} />
          <label htmlFor="upload-logo-on-dark" style={labelS}>Upload logo on dark</label>
          <input id="upload-logo-on-dark" style={inputS} type="file" accept="image/png,image/jpeg,image/webp" disabled={saving || uploadingLogo} onChange={event => void uploadLogo(event, setDarkLogoUrl)} />
          {darkLogoUrl && <img src={darkLogoUrl} alt="Logo on dark preview" style={{ marginTop: spacing.md, maxHeight: '64px', borderRadius: radius.md, background: '#111', padding: spacing.sm }} />}
          {error && <p role="alert" style={{ color: colors.error }}>{error}</p>}
          {saved && <p role="status" style={{ color: colors.success }}>Logos saved.</p>}
          <div style={{ marginTop: spacing.xl }}>
            <Button variant="primary" onClick={handleSave} disabled={saving || uploadingLogo}>{uploadingLogo ? 'Uploading…' : saving ? 'Saving…' : 'Save logo'}</Button>
          </div>
        </div>
      </div>

      <BrandVoiceSettings tenant={tenantId} initial={brandVoice} onSave={async voice => {
        await saveBrand({ brand_voice: voice.voice, brand_markdown: voice.text, brand_source: voice.source, brand_writing_examples: voice.examples })
        setBrandVoice(voice)
      }} />

      {portal
        ? <BrandPortalPanels tenant={tenantId} initial={portal} logo={logoUrl} writingExample={brandVoice.examples} />
        : <p role="alert" style={{ color: colors.error }}>The visual identity and reference designs could not be loaded.</p>}

    </>
  )
}

/* ───────────────────────── AI highlights ───────────────────────── */

