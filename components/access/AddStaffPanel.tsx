'use client'

import { useEffect, useState } from 'react'
import { Button, Input, Select, SlidePanel, SlidePanelHeader } from '@/components/ui'
import { colors, radius, spacing, typography } from '@/lib/tokens'

type Role = { id: string; key: string; name: string }
type AvailableStaff = { person_id: string; first_name: string | null; last_name: string | null }

/**
 * The one Add Staff form. Settings → Roles and Teachers & staff both render this, so the
 * fields, the wording and the rules cannot drift apart. It creates an unclaimed membership:
 * no auth user, no email, no SMS. Sending the setup email stays a separate, deliberate step.
 */
export default function AddStaffPanel({ tenantId, isOpen, onClose, onAdded }: {
  tenantId: string
  isOpen: boolean
  onClose: () => void
  onAdded?: () => void
}) {
  const [roles, setRoles] = useState<Role[]>([])
  const [availableStaff, setAvailableStaff] = useState<AvailableStaff[]>([])
  const [loadError, setLoadError] = useState('')
  const [source, setSource] = useState<'existing' | 'new'>('new')
  const [personId, setPersonId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [photoUrl, setPhotoUrl] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setLoadError('')
    // Opening performs no write: it needs the role list and who has no account yet.
    void fetch(`/api/account/access?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
      .then(async response => {
        const body = await response.json().catch(() => null)
        if (!response.ok || !body) throw new Error(body?.error || 'Could not load staff and roles.')
        if (cancelled) return
        const staff: AvailableStaff[] = Array.isArray(body.availableStaff) ? body.availableStaff : []
        const allRoles: Role[] = Array.isArray(body.roles) ? body.roles : []
        const assignable = allRoles.filter(role => body.canManageRoles || role.key !== 'owner')
        setRoles(assignable)
        setAvailableStaff(staff)
        setRoleId(current => current || assignable.find(role => role.key === 'admin')?.id || assignable[0]?.id || '')
        setSource(current => (staff.length ? current : 'new'))
        setPersonId(current => current || staff[0]?.person_id || '')
      })
      .catch(issue => { if (!cancelled) setLoadError(issue instanceof Error ? issue.message : 'Could not load staff and roles.') })
    return () => { cancelled = true }
  }, [isOpen, tenantId])


  const reset = () => {
    setSource('new'); setPersonId(''); setRoleId('')
    setFirstName(''); setLastName(''); setEmail(''); setPhone('')
    setPhotoUrl(''); setError('')
  }
  const close = () => { reset(); onClose() }

  // The photo is uploaded before the staff record exists, so a failed upload never leaves a
  // person without their picture and a rejected form never leaves an orphan photo in a use.
  const uploadPhoto = async (file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) {
      setError('Choose a JPG, PNG, or WebP photo smaller than 4 MB.')
      return
    }
    setPhotoBusy(true); setError('')
    try {
      const response = await fetch(`/api/staff/photo?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'POST', headers: { 'Content-Type': file.type }, body: file,
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || typeof result?.url !== 'string') throw new Error(result?.error || 'The photo could not be uploaded.')
      setPhotoUrl(result.url)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The photo could not be uploaded.')
    } finally { setPhotoBusy(false) }
  }

  const add = async () => {
    if (!roleId) return
    if (source === 'existing' && !personId) return
    if (source === 'new' && (!firstName.trim() || !lastName.trim())) return
    setBusy(true); setError('')
    try {
      const response = await fetch(`/api/account/access?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_account', source, roleId,
          personId: source === 'existing' ? personId : undefined,
          firstName: source === 'new' ? firstName : undefined,
          lastName: source === 'new' ? lastName : undefined,
          email: source === 'new' ? email : undefined,
          phone: source === 'new' ? phone : undefined,
          photoUrl: source === 'new' && photoUrl ? photoUrl : undefined,
        }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || 'Could not add the account.')
      onAdded?.()
      close()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not add the account.')
    } finally { setBusy(false) }
  }

  return <SlidePanel isOpen={isOpen} onClose={close} width="min(92vw, 520px)">
    <SlidePanelHeader title="Add Staff" subtitle="Create an unclaimed staff account without sending an invitation." onClose={close} />
    <div style={{ flex: 1, overflowY: 'auto', padding: spacing.xl }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: spacing.sm, marginBottom: spacing.xl }}>
        <Button type="button" variant={source === 'existing' ? 'teal' : 'secondary'} disabled={!availableStaff.length} onClick={() => setSource('existing')}>Existing staff</Button>
        <Button type="button" variant={source === 'new' ? 'teal' : 'secondary'} onClick={() => setSource('new')}>New staff</Button>
      </div>

      {source === 'existing' ? (
        <Select label="Staff member" value={personId} onChange={event => setPersonId(event.target.value)} hint="Only active staff without an account appear here.">
          {availableStaff.map(staff => <option key={staff.person_id} value={staff.person_id}>{`${staff.first_name || ''} ${staff.last_name || ''}`.trim()}</option>)}
        </Select>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.lg }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: spacing.md }}>
            <Input label="First name" value={firstName} onChange={event => setFirstName(event.target.value)} maxLength={100} required />
            <Input label="Last name" value={lastName} onChange={event => setLastName(event.target.value)} maxLength={100} required />
          </div>
          <Input label="Email (optional)" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={320} hint="Can be added later before personal account claiming." />
          <Input label="Phone (optional)" type="tel" value={phone} onChange={event => setPhone(event.target.value)} maxLength={40} hint="Not required to create staff access." />
          <div>
            <label htmlFor="add-staff-photo">Profile photo (optional)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
              {photoUrl
                ? /* eslint-disable-next-line @next/next/no-img-element -- Public Cloudinary portrait. */
                  <img src={photoUrl} alt="" width={44} height={44} style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover' }} />
                : <div aria-hidden="true" style={{ width: 44, height: 44, borderRadius: '50%', background: colors.surfaceMuted }} />}
              <input id="add-staff-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy}
                onChange={event => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); event.target.value = '' }} />
              {photoUrl && <Button type="button" variant="ghost" onClick={() => setPhotoUrl('')}>Remove</Button>}
            </div>
            <p style={{ color: colors.textSecondary, fontSize: typography.sizeSm }}>{photoBusy ? 'Uploading photo…' : 'Shown on the staff list and their profile.'}</p>
          </div>
        </div>
      )}

      <div style={{ marginTop: spacing.xl }}>
        <Select label="Role" value={roleId} onChange={event => setRoleId(event.target.value)}>
          {roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
        </Select>
      </div>

      <div style={{ marginTop: spacing.xl, padding: spacing.lg, borderRadius: radius.md, background: colors.surfaceMuted, color: colors.textSecondary, fontSize: typography.sizeSm, lineHeight: 1.5 }}>
        This creates a staff record and an unclaimed account only. It does not create a Supabase Auth user, send email or SMS, or require an email or phone number.
      </div>
      {loadError && <p role="alert" style={{ marginTop: spacing.lg }}>{loadError}</p>}
      {error && <p role="alert" style={{ marginTop: spacing.lg }}>{error}</p>}
    </div>
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: spacing.sm, padding: spacing.lg, borderTop: `1px solid ${colors.borderLight}` }}>
      <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
      <Button type="button" onClick={() => void add()} disabled={busy || !roleId || (source === 'existing' ? !personId : !firstName.trim() || !lastName.trim())}>
        {busy ? 'Adding…' : 'Add Staff'}
      </Button>
    </div>
  </SlidePanel>
}
