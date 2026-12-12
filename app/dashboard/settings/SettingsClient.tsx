'use client'

import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { ControlButton } from '@/components/ui/ControlButton'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { getActiveTenantId } from '@/lib/tenant'
import { loadAccountContext } from '@/lib/account-context-client'
import { Button, PageContainer, PageHeader } from '@/components/ui'
import AccessManagementClient from '@/components/access/AccessManagementClient'
import OrganisationEmailSettings from '@/components/settings/OrganisationEmailSettings'
import GmailConnections from '@/components/settings/GmailConnections'
import EmailSignatureSettings from '@/components/settings/EmailSignatureSettings'
import BrandVoiceSettings, { type BrandVoice } from '@/components/settings/BrandVoiceSettings'
import BrandPortalPanels from '@/components/settings/BrandPortalPanels'
import StudentPhotoLibrary from '@/components/settings/StudentPhotoLibrary'
import HeadlinerUsagePanel from '@/components/settings/HeadlinerUsagePanel'
import { brandPortalUrl, type BrandPortal } from '@/lib/brand-portal'
import { interaction, colors, typography, radius, spacing } from '@/lib/tokens'
import type { MediaAsset } from '@/lib/media-catalog'
import { createClient } from '@/lib/supabase/client'
import { applyDisplayFontSize, readDisplayFontSize } from '@/lib/display-preferences'

type Tab = 'roles' | 'permissions' | 'integrations' | 'brand' | 'account'

type AccountContext = {
  canManageRoles: boolean
  canManageIntegrations: boolean
  canManageBrand: boolean
  canAccessDesignSystem: boolean
  canUpdateCredentials: boolean
  email: string | null
}

const FOCUS_OPTIONS = [
  { value: 'retention', label: 'Retention' },
  { value: 'billing', label: 'Billing' },
  { value: 'growth', label: 'Growth' },
]

export default function SettingsClient({ section }: { section?: Tab } = {}) {
  const tenantId = getActiveTenantId()
  const [tab, setTab] = useState<Tab>('account')
  const [accountContext, setAccountContext] = useState<AccountContext | null>(null)
  const [contextLoading, setContextLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setContextLoading(true)
    void loadAccountContext(tenantId)
      .then(data => {
        if (cancelled || getActiveTenantId() !== tenantId) return
        setAccountContext(data)
        const requestedTab = section || new URLSearchParams(window.location.search).get('tab')
        if (requestedTab === 'account') setTab('account')
        else if (requestedTab === 'permissions' && data.canManageRoles) setTab('permissions')
        else if (requestedTab === 'integrations' && data.canManageIntegrations) setTab('integrations')
        else if (requestedTab === 'brand' && data.canManageBrand) setTab('brand')
        else if (requestedTab === 'roles' && data.canManageRoles) setTab('roles')
        else setTab('account')
      })
      .catch(() => { if (!cancelled) setAccountContext({
        canManageRoles: false,
        canManageIntegrations: false,
        canManageBrand: false,
        canAccessDesignSystem: false,
        canUpdateCredentials: false,
        email: null,
      }) })
      .finally(() => { if (!cancelled) setContextLoading(false) })
    return () => { cancelled = true }
  }, [tenantId, section])

  // ── Shared styles ──
  const inputS: React.CSSProperties = {
    width: '100%',
    padding: `${spacing.md} ${spacing.lg}`,
    border: `1px solid ${colors.border}`,
    borderRadius: radius.lg,
    fontSize: typography.sizeBase,
    fontFamily: typography.fontSans,
    boxSizing: 'border-box',
    outline: 'none',
    background: colors.surface,
  }
  const labelS: React.CSSProperties = {
    ...typography.label,
    color: colors.text,
    display: 'block',
    marginTop: spacing.xl,
  }
  const hintS: React.CSSProperties = {
    ...typography.helper,
    color: colors.textMuted,
    marginTop: spacing.xs,
    display: 'block',
  }
  const cardS: React.CSSProperties = {
    ...typography.body,
    background: colors.surface,
    border: `1px solid ${colors.border}`,
    borderRadius: radius.xl,
    padding: spacing['3xl'],
    marginBottom: spacing.xl,
  }
  const sectionTitleS: React.CSSProperties = {
    ...typography.h2,
    color: colors.text,
    margin: `0 0 ${spacing.md}`,
  }
  const sectionSubS: React.CSSProperties = {
    ...typography.body,
    color: colors.textSecondary,
    margin: 0,
    lineHeight: 1.6,
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'account', label: 'Account settings' },
    ...(accountContext?.canManageIntegrations ? [{ key: 'integrations' as const, label: 'Integrations' }] : []),
    ...(accountContext?.canManageBrand ? [{ key: 'brand' as const, label: 'Brand' }] : []),
    ...(accountContext?.canManageRoles ? [{ key: 'roles' as const, label: 'Roles' }, { key: 'permissions' as const, label: 'Permissions' }] : []),
  ]

  return (
    <PageContainer style={{ ...typography.body, boxSizing: 'border-box', minWidth: 0 }}>
      {/* Header */}
      <PageHeader
        title={tabs.find(item => item.key === tab)?.label || 'Settings'}
        subtitle="Manage access, integrations, brand preferences, and your personal account."
        breadcrumbs={tabs.length > 1 && tab !== tabs[0].key ? [{ label: 'Settings', onClick: () => setTab(tabs[0].key) }] : undefined}
      />

      {contextLoading ? (
        <LoadingSkeleton label="Loading settings" />
      ) : (
        <>
          {tab === 'roles' && accountContext?.canManageRoles && <AccessManagementClient tenantId={tenantId} embedded />}
          {tab === 'permissions' && accountContext?.canManageRoles && <AccessManagementClient tenantId={tenantId} embedded view="permissions" />}
          {tab === 'integrations' && accountContext?.canManageIntegrations && <IntegrationsTab tenantId={tenantId} inputS={inputS} labelS={labelS} hintS={hintS} cardS={cardS} sectionTitleS={sectionTitleS} sectionSubS={sectionSubS} />}
          {tab === 'brand' && accountContext?.canManageBrand && <BrandTab key={tenantId} tenantId={tenantId} canAccessDesignSystem={accountContext.canAccessDesignSystem} inputS={inputS} labelS={labelS} hintS={hintS} cardS={cardS} sectionTitleS={sectionTitleS} sectionSubS={sectionSubS} />}
          {tab === 'account' && accountContext && <>
            {accountContext.canManageIntegrations && <GmailConnections tenantId={tenantId} />}
            <EmailSignatureSettings tenantId={tenantId} />
            {accountContext.canManageIntegrations && <OrganisationEmailSettings tenantId={tenantId} signedInEmail={accountContext.email} />}
            <AccountSettingsTab context={accountContext} inputS={inputS} labelS={labelS} hintS={hintS} cardS={cardS} sectionTitleS={sectionTitleS} sectionSubS={sectionSubS} />
          </>}
        </>
      )}
    </PageContainer>
  )
}

/* ───────────────────────── Account ───────────────────────── */

interface SettingsStyles {
  inputS: React.CSSProperties
  labelS: React.CSSProperties
  hintS: React.CSSProperties
  cardS: React.CSSProperties
  sectionTitleS: React.CSSProperties
  sectionSubS: React.CSSProperties
}

type TwilioConfig = {
  account_sid: string
  phone_number?: string | null
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function IntegrationsTab({ tenantId, inputS, labelS, hintS, cardS, sectionTitleS, sectionSubS }: { tenantId: string } & SettingsStyles) {
  const [existing, setExisting] = useState<TwilioConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [accountSid, setAccountSid] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    fetch(`/api/twilio-config?tenant=${tenantId}`)
      .then(r => r.json())
      .then(data => { setExisting(data); setLoading(false); setShowForm(!data) })
      .catch(() => setLoading(false))
  }, [tenantId])

  const handleSave = async () => {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const res = await fetch(`/api/twilio-config?tenant=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_sid: accountSid, auth_token: authToken, phone_number: phoneNumber }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      // Re-fetch to get masked SID
      const refreshed = await fetch(`/api/twilio-config?tenant=${tenantId}`).then(r => r.json())
      setExisting(refreshed)
      setShowForm(false)
      setSaved(true)
      setAccountSid('')
      setAuthToken('')
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDisconnect = async () => {
    if (!confirm('Disconnect Twilio? You will need to reconnect before sending messages.')) return
    setSaving(true)
    try {
      await fetch(`/api/twilio-config?tenant=${tenantId}`, { method: 'DELETE' })
      setExisting(null)
      setShowForm(true)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* Twilio */}
      <div style={cardS}>
        <h2 style={sectionTitleS}>Twilio</h2>

        {loading ? (
          <LoadingSkeleton label="Loading settings" />
        ) : existing && !showForm ? (
          <div style={{ marginTop: spacing.xl }}>
            <div style={{ background: colors.surfaceMuted, borderRadius: radius.lg, padding: spacing['2xl'], display: 'flex', flexDirection: 'column', gap: spacing.sm }}>
              <div style={{ fontSize: typography.sizeMd, color: colors.success, fontWeight: typography.weightSemibold }}>✓ Twilio connected</div>
              <div style={{ fontSize: typography.sizeBase, color: colors.text }}>
                Account SID: <span style={{ fontFamily: 'monospace', fontWeight: typography.weightMedium }}>{existing.account_sid}</span>
              </div>
              {existing.phone_number && (
                <div style={{ fontSize: typography.sizeBase, color: colors.text }}>
                  Sending from: <span style={{ fontFamily: 'monospace', fontWeight: typography.weightMedium }}>{existing.phone_number}</span>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: spacing.md, marginTop: spacing.xl }}>
              <Button variant="secondary" onClick={() => setShowForm(true)}>Update credentials</Button>
              <Button variant="destructive" onClick={handleDisconnect} disabled={saving}>Disconnect</Button>
            </div>
          </div>
        ) : (
          <div style={{ marginTop: spacing.xl }}>
            {existing && (
              <p style={{ fontSize: typography.sizeBase, color: colors.textSecondary, margin: 0 }}>
                Updating credentials replaces your existing connection.
              </p>
            )}
            <label style={labelS}>Account SID</label>
            <input type="text" placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" value={accountSid} onChange={e => setAccountSid(e.target.value)} style={inputS} />
            <label style={labelS}>Auth Token</label>
            <input type="password" placeholder="Your auth token" value={authToken} onChange={e => setAuthToken(e.target.value)} style={inputS} />
            <label style={labelS}>Phone Number</label>
            <input type="text" placeholder="+19168911212" value={phoneNumber} onChange={e => setPhoneNumber(e.target.value)} style={inputS} />
            <span style={hintS}>Use E.164 format (e.g. +19168911212).</span>

            {error && <p style={{ color: colors.error, fontSize: typography.sizeBase, marginTop: spacing.md }}>{error}</p>}
            {saved && <p style={{ color: colors.success, fontSize: typography.sizeBase, marginTop: spacing.md }}>Saved</p>}

            <div style={{ display: 'flex', gap: spacing.md, marginTop: spacing.xl }}>
              <Button variant="primary" onClick={handleSave} disabled={saving || !accountSid || !authToken}>
                {saving ? 'Saving...' : 'Connect Twilio'}
              </Button>
              {existing && <Button variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>}
            </div>
          </div>
        )}
      </div>

      {/* EmailJS */}
      <div style={cardS}>
        <h2 style={sectionTitleS}>EmailJS</h2>
        <div style={{ marginTop: spacing.xl, padding: spacing['2xl'], border: `1px dashed ${colors.border}`, borderRadius: radius.lg, textAlign: 'center', color: colors.textMuted, fontSize: typography.sizeBase }}>
          Coming soon
        </div>
      </div>

      <DangerZone tenantId={tenantId} cardS={cardS} sectionTitleS={sectionTitleS} sectionSubS={sectionSubS} />
    </>
  )
}

/* ───────────────────────── Brand ───────────────────────── */

function BrandTab({ tenantId, canAccessDesignSystem, inputS, labelS, hintS, cardS, sectionTitleS, sectionSubS }: { tenantId: string; canAccessDesignSystem: boolean } & SettingsStyles) {
  const [logoUrl, setLogoUrl] = useState('')
  const [darkLogoUrl, setDarkLogoUrl] = useState('')
  const [brandVoice, setBrandVoice] = useState<BrandVoice>({ voice: '', text: '', source: '', examples: '' })
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [approvedImages, setApprovedImages] = useState<MediaAsset[] | null>(null)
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
      load(`/api/media-suggestions?tenant=${encodeURIComponent(tenantId)}&source=manual`),
      load(brandPortalUrl(tenantId)),
    ]).then(([brand, media, portalData]) => {
      if (controller.signal.aborted) return
      if (brand.status === 'fulfilled') {
        const data = brand.value
        setLogoUrl(data.logo_on_white_url || '')
        setDarkLogoUrl(data.logo_on_dark_url || '')
        setBrandVoice({ voice: data.brand_voice || '', text: data.brand_markdown || '', source: data.brand_source || '', examples: data.brand_writing_examples ?? (portalData.status === 'fulfilled' ? portalData.value?.design?.voiceExamples : '') ?? '' })
      } else {
        setLoadError('Brand settings could not be loaded. Reload the page to try again.')
      }
      if (media.status === 'fulfilled') setApprovedImages(media.value.approvedImages ?? [])
      if (portalData.status === 'fulfilled') setPortal(portalData.value)
      setLoading(false)
    })
    return () => controller.abort()
  }, [tenantId])

  useEffect(() => {
    if (loading || window.location.hash !== '#ai-highlights') return
    const frame = window.requestAnimationFrame(() => document.getElementById('ai-highlights')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    return () => window.cancelAnimationFrame(frame)
  }, [loading])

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

      <StudentPhotoLibrary tenant={tenantId} />
      <HeadlinerUsagePanel tenant={tenantId} />

      <div style={cardS}>
        <h2 style={sectionTitleS}>Media library</h2>
        <p style={sectionSubS}>Brand-approved images that appear first in Compose. Use this library to keep media on-brand and easy to reuse across messages.</p>

        <div style={{ marginTop: spacing.xl, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md }}>
          {approvedImages === null && <p role="alert" style={{ color: colors.error }}>The media library could not be loaded.</p>}
          {approvedImages?.map(asset => (
            <div key={asset.id} style={{ border: `1px solid ${colors.border}`, borderRadius: radius.lg, padding: spacing.sm, background: colors.surfaceMuted }}>
              <img src={asset.url} alt={asset.title} style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: radius.md, background: colors.surface }} />
              <div style={{ marginTop: spacing.sm }}>
                <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightSemibold, color: colors.text }}>{asset.title}</div>
                <div style={{ fontSize: typography.sizeXs, color: colors.textMuted, marginTop: 2 }}>{asset.category}</div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ marginTop: spacing.xl, padding: spacing.lg, border: `1px dashed ${colors.border}`, borderRadius: radius.lg, background: colors.surface }}>
          <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightSemibold, color: colors.text }}>Manage your media</div>
          <p style={{ fontSize: typography.sizeSm, color: colors.textSecondary, lineHeight: 1.6, margin: `${spacing.xs} 0 ${spacing.md}` }}>
            Add, review, and retire approved images used across Compose.
          </p>
          <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
            <Button variant="secondary" disabled>Add approved image</Button>
            <Button variant="ghost" disabled>Manage image links</Button>
          </div>
        </div>
      </div>

      <div id="ai-highlights" style={{ scrollMarginTop: spacing['2xl'] }}>
        <HighlightsSettings tenantId={tenantId} cardS={cardS} sectionTitleS={sectionTitleS} />
      </div>

      {canAccessDesignSystem && (
        <p style={{ margin: `${spacing['2xl']} 0 0`, color: colors.textSecondary, fontSize: typography.sizeBase }}>
          Access the <Link href="/dashboard/design" style={{ color: colors.link, fontWeight: typography.weightSemibold }}>Design System</Link>.
        </p>
      )}
    </>
  )
}

/* ───────────────────────── AI highlights ───────────────────────── */

function HighlightsSettings({ tenantId, cardS, sectionTitleS }: { tenantId: string; cardS: React.CSSProperties; sectionTitleS: React.CSSProperties }) {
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
    <div style={cardS}>
      <h2 style={sectionTitleS}>AI Highlights</h2>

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

function AccountSettingsTab({ context, inputS, labelS, hintS, cardS, sectionTitleS, sectionSubS }: { context: AccountContext } & SettingsStyles) {
  const [email, setEmail] = useState(context.email || '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fontSize, setFontSize] = useState(16)
  const [savingCredentials, setSavingCredentials] = useState(false)
  const [credentialMessage, setCredentialMessage] = useState('')
  const [credentialError, setCredentialError] = useState('')

  useEffect(() => {
    setFontSize(readDisplayFontSize())
  }, [])

  const handleFontSizeChange = (value: number) => {
    setFontSize(applyDisplayFontSize(value))
  }

  const handleCredentialsSave = async () => {
    setSavingCredentials(true)
    setCredentialMessage('')
    setCredentialError('')

    try {
      if (password && password.length < 8) throw new Error('Use at least 8 characters for your password.')
      if (password !== confirmPassword) throw new Error('The password confirmation does not match.')
      if (!email.trim()) throw new Error('Enter an email address.')

      const supabase = createClient()
      const changes: { email?: string; password?: string } = {}
      if (email.trim().toLowerCase() !== (context.email || '').toLowerCase()) changes.email = email.trim().toLowerCase()
      if (password) changes.password = password
      if (!changes.email && !changes.password) throw new Error('Enter a new email address or password.')

      const { error } = await supabase.auth.updateUser(changes)
      if (error) throw error

      setPassword('')
      setConfirmPassword('')
      setCredentialMessage(changes.email
        ? 'Account updated. Check your new email address if confirmation is required.'
        : 'Password updated.')
    } catch (error) {
      setCredentialError((error as Error).message)
    } finally {
      setSavingCredentials(false)
    }
  }

  return (
    <>
      <div style={cardS}>
        <h2 style={sectionTitleS}>Email & password</h2>
        <p style={sectionSubS}>Update the credentials used for your personal Headliner account.</p>

        {context.canUpdateCredentials ? (
          <div style={{ marginTop: spacing.xl }}>
            <label style={labelS}>Email address</label>
            <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" style={inputS} />

            <label style={labelS}>New password</label>
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" placeholder="Leave blank to keep your current password" style={inputS} />
            <span style={hintS}>Use at least 8 characters.</span>

            <label style={labelS}>Confirm new password</label>
            <input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" style={inputS} />

            {credentialError && <p style={{ color: colors.error, fontSize: typography.sizeBase, marginTop: spacing.md }}>{credentialError}</p>}
            {credentialMessage && <p style={{ color: colors.success, fontSize: typography.sizeBase, marginTop: spacing.md }}>{credentialMessage}</p>}

            <div style={{ marginTop: spacing.xl }}>
              <Button variant="primary" onClick={handleCredentialsSave} disabled={savingCredentials}>
                {savingCredentials ? 'Saving…' : 'Save account changes'}
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ marginTop: spacing.xl, padding: spacing.xl, borderRadius: radius.lg, background: colors.surfaceMuted, color: colors.textSecondary, fontSize: typography.sizeBase, lineHeight: 1.6 }}>
            {context.email && <div style={{ color: colors.text, fontWeight: typography.weightMedium, marginBottom: spacing.xs }}>{context.email}</div>}
            Email and password changes become available after your personal staff account is linked.
          </div>
        )}
      </div>

      <div style={cardS}>
        <h2 style={sectionTitleS}>Accessibility & display</h2>
        <p style={sectionSubS}>Adjust text sizing for this browser. Changes apply immediately and are saved on this device.</p>

        <div style={{ marginTop: spacing.xl }}>
          <div style={{ fontSize: typography.sizeSm, fontWeight: typography.weightMedium, color: colors.text }}>
            Base font size: {fontSize}px
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm, maxWidth: '480px' }}>
            <span style={{ fontSize: typography.sizeXs, color: colors.textMuted }}>14px</span>
            <input
              type="range"
              min={14}
              max={20}
              value={fontSize}
              onChange={event => handleFontSizeChange(Number(event.target.value))}
              aria-label="Base font size"
              style={{ flex: 1, accentColor: interaction.selected, cursor: 'pointer' }}
            />
            <span style={{ fontSize: typography.sizeXs, color: colors.textMuted }}>20px</span>
          </div>
          <div style={{ marginTop: spacing.lg }}>
            <Button variant="secondary" onClick={() => handleFontSizeChange(16)}>Reset to default</Button>
          </div>
        </div>
      </div>
    </>
  )
}
// Danger zone: reset contact data
function DangerZone({ tenantId, cardS, sectionTitleS, sectionSubS }: { tenantId: string; cardS: React.CSSProperties; sectionTitleS: React.CSSProperties; sectionSubS: React.CSSProperties }) {
  const [confirmText, setConfirmText] = useState('')
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const handleReset = async () => {
    if (confirmText !== 'RESET') return
    setResetting(true)
    setError('')
    setDone('')
    try {
      const res = await fetch(`/api/contacts/reset?tenant=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'RESET' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Reset failed')
      setDone('Contact data has been reset. You can now re-import fresh data.')
      setConfirmText('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setResetting(false)
    }
  }

  return (
    <div style={{ ...cardS, border: '1px solid #FECACA', background: '#FEF2F2' }}>
      <h2 style={{ ...sectionTitleS, color: '#991B1B' }}>Danger zone</h2>
      <p style={sectionSubS}>
        Reset all contact data for this workspace. This permanently deletes all contacts, students, enrollments, instructors, custom fields, and message/campaign history. This cannot be undone.
      </p>
      <div style={{ marginTop: spacing.xl }}>
        <label style={{ fontSize: typography.sizeSm, fontWeight: typography.weightMedium, color: '#991B1B', display: 'block' }}>Type RESET to confirm</label>
        <input
          type="text"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder="RESET"
          style={{
            width: '100%',
            maxWidth: '280px',
            padding: `${spacing.md} ${spacing.lg}`,
            border: '1px solid #FECACA',
            borderRadius: radius.lg,
            fontSize: typography.sizeMd,
            fontFamily: typography.fontSans,
            boxSizing: 'border-box',
            outline: 'none',
            background: colors.surface,
            marginTop: spacing.sm,
          }}
        />
        {error && <p style={{ color: colors.error, fontSize: typography.sizeBase, marginTop: spacing.md }}>{error}</p>}
        {done && <p style={{ color: colors.success, fontSize: typography.sizeBase, marginTop: spacing.md }}>{done}</p>}
        <div style={{ marginTop: spacing.lg }}>
          <Button variant="destructive" onClick={handleReset} disabled={resetting || confirmText !== 'RESET'}>
            {resetting ? 'Resetting…' : 'Reset contact data'}
          </Button>
        </div>
      </div>
    </div>
  )
}
