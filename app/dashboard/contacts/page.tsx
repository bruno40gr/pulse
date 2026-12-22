'use client'

import { lessonFilterOptions, lessonServiceOptions, lessonServicesForContact } from '@/lib/service-types'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { PageContainer } from '@/components/ui/PageContainer'

import { useContext } from 'react'
import { ContactSampleContext, ContactPrototypeContext, ContactNameOpenContext } from '@/components/contacts/ContactPrototypeContext'
import ContactBulkComposer from '@/components/inbox/ContactBulkComposer'
import CreateOpportunity from '@/components/contacts/CreateOpportunity'
import { TableContextActionBar, TableResultCount, TableSearchControl, TableFiltersButton } from '@/components/ui/TableWorkspaceControls'
import { PROFILE_PANEL_WIDTH } from '@/lib/conversation-display'
import { tableRowSelection, type SelectionModifiers } from '@/lib/table-row-selection'

import { ControlButton } from '@/components/ui/ControlButton'
import { CONTACT_CLIENT_TYPES } from '@/lib/contact-client-types'
import { PersonName } from '@/components/ui/PersonName'
import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'
import { getActiveTenantId } from '@/lib/tenant'
import { RefreshCw } from 'lucide-react'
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
import { matchesSearchQuery } from '@/lib/fuzzy-match'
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
  profile_enrollments?: { id: string; status?: string | null; instrument: string | null; service_type?: string | null; instructor_person_id?: string | null; appointment_class_name?: string | null; plan_name: string | null; session_name: string | null; lesson_day: string | null; lesson_time: string | null; level?: string | number | null; duration?: string | number | null; teacher_assignment_needs_review?: boolean; instructor: string | null }[]
  profile_ended_enrollments?: Contact['profile_enrollments']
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

interface SyncStatusResponse {
  last_synced_at?: string | null
}

/** Owner/admin-gated enrollment prototype that owns its own access check. */
const ENROLLMENT_PATH = '/dashboard/enrollment'

const PLACEHOLDER_MESSAGES = [
  "Find students who haven't attended in 3 weeks...",
  'Show me all drum students...',
  'Who are the active piano students?',
  'Find contacts with no email...',
  'Show band students without a band name...',
]


export default function ContactsPage() {
  const { contacts: sampleContacts, onOpen: onOpenSample, onEnroll, onCreateOpportunity, onCreateBand } = useContext(ContactSampleContext)
  const contextOpenContact = useContext(ContactNameOpenContext)
  const onOpenContact = onOpenSample || contextOpenContact
  const prototype = useContext(ContactPrototypeContext)
  const simulated = prototype || Boolean(sampleContacts)
  const followUpsEnabled = sharedFollowUpsEnabled() && !sampleContacts && !prototype
  const tablePreferences = useTablePreferences(CONTACT_TABLE_SCHEMA)
  const [contacts, setContacts] = useState<Contact[]>(sampleContacts || [])
  const [loading, setLoading] = useState(!sampleContacts)
  const [query, setQuery] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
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
  const [placeholderIndex, setPlaceholderIndex] = useState(0)
  const [contactPage, setContactPage] = useState(1)
  const [pageSize, setPageSize] = useState(() => tablePreferences.preferences.pageSize || 100)
  const [contactSort, setContactSort] = useState<DataTableSort<ContactSortKey>>(() => (tablePreferences.preferences.sort as DataTableSort<ContactSortKey>) || { key: 'name', direction: 'asc' })
  const storedSort = tablePreferences.preferences.sort
  useEffect(() => {
    if (storedSort) setContactSort({ key: storedSort.key as ContactSortKey, direction: storedSort.direction })
  }, [storedSort?.key, storedSort?.direction]) // eslint-disable-line react-hooks/exhaustive-deps -- identity comes from the stored values
  const [contactView, setContactView] = useState<ContactListView>('family')
  const [pagedGroups, setPagedGroups] = useState<{ id: string; name: string; parentId: string | null; memberIds: string[] }[] | null>(null)
  const [pagedTotal, setPagedTotal] = useState(0)
  // People held by every matching family, not just the page: the count needs a denominator.
  const [pagedPeopleTotal, setPagedPeopleTotal] = useState(0)
  const [refreshToken, setRefreshToken] = useState(0)
  const [searchActive, setSearchActive] = useState(false)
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
      // The single-contact endpoint carries no holder link, so merging it wholesale wiped
      // the row's family wiring and the holders dropped out of the list behind the panel.
      // Keep what the list already knows unless the payload actually supplies it.
      setContacts(rows => rows.map(row => row.id === id ? { ...row, ...person,
        account_holder_person_id: person.account_holder_person_id ?? row.account_holder_person_id ?? null,
        account_holders: Array.isArray(person.account_holders) && person.account_holders.length
          ? person.account_holders : row.account_holders,
      } : row))
      openFamilyPerson(person)
    } catch (error) {
      if (requestId === navigationRequest.current) setNavigationError(error instanceof Error ? error.message : 'Could not load contact.')
    } finally { if (requestId === navigationRequest.current) setOpeningContact(false) }
  }

  const standardFiltered = contacts.filter(contact => matchesContactFilters(contact, appliedFilters))

  // While paged, the server already applied every filter and the search term, so
  // re-running them here would only risk disagreeing with its total.
  const filteredContacts = pagedGroups ? contacts : displayIds !== null ? contacts.filter(c => displayIds.includes(c.id)) : standardFiltered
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
  // A paged response already carries one row per family, in server order.
  const pagedViewGroups = pagedGroups && contactView === 'family' ? pagedGroups.map(group => {
    const members = group.memberIds.map(id => contacts.find(row => row.id === id)).filter((row): row is Contact => Boolean(row))
    const parent = (group.parentId ? contacts.find(row => row.id === group.parentId) : undefined) ?? members[0]
    return { id: group.id, holder: group.name || null, members, parent, selectionRows: members }
  }) : null
  const viewGroups = pagedViewGroups ?? contactViewGroups(sortedDisplayed, contacts, contactView)
  const pageCount = pagedGroups ? Math.max(1, Math.ceil(pagedTotal / pageSize)) : Math.max(1, Math.ceil(viewGroups.length / pageSize))
  const currentPage = Math.min(contactPage, pageCount)
  const visibleFamilies = pagedGroups ? viewGroups : viewGroups.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  // A page's count read as the whole result is how a paged list looks like lost data.
  // Report the filtered total, and the page only as a position in it.
  const pagedPeople = pagedPeopleTotal || displayed.length
  const resultCount = !pagedGroups
    ? `${displayed.length} ${displayed.length === 1 ? 'contact' : 'contacts'}`
    : contactView === 'family'
      ? pageCount > 1
        ? `${(currentPage - 1) * pageSize + 1}–${(currentPage - 1) * pageSize + pagedGroups.length} of ${pagedTotal} ${pagedTotal === 1 ? 'family' : 'families'}`
        : `${pagedTotal} ${pagedTotal === 1 ? 'family' : 'families'}`
      : `${displayed.length} of ${pagedPeople} ${pagedPeople === 1 ? 'contact' : 'contacts'}${pageCount > 1 ? ` · page ${currentPage} of ${pageCount}` : ''}`
  const selectableContacts = [...new Map(visibleFamilies.flatMap(group => group.selectionRows).map(contact => [contact.id, contact])).values()]
  const holderPersonIds = new Set(visibleFamilies.flatMap(group => {
    const holder = contactView === 'family' ? familyHolderPerson(group.members) : undefined
    return holder ? [holder.id] : []
  }))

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
    if (searchActive) { setLoading(false); return }
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setContacts([])
    setPagedGroups(null)
    setPagedPeopleTotal(0)
    setCapabilities(noContactCapabilities)
    setSearchError('')
    const filterKey = JSON.stringify(appliedFilters)
    const params = new URLSearchParams({
      tenant: tenantId, page: String(contactPage), page_size: String(pageSize),
      sort: contactSort.key === 'name' && contactSort.direction === 'desc' ? 'name_desc' : 'name',
      filters: filterKey,
    })
    const loadFullRoster = async () => {
      const response = await fetch(`/api/contacts?tenant=${tenantId}`, { signal: controller.signal })
      const contactData = await response.json()
      if (!response.ok || !Array.isArray(contactData)) throw new Error(contactData.error || 'Could not load contacts.')
      if (cancelled) return
      setCapabilities(contactCapabilities(response))
      setContacts(contactData as Contact[])
      setPagedGroups(null)
      setPagedPeopleTotal(contactData.length)
    }
    void (async () => {
      try {
        // Only name order is paged; the other columns still need the whole roster to sort.
        if (contactSort.key !== 'name') { await loadFullRoster(); return }
        // One page of families; the whole tenant is never downloaded.
        const response = await fetch(`/api/contacts/families?${params}`, { signal: controller.signal })
        const data = await response.json()
        if (!response.ok || !Array.isArray(data.groups) || !Array.isArray(data.contacts)) throw new Error(data.error || 'Could not load contacts.')
        if (cancelled) return
        setCapabilities(contactCapabilities(response))
        setContacts(data.contacts as Contact[])
        setPagedGroups(data.groups)
        setPagedTotal(Number(data.total) || 0)
        setPagedPeopleTotal(Number(data.people_total) || 0)
      } catch (error) {
        if (cancelled || (error instanceof Error && error.name === 'AbortError')) return
        console.error('[contacts] page load failed, using the full roster', error)
        // Fall back to the full roster rather than leaving an unusable table.
        try {
          await loadFullRoster()
        } catch (fallbackError) {
          if (!cancelled) setSearchError(fallbackError instanceof Error ? fallbackError.message : 'Could not load contacts.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true; controller.abort() }
  }, [tenantId, sampleContacts, contactPage, pageSize, contactSort.key, contactSort.direction, refreshToken, searchActive, JSON.stringify(appliedFilters)]) // eslint-disable-line react-hooks/exhaustive-deps -- applied filters are compared by value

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
        }
      })
      .catch(() => {})
  }, [tenantId, sampleContacts])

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
      setDisplayIds(term ? sampleContacts.filter(contact => matchesSearchQuery(JSON.stringify(contact), term)).map(contact => contact.id) : null)
      return
    }
    const term = query.trim()
    setSelectedIds(new Set())
    setDisplayIds(null)
    setSearchError('')
    setContactPage(1)
    if (!term) { setSearchActive(false); setRefreshToken(token => token + 1); return }
    setSearchActive(true)
    setAiLoading(true)
    try {
      // The filter on screen applies to a search too. With "Show only active students
      // & families" on, an inactive family must not come back from a name search;
      // turning the filter off is what finds one.
      const searchFilters: Record<string, string> = { ...appliedFilters }
      const params = new URLSearchParams({ tenant: tenantId, page: '1', page_size: '100', query: term,
        sort: contactSort.key === 'name' && contactSort.direction === 'desc' ? 'name_desc' : 'name',
        filters: JSON.stringify(searchFilters) })
      const response = await fetch(`/api/contacts/families?${params}`, { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok || !Array.isArray(data.groups) || !Array.isArray(data.contacts)) {
        throw new Error(data.error || 'Search could not be completed.')
      }
      if (Number(data.total) > 0 || term.split(/\s+/).filter(Boolean).length < 2) {
        setContacts(data.contacts as Contact[])
        setPagedGroups(data.groups)
        setPagedTotal(Number(data.total) || 0)
        setPagedPeopleTotal(Number(data.people_total) || 0)
        return
      }
      // Zero results, and the assistant is what answers that. But first find out why it
      // is zero: if the same name matches people once the filter is dropped, the filter
      // is what hid them, and "none" is the true answer — asking the assistant would
      // spend its wait to hand back a family the person just filtered out.
      if (Object.keys(searchFilters).length) {
        const withoutFilters = new URLSearchParams({ tenant: tenantId, page: '1', page_size: '1', query: term,
          sort: 'name', filters: '{}' })
        const unfiltered = await fetch(`/api/contacts/families?${withoutFilters}`, { cache: 'no-store' })
        const unfilteredBody = unfiltered.ok ? await unfiltered.json() : null
        if (Number(unfilteredBody?.total) > 0) {
          setContacts([])
          setPagedGroups([])
          setPagedTotal(0)
          setPagedPeopleTotal(0)
          return
        }
      }
      // A phrase the index reads as a single person: ask the assistant, then load
      // the families of the people it names.
      const res = await fetch('/api/ai-filter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, tenant: tenantId }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || 'Search could not be completed.')
      if (!Array.isArray(body.contact_ids)) throw new Error('Search returned an invalid response.')
      const ids: string[] = [...new Set(body.contact_ids as string[])].slice(0, 200)
      if (!ids.length) {
        setContacts([])
        setPagedGroups([])
        setPagedTotal(0)
        setPagedPeopleTotal(0)
        return
      }
      const rowsResponse = await fetch(`/api/contacts?tenant=${encodeURIComponent(tenantId)}&ids=${ids.map(encodeURIComponent).join(',')}`)
      const loaded = rowsResponse.ok ? await rowsResponse.json() : null
      // The assistant answers a question; it does not overrule a filter. Keep only the
      // rows the table itself would show, or an inactive family comes back after the
      // wait the person was told nothing about.
      const rows = (Array.isArray(loaded) ? loaded as Contact[] : [])
        .filter(row => matchesContactFilters(row, searchFilters))
      setContacts(rows)
      setPagedGroups(null)
      setPagedTotal(rows.length)
      setPagedPeopleTotal(Array.isArray(rows) ? rows.length : 0)
    } catch (e) {
      console.error(e)
      setSearchError(e instanceof Error ? e.message : 'Search could not be completed.')
    } finally {
      setAiLoading(false)
      setLoading(false)
    }
  }

  const clearSearch = () => {
    setQuery('')
    setDisplayIds(null)
    setSearchError('')
    setSelectedIds(new Set())
    setAppliedFilters({})
    setContactPage(1)
    setSearchActive(false)
    setRefreshToken(token => token + 1)
  }

  // A family edit changes a handful of people, never the whole roster.
  const refreshFamily = async () => {
    if (simulated) return
    const account = selectedAccount?.id || studentAccount?.id
    let ids: string[] = [...new Set(profileFamilies.flatMap(family => [...family.students, ...family.holders]).map(person => person.id))]
    if (account) {
      const directory = await fetch(`/api/contacts/family?tenant=${encodeURIComponent(tenantId)}&account=${encodeURIComponent(account)}`, { cache: 'no-store' })
        .then(response => response.ok ? response.json() : null).catch(() => null)
      const members: string[] = Array.isArray(directory?.members) ? directory.members.map((member: { id: string }) => member.id) : []
      const holders: string[] = Array.isArray(directory?.managers) ? directory.managers.map((manager: { person_id?: string }) => manager.person_id || '').filter(Boolean) : []
      ids = [...new Set([...ids, ...members, ...holders])]
    }
    if (!ids.length) return
    const refreshed = await fetch(`/api/contacts?tenant=${encodeURIComponent(tenantId)}&ids=${ids.map(encodeURIComponent).join(',')}`, { cache: 'no-store' })
      .then(response => response.ok ? response.json() : null).catch(() => null)
    if (!Array.isArray(refreshed)) return
    const rows = refreshed as Contact[]
    setContacts(current => [...current.map(row => rows.find(updated => updated.id === row.id) || row),
      ...rows.filter(updated => !current.some(row => row.id === updated.id))])
    setSelectedContact(current => current ? rows.find(updated => updated.id === current.id) || current : current)
    setSelectedAccount(current => current ? { ...current, members: rows.filter(updated => updated.family_account_id === current.id
      || updated.account_id === current.id || updated.linked_account_ids?.includes(current.id)) } : current)
    // A deleted person may have held a family row, so re-read the current page.
    setRefreshToken(token => token + 1)
  }

  const handleRowClick = (contact: Contact, index: number, event: SelectionModifiers) => {
    setSelectedIds(current => tableRowSelection(current, sortedDisplayed.map(row => row.id), contact.id, lastSelectedIndex, event))
    if (!event.shiftKey) setLastSelectedIndex(index)
  }

  const handleNameClick = async (contact: Contact, e: React.MouseEvent) => {
    e.stopPropagation()
    if (onOpenContact?.(contact.id)) return
    openFamilyPerson(contact)
    if (!simulated) void openProfilePerson(contact.id)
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
  const contactServiceNames = (contact: Contact) => [...new Set([
    ...(contact.profile_enrollments || []).map(enrollment => enrollment.instrument || enrollment.appointment_class_name || enrollment.session_name || enrollment.plan_name || enrollment.service_type),
    ...(contact.active_students || []).map(student => student.instrument || student.service_type),
  ].filter((value): value is string => Boolean(value)))]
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
      // The name is what this table is for: give it half again the width it had
      // (204px rendered) rather than letting the smaller columns crowd it.
      width: 'minmax(300px, 1.8fr)',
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
        const phone = contact.phone
        return (
          <div style={{ color: colors.tableSecondary, minWidth: 0 }}>
            {phone ? (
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
      id: 'service',
      header: 'Service',
      width: 'minmax(150px, 0.9fr)',
      render: (contact) => {
        const services = contactServiceNames(contact)
        if (!services.length) return null
        return <span title={services.join(' · ')} style={{ color: colors.tableSecondary, overflowWrap: 'anywhere' }}>{services.slice(0, 2).join(' · ')}{services.length > 2 ? ` +${services.length - 2}` : ''}</span>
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
      <PageHeader title="Members" singleLine reserveBreadcrumbSpace={!isMobile} density={isMobile ? 'compact' : 'default'} right={<div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {!isMobile && !loading && (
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
            {!isMobile && <Button variant="secondary" size="toolbar" disabled={Boolean(sampleContacts)} onClick={() => setIsImporterOpen(true)}>Import Contacts</Button>}
            {/* Navigation, not an action: the anchor keeps middle-click and open-in-new-tab working. */}
            <Link aria-disabled={Boolean(sampleContacts) && !onEnroll} onClick={event => { if (sampleContacts) { event.preventDefault(); onEnroll?.([]) } }} href={sampleContacts ? "#" : ENROLLMENT_PATH} style={{ ...buttonVariantStyles.primary, ...buttonSizeStyles.toolbar, borderRadius: radius.sm, fontFamily: typography.fontSans, fontWeight: typography.weightMedium, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', boxSizing: 'border-box', whiteSpace: 'nowrap' }}>Enroll new student</Link>
          </div>} />

      {/* Roster age lives on the sync button: contact details come only from the
          contact import, while subscriptions and attendance arrive twice a day. */}



      {/* Search bar + Filters row */}


      {searchError && (
        <div style={{ marginBottom: spacing.md, padding: `${spacing.sm} ${spacing.md}`, border: `1px solid ${colors.error}`, borderRadius: radius.md, color: colors.error, background: colors.surface, fontSize: typography.sizeSm }}>
          {searchError}
        </div>
      )}

      {/* Contact table */}
      {(
        <FamilyListTable
          key={contactView}
          renderPersonRole={contact => <><ContactRelationshipBadges contact={contact} />{contact.staff_id && <Badge size="sm" variant="info">Instructor</Badge>}</>}
          preferencesLabel="Table preferences"
          contextualToolbarPlacement="below"
          contextualToolbar={selectedIds.size > 0 && (!sampleContacts || onEnroll || onCreateOpportunity || onCreateBand) ? <TableContextActionBar selectedCount={selectedCount} resultLabel={resultCount} onClear={clearSelection} actions={sampleContacts ? [
            ...(onEnroll ? [{ id: 'enroll', label: 'Enroll', onClick: () => onEnroll([...selectedIds]) }] : []),
            ...(onCreateOpportunity ? [{ id: 'opportunity', label: 'Create opportunity', onClick: () => onCreateOpportunity([...selectedIds]) }] : []),
            ...(onCreateBand ? [{ id: 'band', label: 'Create band', onClick: () => onCreateBand([...selectedIds]) }] : []),
          ] : [
            ...[{ id: 'opportunity', label: 'Create opportunity', onClick: () => setOpportunityStudents(contacts.filter(contact => selectedIds.has(contact.id) && contact.is_student === true).map(contact => ({ id: contact.id, name: `${contact.first_name} ${contact.last_name}`.trim() }))), disabledReason: contacts.filter(contact => selectedIds.has(contact.id) && contact.is_student === true).length !== selectedIds.size ? 'Select students individually in the Students view.' : undefined }],
            { id: 'sms', label: 'Text', onClick: () => openComposePanel('sms') },
            { id: 'email', label: 'Email', onClick: () => openComposePanel('email') },
          ]} /> : undefined}
          beforeTable={loading || aiLoading ? undefined : <TableResultCount>{resultCount}</TableResultCount>}
          preferenceState={tablePreferences}
          preferenceSchema={CONTACT_TABLE_SCHEMA}
          displayToolbar={<TablePersonViewToggle variant="segmented" ariaLabel="Contact view" value={contactView} onChange={view => {
          setContactPage(1)
          setSelectedIds(current => mapContactViewSelection(contacts, current, contactView, view))
          setContactView(view)
          setLastSelectedIndex(-1)
        }} />}
          search={<TableSearchControl label="Search contacts" placeholder={PLACEHOLDER_MESSAGES[placeholderIndex]} value={query} onChange={setQuery} onSearch={handleSearch} onClear={clearSearch} busy={aiLoading} />}
          filters={<TableFiltersButton count={appliedFilterCount} onClick={() => { setFilterDraft({ ...appliedFilters }); setShowFilters(true) }} onClear={() => { setFilterDraft({}); setAppliedFilters({}); setDisplayIds(null) }} />}
          groups={visibleFamilies.map(group => {
            const holderPerson = group.parent
            // The account holder is the one role a family row must not leave to inference.
            const holderBadge = <Badge size="sm" variant="neutral">Account holder</Badge>
            const holders = displayAccountHolders(group.members)
            const headerHolder = holderPerson ? holders.find(holder => holder.person_id === holderPerson.id || holder.display_person_id === holderPerson.id) : familyHeaderHolder(group.id, holders)
            const summaryHolders = holders.filter(holder => !holder.person_id && !holder.display_person_id && holder.id !== headerHolder?.id)
            // A co-holder who exists as a person is a member of this family too: without
            // this they were only visible when the account carried a name and no person,
            // so a second adult saved against the account never appeared at all.
            const memberIds = new Set(group.members.map(member => member.id))
            const coHolderRows = holders.filter(holder => holder.person_id && holder.person_id !== holderPerson?.id
              && holder.id !== headerHolder?.id && !memberIds.has(holder.person_id))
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
              members: contactView === 'family' && (group.holder || group.members.some(member => member.id !== holderPerson?.id)) ? [...coHolderRows.map(holder => ({
                id: `holder:${holder.id}`, name: holder.name || 'Account holder', isAccountHolder: true, badge: holderBadge,
                summaryCells: { phone: formatPhoneNumber(holder.phone) || '', email: holder.email || '' },
              })), ...summaryHolders.map(holder => ({
                id: holder.id, name: holder.name || 'Account holder', isAccountHolder: true, badge: holderBadge,
                summaryCells: { phone: formatPhoneNumber(holder.phone) || '', email: holder.email || '' },
              })), ...group.members.filter(contact => contact.id !== holderPerson?.id).map(contact => {
                // Said out loud, because the panel said it and the list did not.
                const isAccountHolder = group.members.some(member => member.tenant_id === contact.tenant_id
                  && (member.account_holder_person_id === contact.id || member.account_holders?.some(holder => holder.person_id === contact.id || holder.display_person_id === contact.id)))
                return {
                id: contact.id, row: contact, name: `${contact.first_name} ${contact.last_name}`.trim(),
                isAccountHolder, badge: isAccountHolder ? holderBadge : undefined,
                }
              })].sort((left, right) => Number(right.isAccountHolder) - Number(left.isAccountHolder)) : [],
            }
          })}
          nameColumn="name"
          onOpenMember={member => { if (onOpenContact?.(member.id)) return; openFamilyPerson(member); if (!simulated) void openProfilePerson(member.id) }}
          onOpenGroup={group => {
            if (group.parent && onOpenContact?.(group.parent.id)) return
            if (group.parent) {
              openFamilyPerson(group.parent)
              if (!simulated) void openProfilePerson(group.parent.id)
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
          columns={['name', 'phone', 'email', 'service', 'funded', 'instructor', 'followUp', 'followUpNote', 'students'].flatMap(id => contactColumns.filter(column => column.id === id))}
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
          emptyContent="No contacts found"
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
        onFamilyChanged={() => void refreshFamily()}
        onContactDeleted={id => { setContacts(rows => rows.filter(row => row.id !== id)); setSelectedContact(null); setSelectedAccount(null) }}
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
        <form onSubmit={event => { event.preventDefault(); setAppliedFilters(filterDraft); setDisplayIds(null); setShowFilters(false) }} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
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
              <Input label="Age from" type="number" min="0" max="120" inputMode="numeric" value={filterDraft.age_min || ''} onChange={event => updateFilterDraft('age_min', event.target.value)} />
              <Input label="Age to" type="number" min="0" max="120" inputMode="numeric" value={filterDraft.age_max || ''} onChange={event => updateFilterDraft('age_max', event.target.value)} />
            </FieldGrid>
            <label style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xl, ...typography.bodySmall, color: colors.text, cursor: 'pointer' }}>
              <input type="checkbox" checked={filterDraft.active_only === 'true'} onChange={event => updateFilterDraft('active_only', event.target.checked ? 'true' : '')} />
              Show only active students &amp; families
            </label>
          </div>
          <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', padding: spacing.lg, borderTop: `1px solid ${colors.borderLight}`, background: colors.surface }}>
            <Button type="button" variant="secondary" onClick={() => { setFilterDraft({}); setAppliedFilters({}); setDisplayIds(null) }}>Clear filters</Button>
            <Button type="submit" style={{ marginLeft: 'auto' }}>Apply Filters</Button>
          </div>
        </form>
      </SlidePanel>

      {opportunityStudents && <CreateOpportunity tenantId={tenantId} students={opportunityStudents} onClose={() => setOpportunityStudents(null)} />}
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
