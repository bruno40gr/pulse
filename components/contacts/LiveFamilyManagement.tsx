'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, DenseSectionPanel, Notice, Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { PersonName } from '@/components/ui/PersonName'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { Select } from '@/components/ui/Select'
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton'
import { ParticipantPicker, type NewParticipant, type ParticipantOption } from '@/components/contacts/ParticipantPicker'
import { colors, spacing } from '@/lib/tokens'
import { familyAccountId, type FamilyAccountLink } from '@/lib/family-account'
import { DEPENDENT_RELATIONSHIPS } from '@/lib/family-relationships'
import { isLegacyStudentBillingAccount } from '@/lib/legacy-billing-account'

type FamilyLink = { account_id: string; relationship: string | null; is_primary: boolean }
type Person = { id: string; first_name: string; last_name: string; email?: string | null; phone?: string | null; date_of_birth?: string | null; account_id?: string | null; custom_fields?: { external_id?: string }; is_student?: boolean; family_revision?: number; family_links?: FamilyLink[]; linked_account_ids?: string[] }
type Account = { id: string; name: string; email: string | null; phone: string | null }
type AccountManager = { id: string; account_id: string; person_id: string; relationship: string | null; is_primary: boolean; name?: string }
/** A person added or removed in this panel, reported upward so the profile card needs no refetch. */
export type SavedFamilyMember = { id: string; name: string; holder: boolean }
type PortalAccess = { holder: string; email: string | null; grant: string | null; claimed: boolean; eligible: boolean }
type FamilyRow = { portal?: PortalAccess; key: string; name: string; personId: string | null; relationship: string; editable: boolean; remove?: { kind: 'dependent' | 'holder'; personId: string; name: string }; promote?: { personId: string; name: string } }
const emptyContact: NewParticipant = { firstName: '', lastName: '', email: '', phone: '', birthday: '' }


/** Existing Beta family UI with explicit live account/person IDs and transport. */
export function LiveFamilyManagement({ tenantId, accountId, personId, onChanged, onMemberChange, addStudentOnly = false, onCancel }: {
  tenantId: string; accountId?: string | null; personId?: string; onChanged?: () => void; onMemberChange?: (member: SavedFamilyMember, present: boolean) => void
  addStudentOnly?: boolean; onCancel?: () => void
}) {
  const [portalAccess, setPortalAccess] = useState<PortalAccess[] | null>()
  const [review, setReview] = useState<{ name: string; portal: PortalAccess } | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [managers, setManagers] = useState<AccountManager[]>([])
  const [accountLinks, setAccountLinks] = useState<FamilyAccountLink[]>([])
  const [accountLinkingSupported, setAccountLinkingSupported] = useState(false)
  const [members, setMembers] = useState<Person[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [selectedAccount, setSelectedAccount] = useState('')
  const [existingStudent, setExistingStudent] = useState('')
  const [studentMode, setStudentMode] = useState<'existing' | 'new'>('existing')
  const [studentDraft, setStudentDraft] = useState<NewParticipant>(emptyContact)
  const [activeTask, setActiveTask] = useState<'student' | 'holders' | null>(null)
  const [managerMode, setManagerMode] = useState<'existing' | 'new'>('existing')
  const [manager, setManager] = useState<NewParticipant>(emptyContact)
  const [removing, setRemoving] = useState<{ kind: 'dependent' | 'holder'; personId: string; name: string } | null>(null)
  // The pickers search the directory on the server. Nothing here holds the roster.
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Person[]>([])
  const [foundState, setFoundState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [foundError, setFoundError] = useState('')
  const task = addStudentOnly ? 'student' : activeTask
  const pending = useRef<{ key: string; id: string } | null>(null)
  // This card reads one family, not the whole contact directory.
  useEffect(() => {
    const controller = new AbortController()
    setLoaded(false); setError(''); setReview(null)
    const scope = `tenant=${encodeURIComponent(tenantId)}`
    void (async () => {
      try {
        const response = await fetch(`/api/contacts/family?${scope}${accountId ? `&account=${encodeURIComponent(accountId)}` : ''}`, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Could not load family accounts and students.')
        const directory = await response.json()
        if (!Array.isArray(directory.accounts) || !Array.isArray(directory.managers) || !Array.isArray(directory.members)) throw new Error('Invalid family response.')
        if (controller.signal.aborted) return
        setPortalAccess(directory.portalAccess)
        setAccounts(directory.accounts); setManagers(directory.managers)
        setAccountLinks(directory.family_account_links || [])
        setAccountLinkingSupported(directory.account_linking_supported === true)
        setMembers(directory.members); setLoaded(true)
      } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Family unavailable.') }
    })()
    return () => controller.abort()
  }, [tenantId, accountId, version])
  // One indexed search per picker. Typing is debounced; an abandoned query is aborted.
  useEffect(() => {
    if (!task) return
    const term = query.trim()
    const controller = new AbortController()
    if (!term) { setFound([]); setFoundState('idle'); setFoundError(''); return () => controller.abort() }
    setFoundState('loading'); setFoundError('')
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ tenant: tenantId, q: term, limit: '50' })
      if (task === 'student') params.set('students', '1')
      void fetch(`/api/contacts/search?${params}`, { cache: 'no-store', signal: controller.signal })
        .then(async response => {
          const body = await response.json().catch(() => null)
          if (!response.ok || !Array.isArray(body?.contacts)) throw new Error(body?.error || 'Search could not be completed.')
          if (controller.signal.aborted) return
          setFound(body.contacts.map((row: Person) => ({ ...row, is_student: task === 'student' })))
          setFoundState('ready')
        })
        .catch(cause => {
          if (controller.signal.aborted) return
          setFoundError(cause instanceof Error ? cause.message : 'Search could not be completed.')
          setFoundState('error')
        })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, task, tenantId])
  function openTask(next: 'student' | 'holders') {
    setError(''); setNotice(''); setActiveTask(next)
    setQuery(''); setFound([]); setFoundState('idle'); setFoundError('')
  }
  const savedMessage = (payload: Record<string, unknown>) => payload.kind === 'child' || payload.kind === 'link-child' ? 'Student added to the family group.'
    : payload.kind === 'manager-unlink' ? 'Account holder removed.'
      : payload.kind === 'manager-primary' ? 'Primary account holder changed.'
        : payload.kind === 'dependent-relationship' ? 'Relationship updated.'
          : payload.kind === 'unlink-child' ? 'Student removed from the family group.'
            : 'Account holder added.'
  const personName = (id: string) => {
    const person = members.find(item => item.id === id) ?? found.find(item => item.id === id)
    return person ? `${person.first_name} ${person.last_name}`.trim() : managers.find(link => link.person_id === id)?.name || 'Account holder'
  }
  async function change(payload: Record<string, unknown>): Promise<string | null> {
    if (busy) return 'A family change is already being saved.'
    setBusy(true); setError(''); setNotice('')
    payload = { ...payload, expectedRevision: members.find(person => person.id === payload.personId)?.family_revision
      ?? found.find(person => person.id === payload.personId)?.family_revision ?? 0 }
    const key = JSON.stringify(payload)
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() }
    try {
      const response = await fetch(`/api/contacts/family?tenant=${encodeURIComponent(tenantId)}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, operationId: pending.current.id }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Family change was not saved.')
      pending.current = null
      setNotice(savedMessage(payload))
      // The save already reported who changed, so the profile card adds or drops the row
      // from it instead of reading the family again.
      const savedId = typeof result?.personId === 'string' ? result.personId : ''
      const kind = String(payload.kind || '')
      if (savedId && ['manager-create', 'manager-link', 'child', 'link-child', 'manager-unlink', 'unlink-child'].includes(kind)) {
        onMemberChange?.({ id: savedId, holder: kind === 'manager-create' || kind === 'manager-link' || kind === 'manager-unlink',
          name: kind === 'manager-create' || kind === 'child'
            ? `${String(payload.firstName || '').trim()} ${String(payload.lastName || '').trim()}`.trim() || personName(savedId)
            : personName(savedId) }, !kind.includes('unlink'))
      }
      onChanged?.(); setVersion(value => value + 1)
      return null
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Family change was not saved.'
      setError(message); return message
    } finally { setBusy(false) }
  }
  if (!loaded) return error ? <Notice variant="error">{error}</Notice> : <LoadingSkeleton label="Loading family relationships" rows={3} />
  const currentAccountId = accountId || members.find(person => person.id === personId)?.account_id
  if (!currentAccountId) return <Notice>This contact has no family account yet. Open an existing account to link them as a dependent.</Notice>
  const account = accounts.find(row => row.id === currentAccountId)
  const accountManagers = managers.filter(manager => manager.account_id === currentAccountId)
  const linkedCoHolders = accounts.filter(row => row.id !== currentAccountId && familyAccountId(row.id, accountLinks) === familyAccountId(currentAccountId, accountLinks))
  // Account holders are not dependents. Handing the holder to the table as a student gave
  // her a relationship dropdown ("Child") and listed her twice: once as a child, once as
  // the primary holder underneath.
  const holderIds = new Set(accountManagers.map(link => link.person_id))
  const dependents = members.filter(person => !holderIds.has(person.id))
  const savedRelationship = (person: Person) => person.family_links?.find(link => link.account_id === currentAccountId)?.relationship || 'Child'
  const name = (person: Person) => `${person.first_name} ${person.last_name}`.trim()
  const rows: FamilyRow[] = dependents.map(person => ({ key: `dependent:${person.id}`, name: name(person), personId: person.id,
    relationship: savedRelationship(person), editable: true,
    // A dependent whose own primary account is this one needs reassignment, not unlinking.
    ...(person.account_id !== currentAccountId ? { remove: { kind: 'dependent' as const, personId: person.id, name: name(person) } } : {}) }))
  const holderRows: FamilyRow[] = [
    ...accountManagers.map(link => ({ key: `holder:${link.id}`, name: personName(link.person_id), personId: link.person_id,
      portal: portalAccess?.find(entry => entry.holder === link.person_id),
      relationship: link.is_primary ? 'Primary account holder' : 'Account holder', editable: false,
      // A co-holder can be made primary, which also moves their phone and email onto the
      // account. The primary row keeps no menu, so the account always has one.
      ...(!link.is_primary ? { promote: { personId: link.person_id, name: personName(link.person_id) },
        remove: { kind: 'holder' as const, personId: link.person_id, name: personName(link.person_id) } } : {}) })),
    ...linkedCoHolders.map(row => ({ key: `linked:${row.id}`, name: row.name, personId: null, relationship: 'Linked co-holder', editable: false })),
  ]
  function apply(action: { kind: 'dependent-relationship' | 'unlink-child' | 'manager-unlink' | 'manager-primary'; personId: string; relationship?: string }) {
    return change({ kind: action.kind, accountId: currentAccountId, personId: action.personId,
      relationship: action.kind === 'dependent-relationship' ? action.relationship : action.kind === 'manager-primary' ? undefined : 'Other' })
  }
  const closeTask = () => { if (!busy) { setActiveTask(null); setError(''); onCancel?.() } }
  const personOption = (person: Person): ParticipantOption => {
    const linkedIds = [...new Set([person.account_id, ...(person.family_links || []).map(link => link.account_id)].filter((id): id is string => !!id))]
    return { id: person.id, name: `${person.first_name} ${person.last_name}`.trim(),
      relationship: accountManagers.find(link => link.person_id === person.id)?.relationship || (accountManagers.some(link => link.person_id === person.id) ? 'Account holder' : person.is_student ? 'Student' : undefined),
      searchText: [person.email, person.phone, ...linkedIds.map(id => accounts.find(account => account.id === id)?.name || 'Linked account')].filter(Boolean).join(' ') }
  }

  const hidden = query.trim().toLowerCase()
  const accountOptions: ParticipantOption[] = accounts.filter(row => row.id !== currentAccountId
    && !members.some(person => person.account_id === row.id && isLegacyStudentBillingAccount(tenantId, row.id, person.custom_fields?.external_id))
    && (!hidden || `${row.name} ${row.email || ''} ${row.phone || ''}`.toLowerCase().includes(hidden))).map(row => ({ id: `account:${row.id}`, name: row.name,
    relationship: 'Account', searchText: [row.email, row.phone].filter(Boolean).join(' '),
    status: familyAccountId(row.id, accountLinks) === familyAccountId(currentAccountId, accountLinks) ? 'Already linked' : !accountLinkingSupported ? 'Unavailable' : accountLinks.some(link => link.member_account_id === row.id || link.family_account_id === row.id) ? 'Another family' : 'Available',
    statusReason: familyAccountId(row.id, accountLinks) === familyAccountId(currentAccountId, accountLinks)
      ? 'Already linked co-holder' : !accountLinkingSupported ? 'Account linking is temporarily unavailable'
        : accountLinks.some(link => link.member_account_id === row.id || link.family_account_id === row.id)
          ? 'Belongs to another family · family merging is not supported' : undefined,
    disabled: !accountLinkingSupported || accountLinks.some(link => link.member_account_id === row.id || link.family_account_id === row.id) }))
  const studentAction = <Button disabled={busy || (studentMode === 'existing' ? !existingStudent : !studentDraft.firstName.trim() || !studentDraft.lastName.trim())} onClick={async () => {
    const message = await change(studentMode === 'existing'
      ? { kind: 'link-child', accountId: currentAccountId, personId: existingStudent, relationship: 'Child' }
      : { kind: 'child', accountId: currentAccountId, relationship: 'Child', ...studentDraft })
    if (!message) { setExistingStudent(''); setStudentDraft(emptyContact); setActiveTask(null); onCancel?.() }
  }}>{busy ? 'Saving…' : studentMode === 'existing' ? 'Link student' : 'Add student'}</Button>
  const holderAction = <Button disabled={busy || (managerMode === 'existing' ? !selectedAccount : !manager.firstName.trim() || !manager.lastName.trim())} onClick={async () => {
    const accountTarget = selectedAccount.startsWith('account:')
    const message = await change(managerMode === 'existing' && accountTarget
      ? { kind: 'family-account-link', accountId: currentAccountId, memberAccountId: selectedAccount.slice('account:'.length) }
      : { kind: managerMode === 'new' ? 'manager-create' : 'manager-link', accountId: currentAccountId,
        personId: selectedAccount, ...manager })
    if (!message) { setSelectedAccount(''); setManager(emptyContact); setActiveTask(null) }
  }}>{busy ? 'Saving…' : managerMode === 'new' ? 'Add account holder' : 'Link account holder'}</Button>
  const pickerState = foundState === 'error' ? 'error' : foundState === 'loading' && !found.length ? 'loading' : 'ready'
  const studentPicker = <ParticipantPicker key="student" label="Students to add" serverSearch onQueryChange={setQuery}
    state={pickerState} error={foundState === 'error' ? foundError : undefined}
    options={found.filter(person => person.is_student === true).map(person => ({ ...personOption(person),
      status: members.some(member => member.id === person.id) ? 'Already added' : 'Available',
      disabled: members.some(member => member.id === person.id) }))}
    selectedIds={existingStudent ? [existingStudent] : []} onSelectionChange={ids => setExistingStudent(ids[0] || '')}
    mode={studentMode} onModeChange={setStudentMode} draft={studentDraft} onDraftChange={setStudentDraft} disabled={busy} />
  const holderPicker = <ParticipantPicker key="holders" label="Account holders" serverSearch onQueryChange={setQuery}
    state={pickerState} error={foundState === 'error' ? foundError : undefined}
    options={[
      ...found.map(person => ({ ...personOption(person), status: accountManagers.some(link => link.person_id === person.id) ? 'Already added' : 'Available', disabled: accountManagers.some(link => link.person_id === person.id) })),
      ...accountOptions,
    ]}
    selectedIds={selectedAccount ? [selectedAccount] : []} onSelectionChange={ids => setSelectedAccount(ids[0] || '')}
    mode={managerMode} onModeChange={setManagerMode} draft={manager} onDraftChange={setManager} disabled={busy} />
  const title = task === 'student' ? 'Add student' : 'Add account holder'
  const dialog = <Modal isOpen={!!task} layout="fixed" size="lg" onClose={closeTask} ariaLabel={title}>
    <ModalHeader title={title} onClose={closeTask} />
    <ModalBody>
      {error && <Notice variant="error">{error}</Notice>}
      {task === 'student' ? studentPicker : holderPicker}
    </ModalBody>
    <ModalFooter><Button variant="secondary" disabled={busy} onClick={closeTask}>Cancel</Button>{task === 'student' ? studentAction : holderAction}</ModalFooter>
  </Modal>
  if (addStudentOnly) return dialog

  // Dependents and account holders share one table: a name on the left, the relationship
  // a dependent carries, and the actions that belong to that row.
  const portalTitle = review?.portal.grant ? 'Revoke portal access' : 'Approve portal access'
  async function savePortalAccess() {
    if (!review || busy || !currentAccountId) return
    const { holder, email, grant } = review.portal
    setBusy(true)
    try {
      const response = await fetch(`/api/academy/parent-portal/access?tenant=${encodeURIComponent(tenantId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: currentAccountId, holder, action: grant ? 'revoke' : 'approve', expected: grant || email }),
      })
      if (!response.ok || (await response.json()).approved !== !grant) {
        setError(response.status === 409 ? 'Review the holder email and access status before trying again.' : 'Could not confirm portal access. Refresh and try again.')
        return
      }
      setNotice(grant ? 'Portal access revoked.' : 'Portal access approved. No email was sent.')
      setVersion(value => value + 1)
    } catch { setError('Could not confirm portal access. Refresh and try again.') }
    finally { setReview(null); setBusy(false) }
  }
  const familyTable = <ResponsiveDataTable style={{ border: 'none', borderRadius: 0 }} rows={[...(personId ? [] : rows), ...holderRows]}
    getRowKey={row => row.key} ariaLabel={personId ? 'Account holders' : 'Family members'} minDesktopWidth={560} emptyContent="No dependents"
    columns={[
      { id: 'name', header: 'Person', width: '1.2fr', render: row => <PersonName>{row.name}</PersonName> },
      { id: 'relationship', header: 'Relationship', width: '1fr', render: row => row.editable && row.personId
        ? <Select aria-label={`${row.name} relationship`} controlSize="compact" fullWidth={false} disabled={busy} value={row.relationship}
            wrapperStyle={{ maxWidth: '200px' }}
            onChange={event => { if (event.target.value !== row.relationship) void apply({ kind: 'dependent-relationship', personId: row.personId!, relationship: event.target.value }) }}>
            {[...new Set([...DEPENDENT_RELATIONSHIPS, row.relationship])].map(value => <option key={value}>{value}</option>)}
          </Select>
        : <span style={{ color: colors.textSecondary }}>{row.relationship}
            {row.portal && <small style={{ display: 'block' }}>Parent portal · {row.portal.grant
              ? row.portal.claimed ? 'Verified' : 'Approved'
              : row.portal.eligible ? 'No access' : 'Check email'}</small>}
          </span> },
      { id: 'menu', header: '', width: '56px', render: row => (row.promote || row.remove || row.portal?.eligible || row.portal?.grant)
        ? <OverflowMenu label={`Actions for ${row.name}`} items={[
            ...(row.portal?.eligible || row.portal?.grant ? [{
              label: row.portal.grant ? 'Revoke portal access' : 'Approve portal access',
              onSelect: () => { if (row.portal) { setNotice(''); setError(''); setReview({ name: row.name, portal: row.portal }) } },
            }] : []),
            ...(row.promote ? [{ label: 'Make primary', onSelect: () => { setError(''); void apply({ kind: 'manager-primary', personId: row.promote!.personId }) } }] : []),
            ...(row.remove ? [{ label: row.remove.kind === 'holder' ? 'Remove account holder' : 'Remove from family group',
              onSelect: () => { setError(''); setRemoving(row.remove!) } }] : []),
          ]} />
        : null },
    ]} />
  return <div style={{ display: 'grid', gap: spacing.sm }}>
    <DenseSectionPanel title={personId ? 'Manage Family Group' : 'Family members'}
      actions={<div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>
        {!personId && <Button disabled={busy} onClick={() => openTask('student')}>Add student</Button>}
        <Button variant="secondary" disabled={busy} onClick={() => openTask('holders')}>Manage account holders</Button>
      </div>}>
      {familyTable}
    </DenseSectionPanel>
    {!task && notice && <Notice variant="success">{notice}</Notice>}
    {!task && error && <Notice variant="error">{error}</Notice>}
    {portalAccess === null && <Notice>Parent portal status is unavailable.</Notice>}
    {dialog}
    <Modal size="sm" layout="content" isOpen={!!review} ariaLabel={portalTitle} onClose={() => { if (!busy) setReview(null) }}>
      <ModalHeader title={portalTitle} onClose={() => { if (!busy) setReview(null) }} />
      <ModalBody>
        {review && <p style={{ overflowWrap: 'anywhere' }}>{review.name} ({review.portal.email}) {review.portal.grant
          ? 'will lose portal access to this family schedule. Their account holder role will stay the same.'
          : 'will be able to view this family schedule after verifying their email. No invitation will be sent.'}</p>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" disabled={busy} onClick={() => setReview(null)}>Cancel</Button>
        <ConfirmActionButton disabled={busy} onClick={savePortalAccess}>{review?.portal.grant ? 'Revoke' : 'Approve'}</ConfirmActionButton>
      </ModalFooter>
    </Modal>
    <Modal size="sm" layout="content" isOpen={Boolean(removing)} ariaLabel={removing?.kind === 'holder' ? 'Remove account holder' : 'Remove from Family Group'}
      onClose={() => { if (!busy) { setRemoving(null); setError('') } }}>
      <ModalHeader title={removing?.kind === 'holder' ? 'Remove account holder' : 'Remove from Family Group'}
        onClose={() => { if (!busy) { setRemoving(null); setError('') } }} />
      <ModalBody>
        {removing && <p>{removing.kind === 'holder'
          ? `Remove ${removing.name} as an account holder on ${account?.name || 'this account'}? Their contact record is not deleted.`
          : `Unlink ${removing.name} from ${account?.name || 'this'}’s account? ${removing.name.split(' ')[0]} will remain a standalone student record, with their subscriptions, outstanding balance, and history.`}</p>}
        {error && <p role="alert">{error}</p>}
      </ModalBody>
      <ModalFooter><Button variant="secondary" disabled={busy} onClick={() => { setRemoving(null); setError('') }}>Cancel</Button>
        <ConfirmActionButton disabled={busy} onClick={async () => {
          if (!removing) return
          const message = await apply({ kind: removing.kind === 'holder' ? 'manager-unlink' : 'unlink-child', personId: removing.personId })
          if (!message) { setRemoving(null); setActiveTask(null) }
        }}>Confirm</ConfirmActionButton></ModalFooter>
    </Modal>
  </div>
}

