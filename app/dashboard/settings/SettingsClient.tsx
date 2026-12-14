'use client'

import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { getActiveTenantId } from '@/lib/tenant'
import { loadAccountContext } from '@/lib/account-context-client'
import { Button, PageContainer, PageHeader, Tabs } from '@/components/ui'
import AccessManagementClient from '@/components/access/AccessManagementClient'
import OrganisationEmailSettings from '@/components/settings/OrganisationEmailSettings'
import GmailConnections from '@/components/settings/GmailConnections'
import EmailSignatureSettings from '@/components/settings/EmailSignatureSettings'
import HeadlinerUsagePanel from '@/components/settings/HeadlinerUsagePanel'
import { interaction, colors, typography, radius, spacing } from '@/lib/tokens'
import { settingsStyles, type SettingsStyles } from '@/components/settings/settings-styles'
import { createClient } from '@/lib/supabase/client'
import { applyDisplayFontSize, readDisplayFontSize } from '@/lib/display-preferences'

type Tab = 'access' | 'integrations' | 'brand' | 'data' | 'account'
type AccessView = 'roles' | 'permissions'

type AccountContext = {
  isOwner: boolean
  canManageRoles: boolean
  canManageIntegrations: boolean
  canManageBrand: boolean
  canAccessDesignSystem: boolean
  canUpdateCredentials: boolean
  email: string | null
}

export default function SettingsClient({ section }: { section?: Tab | 'roles' | 'permissions' } = {}) {
  const tenantId = getActiveTenantId()
  const [tab, setTab] = useState<Tab>('account')
  const [accessView, setAccessView] = useState<AccessView>('roles')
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
        else if (requestedTab === 'permissions' && data.canManageRoles) { setTab('access'); setAccessView('permissions') }
        else if (requestedTab === 'integrations' && data.canManageIntegrations) setTab('integrations')
        else if (requestedTab === 'roles' && data.canManageRoles) { setTab('access'); setAccessView('roles') }
        else if (requestedTab === 'data' && data.canManageRoles) setTab('data')
        else setTab('account')
      })
      .catch(() => { if (!cancelled) setAccountContext({
        isOwner: false,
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

  const { inputS, labelS, hintS, cardS, sectionTitleS, sectionSubS } = settingsStyles

  const tabs: { key: Tab; label: string }[] = [
    { key: 'account', label: 'My account' },
    ...(accountContext?.canManageIntegrations ? [{ key: 'integrations' as const, label: 'Integrations' }] : []),
    ...(accountContext?.canManageRoles ? [{ key: 'access' as const, label: 'Roles & permissions' }] : []),
    ...(accountContext?.canManageRoles ? [{ key: 'data' as const, label: 'Data management' }] : []),
  ]

  return (
    <PageContainer style={{ ...typography.body, boxSizing: 'border-box', minWidth: 0 }}>
      {/* Header */}
      <PageHeader
        title={tabs.find(item => item.key === tab)?.label || 'Settings'}
        subtitle="Manage access, integrations, and your personal account."
        breadcrumbs={tabs.length > 1 && tab !== tabs[0].key ? [{ label: 'Settings', onClick: () => setTab(tabs[0].key) }] : undefined}
      />

      {contextLoading ? (
        <LoadingSkeleton label="Loading settings" />
      ) : (
        <>
          {tab === 'access' && accountContext?.canManageRoles && <>
            <Tabs ariaLabel="Access sections" items={[{ key: 'roles', label: 'Roles' }, { key: 'permissions', label: 'Permissions' }]} activeKey={accessView} onChange={key => setAccessView(key)} />
            <AccessManagementClient key={accessView} tenantId={tenantId} embedded view={accessView} />
          </>}
          {tab === 'data' && accountContext?.canManageRoles && <>
            <div style={cardS}>
              <h2 style={sectionTitleS}>Imports</h2>
              <p style={sectionSubS}>History of imported records and the files they came from.</p>
              <p style={{ marginTop: spacing.lg }}><Link href="/dashboard/imports" style={{ color: colors.link, fontWeight: typography.weightSemibold }}>Open imports</Link></p>
            </div>
            <DangerZone tenantId={tenantId} cardS={cardS} sectionTitleS={sectionTitleS} sectionSubS={sectionSubS} />
          </>}
          {tab === 'integrations' && accountContext?.canManageIntegrations && <>
            <IntegrationsTab tenantId={tenantId} inputS={inputS} labelS={labelS} hintS={hintS} cardS={cardS} sectionTitleS={sectionTitleS} />
            <GmailConnections tenantId={tenantId} />
            <OrganisationEmailSettings tenantId={tenantId} signedInEmail={accountContext.email} />
            {accountContext.isOwner && <HeadlinerUsagePanel tenant={tenantId} />}
          </>}
          {tab === 'account' && accountContext && <>
            <EmailSignatureSettings tenantId={tenantId} />
            <AccountSettingsTab context={accountContext} inputS={inputS} labelS={labelS} hintS={hintS} cardS={cardS} sectionTitleS={sectionTitleS} sectionSubS={sectionSubS} />
          </>}
        </>
      )}
    </PageContainer>
  )
}

/* ───────────────────────── Account ───────────────────────── */

type TwilioConfig = {
  account_sid: string
  phone_number?: string | null
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function IntegrationsTab({ tenantId, inputS, labelS, hintS, cardS, sectionTitleS }: { tenantId: string } & Omit<SettingsStyles, 'sectionSubS'>) {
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


    </>
  )
}

/* ───────────────────────── Brand ───────────────────────── */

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
