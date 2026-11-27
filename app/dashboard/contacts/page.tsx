'use client'

import { lessonFilterOptions, lessonServiceOptions, lessonServicesForContact } from '@/lib/service-types'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { PageContainer } from '@/components/ui/PageContainer'

import { useContext } from 'react'
import { ContactSampleContext, ContactPrototypeContext, ContactNameOpenContext } from '@/components/contacts/ContactPrototypeContext'
import ContactBulkComposer from '@/components/inbox/ContactBulkComposer'
import CreateBandOpportunity from '@/components/contacts/CreateBandOpportunity'
import { TableContextActionBar, TableResultCount, TableSearchControl, TableFiltersButton } from '@/components/ui/TableWorkspaceControls'
import { PROFILE_PANEL_WIDTH } from '@/lib/conversation-display'
import { tableRowSelection, type SelectionModifiers } from '@/lib/table-row-selection'

import { ControlButton } from '@/components/ui/ControlButton'
import { CONTACT_CLIENT_TYPES } from '@/lib/contact-client-types'
import { PersonName } from '@/components/ui/PersonName'
import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'
import { getActiveTenantId } from '@/lib/tenant'
import { subscriptionScheduleEvent } from '@/lib/contact-subscription-schedule'
import { nativeEnrollmentEvent } from '@/lib/enrollment/native-enrollment'
import { RefreshCw, Sparkles } from 'lucide-react'
import { SlidePanelHeader } from '@/components/ui'
import { useTablePreferences } from '@/components/ui/TableDisplayControls'
import { CONTACT_TABLE_SCHEMA } from '@/lib/contact-table-preferences'
import { sharedFollowUpsEnabled } from '@/lib/shared-follow-up'
import { familyDependents, displayAccountHolders, familyHeaderHolder } from '@/lib/family-account'
import { compareContactFollowUps, compareContactFollowUpNotes } from '@/lib/contact-follow-up-summary'
import FamilyListTable from '@/components/contacts/FamilyListTable'
import LiveContactPanel, { type ContactCapabilities, type LiveContactNote } from '@/components/contacts/LiveContactPanel'
import { contactProfileFamilies } from '@/lib/contact-profile-family'
import { DEFAULT_CONTACT_FILTERS, matchesContactFilters } from '@/lib/contact-filters'
import { contactViewGroups, mapContactViewSelection, contactViewSelectionCount, type ContactListView } from '@/lib/contact-list-views'
import { TablePagination } from '@/components/ui/TablePagination'
import { TablePersonViewToggle } from '@/components/ui/TablePersonViewToggle'
import { contactDestination, familyHolderPerson } from '@/lib/contact-presentation'
import CSVImporter from '@/components/contacts/CSVImporter'
import { Button, Badge, SlidePanel, PageHeader, FieldGrid, Select, Input, type DataTableColumn, type DataTableSort } from '@/components/ui'
import { ContactRelationshipBadges } from '@/components/contacts/ContactRelationshipBadges'
import { buttonSizeStyles, buttonVariantStyles } from '@/components/ui/Button'
import { formatPhoneNumber } from '@/lib/phone'
import { colors, typography, radius, spacing } from '@/lib/tokens'
import { useIsMobile } from '@/lib/useMediaQuery'
import { useMobilePanelHistory } from '@/lib/useMobilePanelHistory'
import { removeCurrentSearchParam } from '@/lib/browser-url'

export interface Contact {
  family_account_id?: string | null
  reminder_account_id?: string | null
  family_linked_account_ids?: string[]
  follow_up_at?: string | null
  follow_up_note?: string | null
  follow_up_count?: number
  family_follow_up_at?: string | null
  relationship_badges?: import('@/lib/contact-relationship').RelationshipBadge[]
  id: string
  tenant_id?: string
  student_id?: string | null
  is_student?: boolean
  account_holder_person_id?: string | null
  account_holders?: { person_id?: string; display_person_id?: string; account_id?: string; name: string | null; phone: string | null; email: string | null; relationship: string | null; is_primary: boolean }[]
  message_routing?: string
  account_id?: string | null
  linked_account_ids?: string[]
  account_member_since?: string | null
  profile_enrollments?: { id: string; instrument: string | null; service_type?: string | null; instructor_person_id?: string | null; appointment_class_name?: string | null; plan_name: string | null; session_name: string | null; lesson_day: string | null; lesson_time: string | null; level?: string | number | null; duration?: string | number | null; teacher_assignment_needs_review?: boolean; instructor: string | null }[]
  first_name: string
  last_name: string
  phone: string | null
  email: string | null
  date_of_birth?: string | null
  notes_history?: LiveContactNote[]
  student_notes_history?: LiveContactNote[]
  client_status: string
  status_class?: 'active' | 'inactive' | 'unknown'
  opted_out: boolean
  last_attended: string | null
  notes: string | null
  family_name: string | null
  account_holder_name: string | null
  account_holder_phone: string | null
  account_holder_email: string | null
  is_minor?: boolean
  custom_fields: Record<string, unknown>
  instructor?: {
    staff_id: string
    person_id: string | null
    name: string | null
    phone: string | null
    email: string | null
  } | null
  staff_id?: string | null
  is_active?: boolean
  active_students?: {
    enrollment_id: string
    person_id: string
    name: string
    client_status: string
    instrument: string | null
    service_type: string | null
    lesson_day: string | null
    lesson_time: string | null
  }[]
  funded?: boolean
}

const noContactCapabilities: ContactCapabilities = { edit: false, readNotes: false, editNotes: false }
const contactCapabilities = (response: Response): ContactCapabilities => ({
  edit: response.ok && response.headers.get('X-Contacts-Can-Edit') === 'true',
  readNotes: response.ok && response.headers.get('X-Contacts-Can-Read-Notes') === 'true',
  editNotes: response.ok && response.headers.get('X-Contacts-Can-Edit-Notes') === 'true',
})

type ContactSortKey = import('@/lib/contact-table-preferences').ContactSortKey

interface TenantField {
  field_key: string
  field_label: string
  field_type: string
  field_options: string[] | null
}

interface SyncStatusResponse {
  last_synced_at?: string | null
}

/** The connected native enrollment host owns authorization and persistence. */
const ENROLLMENT_PATH = '/dashboard/enrollment'

const PLACEHOLDER_MESSAGES = [
  "Find students who haven't attended in 3 weeks...",
  'Show me all drum students...',
  'Who are the active piano students?',
  'Find contacts with no email...',
  'Show band students without a band name...',
]

function formatFilterSummary(explanation: string, resultCount: number | null) {
  const compactCount = resultCount !== null
    ? `${resultCount} ${resultCount === 1 ? 'contact' : 'contacts'}`
    : null

  const normalized = explanation
    .replace(/^filtered for\s*/i, '')
    .replace(/\.?\s*found\s+\d+\s+contacts?:.*$/i, '')
    .replace(/\bwho have\b/gi, 'with')
    .replace(/\bin band classes\b/gi, 'Band')
    .replace(/\s+/g, ' ')
    .trim()

  if (!normalized) return compactCount || 'Filtered'
  return compactCount ? `${compactCount} · ${normalized}` : normalized
}

export default function ContactsPage() {
  const { contacts: sampleContacts, onOpen: onOpenSample, onEnroll, onCreateOpportunity, onCreateBand } = useContext(ContactSampleContext)
  const contextOpenContact = useContext(ContactNameOpenContext)
  const onOpenContact = onOpenSample || contextOpenContact
  const prototype = useContext(ContactPrototypeContext)
  const simulated = prototype || Boolean(sampleContacts)
  const followUpsEnabled = sharedFollowUpsEnabled() && !sampleContacts && !prototype
  const tablePreferences = useTablePreferences(CONTACT_TABLE_SCHEMA)
  const [contacts, setContacts] = useState<Contact[]>(sampleContacts || [])
  const [tenantFields, setTenantFields] = useState<TenantField[]>([])
  const [loading, setLoading] = useState(!sampleContacts)
  const [query, setQuery] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [filterExplanation, setFilterExplanation] = useState('')
  const [searchError, setSearchError] = useState('')
  const [displayIds, setDisplayIds] = useState<string[] | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [showFilters, setShowFilters] = useState(false)
  const [filterDraft, setFilterDraft] = useState<Record<string, string>>(() => ({ ...DEFAULT_CONTACT_FILTERS }))
  const [appliedFilters, setAppliedFilters] = useState<Record<string, string>>(() => ({ ...DEFAULT_CONTACT_FILTERS }))
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null)
  const [selectedAccount, setSelectedAccount] = useState<{ id: string; name: string; members: Contact[] } | null>(null)
  const openedAccountDeepLink = useRef<string | null>(null)
  const [capabilities, setCapabilities] = useState(noContactCapabilities)
  const [notesDeepLink, setNotesDeepLink] = useState(false)
  const [initialNotesTab, setInitialNotesTab] = useState<'notes' | 'internal'>('notes')
  const [composeChannel, setComposeChannel] = useState<'sms' | 'email'>('sms')
  const [isComposeOpen, setIsComposeOpen] = useState(false)
  const [isImporterOpen, setIsImporterOpen] = useState(false)
  const [opportunityStudents, setOpportunityStudents] = useState<{ id: string; name: string }[] | null>(null)
  const [singleComposeContact, setSingleComposeContact] = useState<Contact | null>(null)
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number>(-1)
  const [syncing, setSyncing] = useState(false)
  const [lastSynced, setLastSynced] = useState<string | null>(null)
  const [showStaleBanner, setShowStaleBanner] = useState(false)
  const [bannerDismissed, setBannerDismissed] = useState(false)
  const [placeholderIndex, setPlaceholderIndex] = useState(0)
  const [contactPage, setContactPage] = useState(1)
  const [pageSize, setPageSize] = useState(() => tablePreferences.preferences.pageSize || 50)
  const [contactSort, setContactSort] = useState<DataTableSort<ContactSortKey>>(() => (tablePreferences.preferences.sort as DataTableSort<ContactSortKey>) || { key: 'name', direction: 'asc' })
  const storedSort = tablePreferences.preferences.sort
  useEffect(() => {
    if (storedSort) setContactSort({ key: storedSort.key as ContactSortKey, direction: storedSort.direction })
  }, [storedSort?.key, storedSort?.direction]) // eslint-disable-line react-hooks/exhaustive-deps -- identity comes from the stored values
  const [contactView, setContactView] = useState<ContactListView>('family')
  const tenantId = getActiveTenantId()
  const profileTenantId = simulated ? selectedContact?.tenant_id || sampleContacts?.[0]?.tenant_id || tenantId : tenantId
  const selectedPerson = selectedContact && (contacts.find(row => row.id === selectedContact.id) ?? selectedContact)
  const profileFamilies = selectedPerson || selectedAccount
    ? contactProfileFamilies(contacts, profileTenantId, selectedPerson?.id, selectedAccount?.id) : []
  const selectedIsHolder = !!selectedPerson && profileFamilies.some(family => family.holders.some(holder => holder.id === selectedPerson.id))
  const studentAccount = selectedPerson && !selectedIsHolder ? profileFamilies.find(family => family.id === (selectedPerson.family_account_id || selectedPerson.account_id)) : undefined
  const studentHolder = studentAccount?.holders.find(holder => holder.id === selectedPerson?.account_holder_person_id)
    ?? (studentAccount?.holders.length === 1 ? studentAccount.holders[0] : undefined)
  const useLivePanel = Boolean(selectedPerson || selectedAccount)
  const profileCapabilities = simulated ? { edit: true, readNotes: true, editNotes: true } : capabilities
  const navigationRequest = useRef(0)
  const [navigationError, setNavigationError] = useState('')
  const [openingContact, setOpeningContact] = useState(false)
  const isMobile = useIsMobile()

  const closeContactState = () => {
    navigationRequest.current++
    setOpeningContact(false)
    setNavigationError('')
    setSelectedContact(null)
    setNotesDeepLink(false)
    setInitialNotesTab('notes')
    setSelectedAccount(null)
    removeCurrentSearchParam('contact')
    removeCurrentSearchParam('account')
  }
  const contactHistory = useMobilePanelHistory({
    isOpen: Boolean(selectedContact || selectedAccount),
    isMobile,
    historyKey: 'pulseMobileContactProfile',
    onClose: closeContactState,
  })

  const openFamilyPerson = (person: Contact) => {
    navigationRequest.current++
    setOpeningContact(false)
    setNavigationError('')
    setSelectedAccount(null)
    setNotesDeepLink(false)
    setInitialNotesTab('notes')
    setSelectedContact(person)
  }

  const openFamilyAccount = (id: string, members: Contact[]) => {
    navigationRequest.current++
    setOpeningContact(false)
    setNavigationError('')
    setSelectedContact(null)
    setNotesDeepLink(false)
    setInitialNotesTab('notes')
    setSelectedAccount({ id, name: displayAccountHolders(members).find(holder => holder.account_id === id)?.name || 'Account holder', members })
  }

  const openProfilePerson = async (id: string) => {
    if (simulated) {
      const person = contacts.find(row => row.id === id && row.tenant_id === profileTenantId)
      if (person) openFamilyPerson(person)
      return
    }
    const requestId = ++navigationRequest.current
    setOpeningContact(true)
    setNavigationError('')
    try {
      const response = await fetch(`/api/contacts/${encodeURIComponent(id)}?tenant=${encodeURIComponent(tenantId)}`)
      const person = await response.json()
      if (!response.ok || person?.id !== id || person.tenant_id !== tenantId) throw new Error(person?.error || 'Could not load contact.')
      if (requestId !== navigationRequest.current) return
      setContacts(rows => rows.map(row => row.id === id ? { ...row, ...person } : row))
      openFamilyPerson(person)
    } catch (error) {
      if (requestId === navigationRequest.current) setNavigationError(error instanceof Error ? error.message : 'Could not load contact.')
    } finally { if (requestId === navigationRequest.current) setOpeningContact(false) }
  }

  const standardFiltered = contacts.filter(contact => matchesContactFilters(contact, appliedFilters))

  const filteredContacts = displayIds !== null ? contacts.filter(c => displayIds.includes(c.id)) : standardFiltered
  const displayed = filteredContacts
  const sortedDisplayed = [...displayed].sort((left, right) => {
    if (contactSort.key === 'followUp') return compareContactFollowUps(left.follow_up_at, right.follow_up_at, contactSort.direction)
    if (contactSort.key === 'followUpNote') return compareContactFollowUpNotes(left.follow_up_note, right.follow_up_note, contactSort.direction)
    const direction = contactSort.direction === 'asc' ? 1 : -1
    const text = (value: string | null | undefined) => value || ''
    const leftDestination = contactDestination(left)
    const rightDestination = contactDestination(right)
    const leftContact = leftDestination.phone || leftDestination.email
    const rightContact = rightDestination.phone || rightDestination.email
    const values: Record<ContactSortKey, [string, string]> = {
      name: [`${text(left.last_name)} ${text(left.first_name)}`, `${text(right.last_name)} ${text(right.first_name)}`],
      accountManager: [text(left.account_holder_name), text(right.account_holder_name)],
      contact: [text(leftContact), text(rightContact)],
      instructor: [text(left.instructor?.name), text(right.instructor?.name)],
      followUp: ['', ''],
      followUpNote: ['', ''],
    }
    const [leftValue, rightValue] = values[contactSort.key]
    const comparison = leftValue.localeCompare(rightValue, undefined, { sensitivity: 'base' })
    if (comparison !== 0) return comparison * direction
    return `${text(left.last_name)} ${text(left.first_name)}`.localeCompare(`${text(right.last_name)} ${text(right.first_name)}`, undefined, { sensitivity: 'base' })
  })
  const selectedCount = contactViewSelectionCount(contacts, selectedIds, contactView)
  const viewGroups = contactViewGroups(sortedDisplayed, contacts, contactView)
  const pageCount = Math.max(1, Math.ceil(viewGroups.length / pageSize))
  const currentPage = Math.min(contactPage, pageCount)
  const visibleFamilies = viewGroups.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const selectableContacts = [...new Map(visibleFamilies.flatMap(group => group.selectionRows).map(contact => [contact.id, contact])).values()]
  const holderPersonIds = new Set(visibleFamilies.flatMap(group => {
    const holder = contactView === 'family' ? familyHolderPerson(group.members) : undefined
    return holder ? [holder.id] : []
  }))
  const filterSummary = filterExplanation
    ? formatFilterSummary(filterExplanation, displayIds ? displayIds.length : null)
    : ''

  useEffect(() => {
    localStorage.getItem(`pulse_last_sync_${tenantId}`)
  }, [tenantId, sampleContacts])

  useEffect(() => {
    if (sampleContacts) return
    const params = new URLSearchParams(window.location.search)
    const contactId = params.get('contact')
    if (!contactId) return
    const controller = new AbortController()
    fetch(`/api/contacts/${encodeURIComponent(contactId)}?tenant=${tenantId}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((contact) => {
        if (!controller.signal.aborted && contact?.id === contactId && contact.tenant_id === tenantId) {
          setNotesDeepLink(params.has('notes'))
          setInitialNotesTab(params.get('notes') === 'internal' ? 'internal' : 'notes')
          setSelectedContact(contact)
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [tenantId, sampleContacts])

  useEffect(() => {
    if (simulated || !contacts.length) return
    const params = new URLSearchParams(window.location.search)
    const accountId = params.get('account')
    if (!accountId || params.has('contact') || openedAccountDeepLink.current === `${tenantId}:${accountId}`) return
    const family = contactProfileFamilies(contacts, tenantId, undefined, accountId)[0]
    if (!family) return
    openedAccountDeepLink.current = `${tenantId}:${accountId}`
    openFamilyAccount(family.id, family.students)
  }, [contacts, simulated, tenantId])

  const handleSync = async () => {
    if (sampleContacts) return
    const syncMethod = localStorage.getItem(`pulse_sync_method_${tenantId}`)
    if (syncMethod === 'csv') {
      setIsImporterOpen(true)
      return
    }
    setSyncing(true)
    try {
      const res = await fetch(`/api/contacts?tenant=${tenantId}`)
      const data = await res.json()
      setCapabilities(contactCapabilities(res))
      setContacts(Array.isArray(data) ? data : [])
      const now = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      localStorage.setItem(`pulse_last_sync_${tenantId}`, now)
    } catch (e) {
      console.error(e)
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => {
    if (sampleContacts) { setContacts(sampleContacts); setLoading(false); return }
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setContacts([])
    setCapabilities(noContactCapabilities)
    setTenantFields([])
    setSearchError('')
    void fetch(`/api/contacts?tenant=${tenantId}`, { signal: controller.signal })
      .then(async response => {
        const contactData = await response.json()
        if (!response.ok || !Array.isArray(contactData)) throw new Error(contactData.error || 'Could not load contacts.')
        if (!cancelled) {
          setCapabilities(contactCapabilities(response))
          setContacts(Array.isArray(contactData) ? contactData : [])
        }
      })
      .catch(error => { if (!cancelled) setSearchError(error instanceof Error ? error.message : 'Could not load contacts.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    void fetch(`/api/tenant-fields?tenant=${tenantId}`, { signal: controller.signal })
      .then(r => r.json())
      .then(fieldData => { if (!cancelled) setTenantFields(Array.isArray(fieldData) ? fieldData : []) })
      .catch(() => { /* Optional custom fields must not block contact rows. */ })
    return () => { cancelled = true; controller.abort() }
  }, [tenantId, sampleContacts])

  useEffect(() => {
    setContactPage(1)
  }, [contactView, displayIds, appliedFilters, contactSort])

  useEffect(() => {
    if (sampleContacts) return
    fetch(`/api/tenant/sync-status?tenant=${tenantId}`)
      .then(r => r.json())
      .then((data: SyncStatusResponse) => {
        if (data.last_synced_at) {
          setLastSynced(data.last_synced_at)
          const daysSince = Math.floor(
            (Date.now() - new Date(data.last_synced_at).getTime()) / (1000 * 60 * 60 * 24)
          )
          if (daysSince > 14) setShowStaleBanner(true)
        }
        // Don't show banner for tenants that have never synced
      })
      .catch(() => {})
  }, [tenantId, sampleContacts])

  // A confirmed native enrollment (or schedule correction) refreshes the roster.
  // Previews, rejections and unverified applies dispatch nothing.
  useEffect(() => {
    if (simulated) return
    let active = true
    let requestId = 0
    const controller = new AbortController()
    const refresh = (event: Event) => {
      const tenant = event instanceof MessageEvent ? event.data?.tenantId : (event as CustomEvent<{ tenantId?: string } | undefined>).detail?.tenantId
      if (tenant !== tenantId) return
      const currentRequest = ++requestId
      void fetch(`/api/contacts?tenant=${tenantId}`, { cache: 'no-store', signal: controller.signal })
        .then(async response => {
          const rows = await response.json()
          if (active && currentRequest === requestId && response.ok && Array.isArray(rows)) {
            setCapabilities(contactCapabilities(response))
            setContacts(rows)
          }
        })
        .catch(() => { /* Reopening the panel reloads the roster. */ })
    }
    const enrollmentChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(nativeEnrollmentEvent) : null
    const scheduleChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(subscriptionScheduleEvent) : null
    if (enrollmentChannel) enrollmentChannel.onmessage = refresh
    if (scheduleChannel) scheduleChannel.onmessage = refresh
    window.addEventListener(nativeEnrollmentEvent, refresh)
    window.addEventListener(subscriptionScheduleEvent, refresh)
    return () => {
      active = false; controller.abort()
      window.removeEventListener(nativeEnrollmentEvent, refresh)
      window.removeEventListener(subscriptionScheduleEvent, refresh)
      enrollmentChannel?.close(); scheduleChannel?.close()
    }
  }, [tenantId, simulated])

  // Cycle placeholder prompts
  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIndex(prev => (prev + 1) % PLACEHOLDER_MESSAGES.length)
    }, 4000)
    return () => clearInterval(interval)
  }, [])

  const handleSearch = async () => {
    if (sampleContacts) {
      const term = query.trim().toLowerCase()
      setDisplayIds(term ? sampleContacts.filter(contact => JSON.stringify(contact).toLowerCase().includes(term)).map(contact => contact.id) : null)
      setFilterExplanation(term ? query.trim() : '')
      return
    }
    if (!query.trim()) {
      setDisplayIds(null)
      setFilterExplanation('')
      setSearchError('')
      return
    }
    setAiLoading(true)
    setSearchError('')
    try {
      const res = await fetch('/api/ai-filter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, tenant: tenantId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Search could not be completed.')
      if (!Array.isArray(data.contact_ids)) throw new Error('Search returned an invalid response.')
      setDisplayIds(data.contact_ids)
      setFilterExplanation(data.explanation || query.trim())
      setSelectedIds(new Set())
    } catch (e) {
      console.error(e)
      setSearchError(e instanceof Error ? e.message : 'Search could not be completed.')
    } finally {
      setAiLoading(false)
    }
  }

  const clearSearch = () => {
    setQuery('')
    setDisplayIds(null)
    setFilterExplanation('')
    setSearchError('')
    setSelectedIds(new Set())
    setAppliedFilters({})
  }

  const handleRowClick = (contact: Contact, index: number, event: SelectionModifiers) => {
    setSelectedIds(current => tableRowSelection(current, sortedDisplayed.map(row => row.id), contact.id, lastSelectedIndex, event))
    if (!event.shiftKey) setLastSelectedIndex(index)
  }

  const handleNameClick = async (contact: Contact, e: React.MouseEvent) => {
    e.stopPropagation()
    if (onOpenContact?.(contact.id)) return
    openFamilyPerson(contact)
    if (!simulated && contact.staff_id) void openProfilePerson(contact.id)
  }

  const toggleSelectAll = () => {
    const allVisibleSelected = selectableContacts.length > 0 && selectableContacts.every(contact => selectedIds.has(contact.id))
    setSelectedIds(previous => {
      const next = new Set(previous)
      selectableContacts.forEach(contact => { if (allVisibleSelected) next.delete(contact.id); else next.add(contact.id) })
      return next
    })
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
    setLastSelectedIndex(-1)
  }

  const openComposePanel = (channel: 'sms' | 'email' = 'sms') => {
    setComposeChannel(channel)
    if (selectedIds.size === 0) return

    if (selectedIds.size === 1) {
      const contact = contacts.find(c => c.id === [...selectedIds][0])
      setSingleComposeContact(contact || null)
    } else {
      setSingleComposeContact(null)
    }

    setIsComposeOpen(true)
  }

  // Explicit filter roles: imported fields must not create duplicate controls.
  const optionsFor = (keys: string[]) => [...new Set([
    ...tenantFields.filter(field => keys.includes(field.field_key)).flatMap(field => field.field_options || []),
    ...contacts.flatMap(contact => keys.flatMap(key => {
      const value = contact.custom_fields?.[key]
      return typeof value === 'string' && value.trim() ? [value] : []
    })),
    ...contacts.flatMap(contact => (contact.profile_enrollments || []).flatMap(enrollment => keys.flatMap(key => {
      const value = enrollment[key as keyof typeof enrollment]
      return typeof value === 'string' && value.trim() ? [value] : []
    }))),
  ])].sort((a, b) => a.localeCompare(b))
  const lessonOptionSet = lessonServiceOptions(contacts.flatMap(contact => lessonServicesForContact(contact)))
  const appliedFilterCount = displayIds === null ? Object.values(appliedFilters).filter(value => value.trim()).length : 0
  const instructors = [...new Map(contacts.flatMap(contact => [
    ...(contact.instructor?.person_id && contact.instructor.name ? [[contact.instructor.person_id, contact.instructor.name] as const] : []),
    ...(contact.profile_enrollments || []).flatMap(enrollment => enrollment.instructor_person_id && enrollment.instructor ? [[enrollment.instructor_person_id, enrollment.instructor] as const] : []),
  ])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const multiValue = (key: string) => (filterDraft[key] || '').split('|').filter(Boolean)
  const updateMulti = (key: string, values: string[]) => updateFilterDraft(key, values.join('|'))
  const updateFilterDraft = (key: string, value: string) => setFilterDraft(previous => {
    const next = { ...previous }
    if (value) next[key] = value
    else delete next[key]
    return next
  })


  const openContactFollowUps = (contact: Contact) => {
    if (contact.family_follow_up_at && (contact.reminder_account_id || contact.account_id)) {
      const id = contact.reminder_account_id || contact.account_id!
      openFamilyAccount(id, contacts.filter(row => row.tenant_id === contact.tenant_id && (row.reminder_account_id || row.account_id) === id))
    } else openFamilyPerson(contact)
  }
  const contactColumns: DataTableColumn<Contact, ContactSortKey>[] = [
    ...(followUpsEnabled ? [{ id: 'followUp', header: 'Follow-up date', width: '180px', sortable: true, sortKey: 'followUp' as const,
      render: (contact: Contact) => contact.follow_up_at ? <ControlButton kind="name" title={contact.follow_up_note || undefined} onClick={() => openContactFollowUps(contact)}>
        {`${new Date(contact.follow_up_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${(contact.follow_up_count ?? 0) > 1 ? ` (+${contact.follow_up_count! - 1})` : ''}`}
      </ControlButton> : null,
    }, { id: 'followUpNote', header: 'Follow-up note', width: 'minmax(220px, 1.2fr)', sortable: true, sortKey: 'followUpNote' as const,
      render: (contact: Contact) => contact.follow_up_note
        ? <ControlButton kind="name" title={contact.follow_up_note} onClick={() => openContactFollowUps(contact)}><span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{contact.follow_up_note}</span></ControlButton>
        : null,
    }] : []),
    {
      id: 'account', header: 'Family / account', width: 'minmax(160px, 1fr)',
      render: contact => contact.family_name || contact.account_holder_name || '—',
    },
    {
      id: 'students', header: 'Dependents', width: '110px',
      render: () => null,
    },
    {
      id: 'name',
      header: 'Name',
      width: 'minmax(180px, 1.2fr)',
      sortable: true,
      sortKey: 'name',
      render: (contact) => (
        <span style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
          <PersonName as="button"
            weight={holderPersonIds.has(contact.id) ? 'semibold' : contact.account_id ? 'normal' : 'semibold'}
            type="button"
            onClick={(event) => handleNameClick(contact, event)}
            style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
          >
            {contact.first_name} {contact.last_name}
          </PersonName>
          <ContactRelationshipBadges contact={contact} />
          {contact.staff_id && <Badge size="sm" variant="info">Instructor</Badge>}
          {contact.staff_id && contact.is_active === false && <Badge size="sm" variant="inactive">Sunset</Badge>}
        </span>
      ),
    },
    {
      id: 'funded',
      header: 'Funding',
      width: '100px',
      render: (contact) => contact.funded
        ? <Badge size="sm" variant="success">Funded</Badge>
        : null,
    },
    {
      id: 'phone',
      header: 'Phone',
      width: 'minmax(140px, 0.9fr)',
      sortable: true,
      sortKey: 'contact',
      render: (contact) => {
        const { holder, phone } = contactDestination(contact)
        return (
          <div style={{ color: colors.tableSecondary, minWidth: 0 }}>
            {holder ? null : phone ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                <span style={{ overflowWrap: 'anywhere' }}>{formatPhoneNumber(phone)}</span>
              </span>
            ) : <span style={{ color: colors.textMuted }}>No phone</span>}
          </div>
        )
      },
    },
    {
      id: 'email',
      header: 'Email',
      width: 'minmax(200px, 1.25fr)',
      render: (contact) => {
        const destination = contactDestination(contact)
        return destination.holder ? null : <span style={{ color: colors.tableSecondary, overflowWrap: 'anywhere' }}>{destination.email || ''}</span>
      },
    },
    {
      id: 'instructor',
      header: 'Instructor',
      width: 'minmax(160px, 0.9fr)',
      sortable: true,
      sortKey: 'instructor',
      render: (contact) => contact.instructor?.name ? <PersonName roleVariant="instructor">{contact.instructor.name}</PersonName> : null,
    },
  ]

  return (
    <PageContainer>
      {/* Header */}
      <PageHeader title="Contacts" singleLine={!isMobile} right={<div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {!loading && (
              <Button variant="secondary" size="toolbar"
                onClick={handleSync}
                disabled={syncing || Boolean(sampleContacts)}
                style={{ whiteSpace: 'nowrap' }}
              >
                {syncing ? (
                  'Syncing...'
                ) : lastSynced ? (
                  `Last synced ${Math.floor((Date.now() - new Date(lastSynced).getTime()) / (1000 * 60 * 60 * 24))} days ago`
                ) : (
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <RefreshCw size={12} />
                    Sync now
                  </span>
                )}
              </Button>
            )}
            <Button variant="secondary" size="toolbar" disabled={Boolean(sampleContacts)} onClick={() => setIsImporterOpen(true)}>Import Contacts</Button>
            {/* Navigation, not an action: the anchor keeps middle-click and open-in-new-tab working. */}
            <Link aria-disabled={Boolean(sampleContacts) && !onEnroll} onClick={event => { if (sampleContacts) { event.preventDefault(); onEnroll?.([]) } }} href={sampleContacts ? "#" : ENROLLMENT_PATH} style={{ ...buttonVariantStyles.primary, ...buttonSizeStyles.toolbar, borderRadius: radius.sm, fontFamily: typography.fontSans, fontWeight: typography.weightMedium, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', boxSizing: 'border-box', whiteSpace: 'nowrap' }}>Enroll new student</Link>
          </div>} />

      {/* Stale data banner */}
      {showStaleBanner && !bannerDismissed && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: colors.surfaceMuted,
          borderRadius: radius.md,
          padding: `${spacing.sm} ${spacing.lg}`,
          marginBottom: spacing.lg,
        }}>
          <span style={{
            ...typography.bodySmall,
            color: colors.warning,
          }}>
            Your contact data is from {lastSynced
              ? new Date(lastSynced).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
              : 'a while ago'}. Attendance and enrollment info may have changed.
          </span>
          <div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center', flexShrink: 0 }}>
            <Button variant="secondary" size="sm" disabled={Boolean(sampleContacts)} onClick={() => setIsImporterOpen(true)}>
              Sync now
            </Button>
            <ControlButton kind="close" aria-label="Close sync reminder" onClick={() => setBannerDismissed(true)} />
          </div>
        </div>
      )}



      {/* Search bar + Filters row */}


      {searchError && (
        <div style={{ marginBottom: spacing.md, padding: `${spacing.sm} ${spacing.md}`, border: `1px solid ${colors.error}`, borderRadius: radius.md, color: colors.error, background: colors.surface, fontSize: typography.sizeSm }}>
          {searchError}
        </div>
      )}

      {/* Active filter summary */}
      {filterExplanation && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
          padding: `${spacing.sm} ${spacing.md}`,
          background: colors.surfaceMuted,
          border: `1px solid ${colors.border}`,
          borderRadius: '10px',
          marginBottom: spacing.md,
        }}>
          <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: spacing.sm }}>
            <div style={{
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              background: colors.surface,
              border: `1px solid ${colors.border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              color: colors.textSecondary,
            }}>
              <Sparkles size={12} />
            </div>
            <div style={{ fontSize: typography.sizeSm, color: colors.text, lineHeight: 1.4, fontFamily: typography.fontSans, minWidth: 0 }}>
              {filterSummary}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={clearSearch}
            style={{ flexShrink: 0 }}
          >
            Clear
          </Button>
        </div>
      )}


      {/* Contact table */}
      {(
        <FamilyListTable
          key={contactView}
          renderPersonRole={contact => <><ContactRelationshipBadges contact={contact} />{contact.staff_id && <Badge size="sm" variant="info">Instructor</Badge>}</>}
          preferencesLabel="Table preferences"
          contextualToolbarPlacement="below"
          contextualToolbar={selectedIds.size > 0 && (!sampleContacts || onEnroll || onCreateOpportunity || onCreateBand) ? <TableContextActionBar selectedCount={selectedCount} resultLabel={`${displayed.length} ${displayed.length === 1 ? 'contact' : 'contacts'}`} onClear={clearSelection} actions={sampleContacts ? [
            ...(onEnroll ? [{ id: 'enroll', label: 'Enroll', onClick: () => onEnroll([...selectedIds]) }] : []),
            ...(onCreateOpportunity ? [{ id: 'opportunity', label: 'Create opportunity', onClick: () => onCreateOpportunity([...selectedIds]) }] : []),
            ...(onCreateBand ? [{ id: 'band', label: 'Create band', onClick: () => onCreateBand([...selectedIds]) }] : []),
          ] : [
            ...[{ id: 'opportunity', label: 'Create opportunity', onClick: () => setOpportunityStudents(contacts.filter(contact => selectedIds.has(contact.id) && contact.is_student === true).map(contact => ({ id: contact.id, name: `${contact.first_name} ${contact.last_name}`.trim() }))), disabledReason: contacts.filter(contact => selectedIds.has(contact.id) && contact.is_student === true).length !== selectedIds.size ? 'Select students individually in the Students view.' : undefined }],
            { id: 'sms', label: 'Text', onClick: () => openComposePanel('sms') },
            { id: 'email', label: 'Email', onClick: () => openComposePanel('email') },
          ]} /> : undefined}
          beforeTable={loading || aiLoading ? undefined : <TableResultCount>{`${displayed.length} ${displayed.length === 1 ? 'contact' : 'contacts'}`}</TableResultCount>}
          preferenceState={tablePreferences}
          preferenceSchema={CONTACT_TABLE_SCHEMA}
          displayToolbar={<TablePersonViewToggle variant="segmented" ariaLabel="Contact view" value={contactView} onChange={view => {
          setContactPage(1)
          setSelectedIds(current => mapContactViewSelection(contacts, current, contactView, view))
          setContactView(view)
          setLastSelectedIndex(-1)
        }} />}
          search={<TableSearchControl label="Search contacts" placeholder={PLACEHOLDER_MESSAGES[placeholderIndex]} value={query} onChange={setQuery} onSearch={handleSearch} onClear={clearSearch} busy={aiLoading} />}
          filters={<TableFiltersButton count={appliedFilterCount} onClick={() => { setFilterDraft({ ...appliedFilters }); setShowFilters(true) }} onClear={() => { setFilterDraft({}); setAppliedFilters({}); setDisplayIds(null); setFilterExplanation('') }} />}
          groups={visibleFamilies.map(group => {
            const holderPerson = group.parent
            const holders = displayAccountHolders(group.members)
            const headerHolder = holderPerson ? holders.find(holder => holder.person_id === holderPerson.id || holder.display_person_id === holderPerson.id) : familyHeaderHolder(group.id, holders)
            const summaryHolders = holders.filter(holder => !holder.person_id && !holder.display_person_id && holder.id !== headerHolder?.id)
            const followUpContact = [...group.members].sort((a, b) => compareContactFollowUps(a.follow_up_at, b.follow_up_at))[0]
            return {
              id: group.id,
              parent: holderPerson,
              selectionRows: group.selectionRows,
              name: holderPerson ? `${holderPerson.first_name} ${holderPerson.last_name}`.trim() : headerHolder?.name || group.holder || `${group.members[0].first_name} ${group.members[0].last_name}`.trim(),
              subtitle: group.holder ? 'Account holder' : '',
              summaryCells: contactView === 'none' || (!group.holder && !group.members[0].account_id) ? undefined : {
                students: familyDependents(group.members).length,
                ...(followUpsEnabled ? Object.fromEntries(contactColumns.filter(column => ['followUp', 'followUpNote'].includes(column.id))
                  .map(column => [column.id, column.render(followUpContact, 0)])) : {}),
                phone: <span style={{ color: colors.tableSecondary }}>{formatPhoneNumber(holderPerson?.phone || headerHolder?.phone) || 'No phone'}</span>,
                email: <span style={{ color: colors.tableSecondary }}>{holderPerson?.email || headerHolder?.email || ''}</span>,
              },
              members: contactView === 'family' && (group.holder || group.members.some(member => member.id !== holderPerson?.id)) ? [...summaryHolders.map(holder => ({
                id: holder.id, name: holder.name || 'Account holder', isAccountHolder: true,
                summaryCells: { phone: formatPhoneNumber(holder.phone) || '', email: holder.email || '' },
              })), ...group.members.filter(contact => contact.id !== holderPerson?.id).map(contact => ({
                id: contact.id, row: contact, name: `${contact.first_name} ${contact.last_name}`.trim(),
                isAccountHolder: group.members.some(member => member.tenant_id === contact.tenant_id
                  && (member.account_holder_person_id === contact.id || member.account_holders?.some(holder => holder.person_id === contact.id || holder.display_person_id === contact.id))),
              }))].sort((left, right) => Number(right.isAccountHolder) - Number(left.isAccountHolder)) : [],
            }
          })}
          nameColumn="name"
          onOpenMember={member => { if (onOpenContact?.(member.id)) return; openFamilyPerson(member); if (!simulated && member.staff_id) void openProfilePerson(member.id) }}
          onOpenGroup={group => {
            if (group.parent && onOpenContact?.(group.parent.id)) return
            if (group.parent) {
              openFamilyPerson(group.parent)
              if (!simulated && group.parent.staff_id) void openProfilePerson(group.parent.id)
              return
            }
            const members = [...(group.parent ? [group.parent] : []), ...group.members.flatMap(member => member.row ? [member.row] : [])]
            if (members.some(member => member.account_id)) {
              setSelectedContact(null)
              const source = members.find(member => member.account_id)
              const id = group.id.includes('account:') ? group.id.split('account:').pop() : source?.account_id
              if (id) setSelectedAccount({ id, name: group.name, members: contacts.filter(member => (member.family_account_id === id || member.account_id === id || member.linked_account_ids?.includes(id)) && member.tenant_id === source?.tenant_id) })
            } else if (members[0]) {
              if (onOpenContact?.(members[0].id)) return
              openFamilyPerson(members[0])
            }
          }}
          columns={['name', 'phone', 'email', 'funded', 'instructor', 'followUp', 'followUpNote', 'students'].flatMap(id => contactColumns.filter(column => column.id === id))}
          getRowKey={(contact) => contact.id}
          sort={contactSort}
          onSortChange={nextSort => { setContactSort(nextSort); tablePreferences.updatePreferences({ ...tablePreferences.preferences, sort: nextSort }) }}
          onToggleMembers={(members, checked) => {
            setSelectedIds(current => {
              const next = new Set(current)
              for (const member of members) {
                if (checked) next.add(member.id)
                else next.delete(member.id)
              }
              return next
            })
            setLastSelectedIndex(-1)
          }}
          selection={{
            selectedKeys: selectedIds,
            onToggle: (contact, _index, event) => handleRowClick(contact, sortedDisplayed.findIndex(row => row.id === contact.id), event.nativeEvent as MouseEvent),
            onToggleAll: toggleSelectAll,
            allSelected: selectableContacts.length > 0 && selectableContacts.every((contact) => selectedIds.has(contact.id)),
            someSelected: selectedIds.size > 0 && !selectableContacts.every((contact) => selectedIds.has(contact.id)),
            selectAllLabel: 'Select all contacts',
            getRowLabel: (contact) => `${contact.first_name} ${contact.last_name}`.trim(),
          }}
          loading={loading || aiLoading}
          skeletonRows={8}
          emptyContent="No contacts found."
          onRowClick={(contact, _index, event) => handleRowClick(contact, sortedDisplayed.findIndex(row => row.id === contact.id), event)}
          getRowStyle={(contact) => ({ background: selectedIds.has(contact.id) ? colors.surfaceMuted : colors.surface })}
          ariaLabel="Contacts"
        />
      )}

      {!loading && !aiLoading && <TablePagination ariaLabel="Contacts pagination" page={currentPage} pageCount={pageCount} onPageChange={setContactPage} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setContactPage(1); tablePreferences.updatePreferences({ ...tablePreferences.preferences, pageSize: size }) }} itemLabel={contactView === 'family' ? 'families' : 'contacts'} />}

      {/* Contact slide panel */}
      {useLivePanel && <LiveContactPanel
        familyPeople={[...new Map(profileFamilies.flatMap(family => [...family.students, ...family.holders]).map(person => [person.id, person])).values()]}
        onOpenAccount={id => openFamilyAccount(id, profileFamilies.flatMap(family => family.students))}
        accountHolders={displayAccountHolders(profileFamilies.flatMap(family => family.students))}
        key={selectedPerson ? `person:${selectedPerson.id}` : `account:${selectedAccount!.id}`}
        subject={selectedPerson ? (selectedIsHolder ? {
          kind: 'holder', person: selectedPerson,
          students: (profileFamilies.find(family => family.holders.some(holder => holder.id === selectedPerson.id))?.students ?? [])
            .filter(student => student.id !== selectedPerson.id),
          memberSince: profileFamilies.find(family => family.holders.some(holder => holder.id === selectedPerson.id))?.students[0]?.account_member_since ?? null,
        } : { kind: 'student', person: selectedPerson }) : {
          kind: 'account-holder',
          account: { id: selectedAccount!.id, name: selectedAccount!.name,
            phone: displayAccountHolders(selectedAccount!.members).find(holder => holder.account_id === selectedAccount!.id)?.phone ?? null,
            email: displayAccountHolders(selectedAccount!.members).find(holder => holder.account_id === selectedAccount!.id)?.email ?? null,
            memberSince: selectedAccount!.members[0]?.account_member_since ?? null },
          students: selectedAccount!.members.filter(member => member.is_student === true || (member.is_student !== false && Boolean(member.student_id))),
        }}
        tenantId={profileTenantId} capabilities={profileCapabilities} simulated={simulated}
        navigationError={navigationError} openingContact={openingContact} onOpenPerson={id => void openProfilePerson(id)}
        onFamilyChanged={() => { if (simulated) return; void fetch(`/api/contacts?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' }).then(async response => {
          if (!response.ok) return
          const rows = await response.json()
          if (!Array.isArray(rows)) return
          setContacts(rows)
          setSelectedContact(current => current ? rows.find((row: Contact) => row.id === current.id) || current : current)
          setSelectedAccount(current => current ? { ...current, members: rows.filter((row: Contact & { linked_account_ids?: string[] }) => row.family_account_id === current.id || row.account_id === current.id || row.linked_account_ids?.includes(current.id)) } : current)
        }).catch(() => { /* Family panel reports persisted changes; next refresh reloads the roster. */ }) }}
        onOpenStudent={person => void openProfilePerson(person.id)}
        accountHolderLink={studentAccount ? studentHolder ? {
          name: `${studentHolder.first_name ?? ''} ${studentHolder.last_name ?? ''}`.trim() || 'Account holder',
          href: `/dashboard/contacts?contact=${encodeURIComponent(studentHolder.id)}`,
          open: () => void openProfilePerson(studentHolder.id),
        } : {
          name: studentAccount.students[0]?.family_name || studentAccount.students[0]?.account_holder_name || 'Account holder',
          href: `/dashboard/contacts?account=${encodeURIComponent(studentAccount.id)}`,
          open: () => openFamilyAccount(studentAccount.id, studentAccount.students),
        } : undefined}
        initialNotesTab={initialNotesTab} startOnNotes={notesDeepLink} onClose={contactHistory.closePanel}
        onUpdated={updated => {
          setContacts(rows => rows.map(row => row.id === updated.id ? updated : row))
          setSelectedContact(current => current?.id === updated.id ? updated : current)
        }}
        onAccountUpdated={account => {
          const refresh = (contact: Contact) => contact.tenant_id === profileTenantId && contact.account_id === account.id ? {
            ...contact, family_name: account.name, account_holder_name: account.name,
            account_holder_phone: account.phone, account_holder_email: account.email,
            account_holders: contact.account_holders?.map(holder => !holder.person_id && holder.is_primary ? {
              ...holder, name: account.name, phone: account.phone, email: account.email,
            } : holder),
          } : contact
          setContacts(rows => rows.map(refresh))
          setSelectedAccount(current => current?.id === account.id ? { ...current, name: account.name, members: current.members.map(refresh) } : current)
        }}
        onNotesUpdated={(id, field, notes) => {
          setContacts(rows => rows.map(row => row.id === id ? { ...row, [field]: notes } : row))
          setSelectedContact(current => current?.id === id ? { ...current, [field]: notes } : current)
        }}
      />}

      {/* Compose slide panel */}
      <SlidePanel isOpen={isComposeOpen} onClose={() => setIsComposeOpen(false)} fullScreen={isMobile} width={PROFILE_PANEL_WIDTH}>
        <SlidePanelHeader
          title={composeChannel === 'email' ? 'Send Email' : singleComposeContact ? `Message to ${singleComposeContact.first_name}` : 'Send SMS'}
          onBack={singleComposeContact ? () => { setIsComposeOpen(false); setSelectedContact(singleComposeContact) } : undefined}
          backLabel="Back to student details"
          onClose={() => {
            setIsComposeOpen(false)
            setSingleComposeContact(null)
          }}
        />
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <ContactBulkComposer key={`${composeChannel}:${singleComposeContact?.id || [...selectedIds].sort().join(',')}`} tenantId={tenantId}
            contactIds={singleComposeContact ? [singleComposeContact.id] : [...selectedIds]} channel={composeChannel}
            onClose={() => { setIsComposeOpen(false); setSingleComposeContact(null) }} />
        </div>
      </SlidePanel>

      <SlidePanel isOpen={showFilters} onClose={() => setShowFilters(false)} fullScreen={isMobile} width="min(100vw, 380px)">
        <SlidePanelHeader title="Filters" onClose={() => setShowFilters(false)} />
        <form onSubmit={event => { event.preventDefault(); setAppliedFilters(filterDraft); setDisplayIds(null); setFilterExplanation(''); setShowFilters(false) }} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: `${spacing.lg} ${spacing['2xl']}` }}>
            <FieldGrid columns={1}>
              <Input label="Name" placeholder="Student or account-holder name" value={filterDraft.name || ''} onChange={event => updateFilterDraft('name', event.target.value)} />
              <Input label="Email" placeholder="Contains email address" value={filterDraft.email || ''} onChange={event => updateFilterDraft('email', event.target.value)} />
              <Select controlSize="compact" label="Last active" hint="Based on the last attended date." value={filterDraft.last_active || ''} onChange={event => updateFilterDraft('last_active', event.target.value)}>
                <option value="">Any time</option>
                <option value="7">Within 7 days</option><option value="30">Within 30 days</option><option value="90">Within 90 days</option>
                <option value="over_90">More than 90 days ago</option><option value="never">No attendance recorded</option>
              </Select>
              <Select controlSize="compact" label="Instructor" value={filterDraft.instructor || ''} onChange={event => updateFilterDraft('instructor', event.target.value)}>
                <option value="">Any instructor</option>{instructors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </Select>
              <MultiSelect label="Lesson" ariaLabel="Lesson" selectAll value={multiValue('lesson')} menuMinWidth={240} options={lessonFilterOptions(lessonOptionSet.lessons)} onChange={next => updateMulti('lesson', next)} />
              <MultiSelect label="Format" ariaLabel="Lesson format" selectAll value={multiValue('service_format')} options={lessonOptionSet.formats.map(option => ({ value: option.value, label: option.label }))} onChange={next => updateMulti('service_format', next)} />
              <MultiSelect label="Level" ariaLabel="Lesson level" selectAll value={multiValue('level')} options={lessonOptionSet.levels.map(value => ({ value, label: value }))} onChange={next => updateMulti('level', next)} />
              <MultiSelect label="Duration" ariaLabel="Lesson duration" selectAll value={multiValue('duration')} options={lessonOptionSet.durations.map(value => ({ value, label: value }))} onChange={next => updateMulti('duration', next)} />
              <MultiSelect label="Services" ariaLabel="Services" selectAll menuMinWidth={260} value={multiValue('client_types')} options={CONTACT_CLIENT_TYPES.map(type => ({ value: type, label: type }))} onChange={next => updateMulti('client_types', next)} />
              <Select controlSize="compact" label="Funding" value={filterDraft.funded || ''} onChange={event => updateFilterDraft('funded', event.target.value)}>
                <option value="">Any</option><option value="yes">Funded</option><option value="no">Not funded</option>
              </Select>
              {followUpsEnabled && <Select controlSize="compact" label="Follow-up" value={filterDraft.follow_up || ''} onChange={event => updateFilterDraft('follow_up', event.target.value)}>
                <option value="">Any follow-up</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option><option value="scheduled">Scheduled</option><option value="none">No follow-up</option>
              </Select>}
            </FieldGrid>
            <label style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xl, ...typography.bodySmall, color: colors.text, cursor: 'pointer' }}>
              <input type="checkbox" checked={filterDraft.active_only === 'true'} onChange={event => updateFilterDraft('active_only', event.target.checked ? 'true' : '')} />
              Show only active students &amp; families
            </label>
          </div>
          <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', padding: spacing.lg, borderTop: `1px solid ${colors.borderLight}`, background: colors.surface }}>
            <Button type="button" variant="secondary" onClick={() => { setFilterDraft({}); setAppliedFilters({}); setDisplayIds(null); setFilterExplanation('') }}>Clear filters</Button>
            <Button type="submit" style={{ marginLeft: 'auto' }}>Apply Filters</Button>
          </div>
        </form>
      </SlidePanel>

      {opportunityStudents && <CreateBandOpportunity tenantId={tenantId} students={opportunityStudents} onClose={() => setOpportunityStudents(null)} />}
      <CSVImporter
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onImportComplete={() => {
          setIsImporterOpen(false)
          const now = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          localStorage.setItem(`pulse_last_sync_${tenantId}`, now)
          localStorage.setItem(`pulse_sync_method_${tenantId}`, 'csv')
          fetch(`/api/contacts?tenant=${tenantId}`).then(r => r.json()).then(data => setContacts(data))
        }}
      />
    </PageContainer>
  )
}
