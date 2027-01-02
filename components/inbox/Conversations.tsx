'use client'
import { ContactProfileLink } from '@/components/ui/ContactProfileLink'

import { FilePenLine, Pencil } from 'lucide-react'
import { Disclosure } from '@/components/ui/Disclosure'

import { formatContactTiming } from '@/lib/contact-timing'
import { ArrowDownLeft, ArrowUpRight, Mail, Users } from 'lucide-react'
import { conversationSignatureHtml, type ConversationSignature } from '@/lib/conversation-signature'
import { readComposeDraft, readSmsDrafts, writeSmsDrafts, type StoredComposeDraft } from '@/lib/inbox-drafts'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, Input, PageContainer, PageHeader, SectionTitle, Avatar, Notice, SurfacePanel, Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui'
import MessageActions from '@/components/inbox/MessageActions'
import { Select } from '@/components/ui/Select'
import type { OrganisationSender } from '@/lib/organisation-email-policy'
import { sanitizePrototypeHtml } from '@/lib/conversations-prototype-html'
import { useIdentity } from '@/components/layout/IdentityProvider'
import { useWorkspaceHistory } from '@/lib/useWorkspaceHistory'
import { BackControl } from '@/components/ui/BackControl'
import { ControlButton } from '@/components/ui/ControlButton'
import { RichDataTable } from '@/components/ui/RichDataTable'
import { broadcastLabel, broadcastLastActivity, broadcastMetaMeta, broadcastQuote, broadcastRowId, broadcastsUnavailable, isBroadcastConversationWithinWindow } from '@/lib/conversation-broadcast-view'
import type { SmsBroadcast } from '@/lib/inbox-broadcasts'
import { useTablePreferences } from '@/components/ui/TableDisplayControls'
import { CONVERSATION_TABLE_SCHEMA } from '@/lib/conversation-table-preferences'
import { PersonName } from '@/components/ui/PersonName'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { EmptyState } from '@/components/ui/EmptyState'
import PrototypeEmailComposer, { type PrototypeEmailDraft } from '@/components/inbox/PrototypeEmailComposer'
import PrototypeSmsConversation from '@/components/inbox/PrototypeSmsConversation'
import { colors, spacing, typography } from '@/lib/tokens'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { groupPrototypeContacts, type PrototypeChannel, type PrototypeMessage } from '@/lib/conversations-prototype'
import { getActiveTenantId } from '@/lib/tenant'
import { useSearchParams } from 'next/navigation'
import { directSmsPerson, smsHistoryOwner, directDraftId } from '@/lib/direct-sms'
import { smsDestination } from '@/lib/communication-recipients'
import { mergeConversationThreads, personThread, type ConversationPerson, type LiveThread, type Mailbox } from '@/lib/conversations-live'
import ConversationProfilePanel from '@/components/inbox/ConversationProfilePanel'
import ComposePanel from '@/components/campaigns/ComposePanel'
import SmsRecipientPicker from '@/components/inbox/ConversationSmsRecipientPicker'
import PrototypeNewMessage from '@/components/inbox/PrototypeNewMessage'
import BroadcastSmsWorkspace from '@/components/inbox/BroadcastSmsWorkspace'
import { initialMockTemplates, type MockEmailRecipients, type MockTemplate } from '@/lib/prototype-messaging'
import { prototypeHtmlText, prototypePreviewDocument } from '@/lib/conversations-prototype-html'
import { resolveConversationRecipient } from '@/lib/conversation-links'
import { createConversationEmailPreview } from '@/lib/conversations-email-preview'
import { compareConversations, conversationAttention, CONVERSATIONS_HOME_EVENT, filterConversationChannels, lastContactTimestamp, newestEmail, type ConversationFilter, type ConversationSort } from '@/lib/conversation-display'
import { ProfilePanelSkeleton } from '@/components/ui/ProfilePanelSkeleton'
import { CommunicationsSkeleton } from './CommunicationsSkeleton'
import type { ConversationChannel } from '@/lib/conversation-links'
import { useConversationDates } from '@/lib/useConversationDates'
import { localEmailBounds, localMessageDay, emailDateRange, isInboxEmailContact } from '@/lib/conversation-email-range'
import { loadConversationEmailPages } from '@/lib/conversation-email-pages'
import { mergeEmailPages } from '@/lib/conversation-email-merge'
import { startStoredEmailRefresh } from '@/lib/conversation-email-refresh'
import { conversationEmailStatus } from '@/lib/conversation-email-status'
import { formatCommunicationTimestamp } from '@/lib/communication-time'
import { startVisiblePolling } from '@/lib/visible-polling'

const draftPreview = (text: string) => { const compact = text.replace(/\s+/g, ' ').trim(); return compact.length > 200 ? `${compact.slice(0, 200).trimEnd()}…` : compact }

const meta: CSSProperties = { ...typography.bodySmall, color: colors.textSecondary }
const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: spacing.lg, flexWrap: 'wrap' }
const pane: CSSProperties = { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }

type ConversationLocation = {
  view: 'contacts' | 'contact' | 'compose' | 'sms-compose' | 'broadcast'
  contactId: string
  channel: PrototypeChannel
  activeId: string
  directDraft?: string
  screen: 'list' | 'reader'
  /** Set when a recipient was opened from a broadcast, so Back can name its destination. */
  fromBroadcastId?: string
  /** The recipient thread open inside a bulk send. */
  recipientId?: string
}
const initialLocation: ConversationLocation = { view: 'contacts', contactId: '', channel: 'sms', activeId: '', screen: 'list' }

async function requestJson(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...options })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed. Please try again.'), { retryable: data.retryable === true })
  return data
}

type SmsInboxThread = {
  thread_key: string; contact_id: string | null; other_phone: string; display_name: string; student_name: string; client_status: string
  profile_type: 'contact' | 'lead' | null; profile_id: string | null; profile_intake_type: string | null; has_unread: boolean
  messages: { id: string; body: string; direction: 'inbound' | 'outbound'; status: string; created_at: string; campaign_id: string | null }[]
}

function EmailBody({ message }: { message: PrototypeMessage }) {
  if (message.html) return <iframe title={`Email content ${message.id}`} sandbox="" referrerPolicy="no-referrer" srcDoc={prototypePreviewDocument(message.html)} style={{ width: '100%', height: 450, border: 0 }} />
  return <div style={{ ...typography.body, lineHeight: 1.85, overflowWrap: 'anywhere' }}>
    {message.body.split('\n\n').map((paragraph, index) => <p key={index} style={{ margin: `${spacing.xl} 0`, whiteSpace: 'pre-line' }}>{paragraph}</p>)}

  </div>
}

function EmailDirection({ direction }: { direction: 'inbound' | 'outbound' }) {
  return <span role="img" aria-label={direction === 'outbound' ? 'Outbound email' : 'Inbound email'} title={direction === 'outbound' ? 'Outbound email' : 'Inbound email'} style={{ color: direction === 'outbound' ? colors.tealDark : colors.textSecondary, fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{direction === 'outbound' ? '↗' : '↙'}</span>
}

export default function Conversations({ emailPreview: previewEnabled = false, embedded }: { emailPreview?: boolean; embedded?: { recipient: string; channel: ConversationChannel; onClose: () => void; onSent?: () => void } }) {
  const [emailPreview, setEmailPreview] = useState(previewEnabled)
  const { identity } = useIdentity()
  const memberName = identity?.fullName?.trim() || 'Organisation'
  const [organisationSenders, setOrganisationSenders] = useState<OrganisationSender[]>([])
  const [senderId, setSenderId] = useState('')
  const authorisedSender = organisationSenders.find(sender => sender.email === senderId) || organisationSenders[0]
  const senderName = authorisedSender?.name || memberName
  const [signature, setSignature] = useState<ConversationSignature | null>(null)
  const [signatureError, setSignatureError] = useState('')
  const [sendersLoaded, setSendersLoaded] = useState(false)
  const [signatureLoaded, setSignatureLoaded] = useState(false)
  const [templatesLoaded, setTemplatesLoaded] = useState(false)
  const [emailSummaries, setEmailSummaries] = useState<LiveThread[]>([])
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [emailSyncState, setEmailSyncState] = useState('')
  const [emailSyncing, setEmailSyncing] = useState(false)
  const refreshEmailSummaries = useRef<(() => Promise<void>) | null>(null)
  const [summaryError, setSummaryError] = useState('')
  const [readEmailIds, setReadEmailIds] = useState<Set<string>>(() => new Set())
  const [threads, setThreads] = useState<LiveThread[]>([])
  const [people, setPeople] = useState<ConversationPerson[]>([])
  const [broadcasts, setBroadcasts] = useState<SmsBroadcast[]>([])
  const [broadcastsLoading, setBroadcastsLoading] = useState(false)
  const [broadcastsError, setBroadcastsError] = useState('')
  const [broadcastRefresh, setBroadcastRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [sendError, setSendError] = useState('')
  const [sending, setSending] = useState(false)
  const sendLock = useRef(false)
  const [mailboxes, setMailboxes] = useState<(Mailbox & { canSend: boolean })[]>([])
  const [mailboxId, setMailboxId] = useState('')
  const [mailboxesLoaded, setMailboxesLoaded] = useState(false)
  const [emailLoading, setEmailLoading] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [loadedEmailPeople, setLoadedEmailPeople] = useState<string[]>([])
  const [profile, setProfile] = useState<ConversationPerson | null>(null)
  const [tenantId, setTenantId] = useState('')
  const searchParams = useSearchParams()
  const campaignId = embedded ? null : searchParams.get('campaign')
  const broadcastId = embedded ? null : searchParams.get('broadcast')
  // Both deep links filter the inbox to the same send; `broadcast` also opens the
  // detail when the send has more than one recipient.
  const inboxCampaignId = campaignId || broadcastId
  const requestedRecipient = embedded?.recipient || searchParams.get('recipient')
  const requestedChannel = embedded?.channel || searchParams.get('channel')
  const requestedTenant = embedded ? null : searchParams.get('tenant')
  const requestedCompose = embedded ? '1' : searchParams.get('compose')
  const handledComposeLink = useRef('')
  const handledBroadcastLink = useRef('')
  const [composeLinkError, setComposeLinkError] = useState('')
  useEffect(() => { setTenantId(getActiveTenantId()) }, [])
  const mailbox = mailboxes.find(item => item.id === mailboxId)
  const previewHistory = emailPreview && mailboxesLoaded && !mailboxes.length
  const senderEmail = authorisedSender?.email || mailbox?.email || (emailPreview ? 'preview@example.com' : '')
  const signatureHtml = signature?.personal ? conversationSignatureHtml(signature, memberName) : authorisedSender?.signatureHtml ? sanitizePrototypeHtml(authorisedSender.signatureHtml) : signature ? conversationSignatureHtml({ ...signature, name: senderName }, senderName) : ''
  const canComposeEmail = emailPreview || (!!mailbox?.canSend && !!authorisedSender)
  // Say why email cannot be sent instead of leaving a disabled Send button.
  const emailBlockedReason = emailPreview || !mailboxesLoaded || canComposeEmail ? ''
    : !mailbox ? 'Choose a mailbox to send from.'
      : !organisationSenders.length ? 'No organisation email sender is available. Reconnect the shared academy mailbox in Settings.'
        : 'This mailbox can only read email. Choose the shared academy mailbox, which is authorised to send.'
  const fromControl = <Select aria-label="Send email from" disabled={sending || !organisationSenders.length} value={authorisedSender?.email || ''} onChange={event => setSenderId(event.target.value)}>{!authorisedSender && <option value="">{organisationSenders.length ? 'Select a sender' : 'Set up organisation email in Settings'}</option>}{organisationSenders.map(sender => <option key={sender.email} value={sender.email}>{sender.mine ? 'Me — ' : ''}{sender.name} — {sender.email}</option>)}</Select>

  const [location, setLocation] = useState<ConversationLocation>(initialLocation)
  // The detail is a workspace state, not a modal: a recipient opened from here
  // pushes another history entry, so Back returns to this message.
  const openBroadcast = location.view === 'broadcast'
    ? broadcasts.find(broadcast => broadcast.campaignId === location.activeId) ?? null
    : null
  const [emailDrafts, setEmailDrafts] = useState<Record<string, PrototypeEmailDraft>>({})
  const [smsDrafts, setSmsDrafts] = useState<Record<string, string>>({})
  const [discardOpen, setDiscardOpen] = useState(false)
  const [leaveSmsOpen, setLeaveSmsOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [newSms, setNewSms] = useState<{ id: string; ids: string[]; body: string } | null>(null)
  const [editingSmsRecipients, setEditingSmsRecipients] = useState(false)
  const [smsRecipientQuery, setSmsRecipientQuery] = useState('')
  const [newMessageChannel, setNewMessageChannel] = useState<'sms' | 'email'>('sms')
  const [newMessageOpen, setNewMessageOpen] = useState(false)
  const [templates, setTemplates] = useState<MockTemplate[]>(() => initialMockTemplates().filter(template => template.channel === 'sms'))
  const [templateError, setTemplateError] = useState('')
  const [search, setSearch] = useState('')
  // A link that names a channel opens that channel. WhatsApp-era: the sidebar's SMS and
  // Emails entries pointed at ?channel=… and landed on All, so the submenu did nothing.
  const [channelFilter, setChannelFilter] = useState<ConversationFilter>(() =>
    requestedChannel === 'sms' || requestedChannel === 'email' ? requestedChannel : 'all')
  // Clicking SMS or Emails while the inbox is already open changes the query, not the
  // component, so the filter follows the link rather than only the first mount.
  useEffect(() => {
    if (requestedChannel === 'sms' || requestedChannel === 'email') setChannelFilter(requestedChannel)
  }, [requestedChannel])
  const { fields: dateFields, dateFrom, dateTo, changeDate, resetDates } = useConversationDates()
  const tablePreferences = useTablePreferences(CONVERSATION_TABLE_SCHEMA)
  const [sort, setSort] = useState<ConversationSort>(() => (tablePreferences.preferences.sort?.key as ConversationSort) || 'time')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(() => tablePreferences.preferences.sort?.direction || 'desc')
  const storedSort = tablePreferences.preferences.sort
  useEffect(() => {
    if (!storedSort) return
    setSort(storedSort.key as ConversationSort)
    setSortDirection(storedSort.direction)
  }, [storedSort?.key, storedSort?.direction]) // eslint-disable-line react-hooks/exhaustive-deps -- identity comes from the stored values
  const workspace = useRef<HTMLDivElement>(null)
  const [workspaceHeight, setWorkspaceHeight] = useState<number>()
  const remembered = useRef<Record<string, ConversationLocation>>({})
  const draftSequence = useRef(0)
  const heading = useRef<HTMLDivElement>(null)
  const reader = useRef<HTMLElement>(null)
  const replyEditor = useRef<HTMLDivElement>(null)
  const mobile = useMediaQuery('(max-width: 760px)')
  const wide = useMediaQuery('(min-width: 1000px)')
  const desktop = wide && !embedded
  const history = useWorkspaceHistory(initialLocation, next => {
    if (next.view === 'contact' || next.view === 'compose') remembered.current[next.contactId] = { ...next, view: 'contact' }
    setDiscardOpen(false)
    setLeaveSmsOpen(false)
    setEditingSmsRecipients(false)
    setLocation(next)
  }, !embedded)

  // Drafts survive a reload or a trip to another screen. They stay in this browser: no send,
  // no server write, and a corrupt value degrades to "no drafts" rather than a broken inbox.
  const draftStorage = typeof window === 'undefined' ? null : window.localStorage
  const [restoredDraftTenant, setRestoredDraftTenant] = useState('')
  useEffect(() => {
    if (embedded || !tenantId) return
    const stored = readSmsDrafts(draftStorage, tenantId)
    setSmsDrafts(stored)
    setNewSms(readComposeDraft(draftStorage, tenantId))
    setRestoredDraftTenant(tenantId)
  }, [draftStorage, embedded, tenantId])
  useEffect(() => {
    if (embedded || !tenantId || restoredDraftTenant !== tenantId) return
    // Written on a short delay so typing does not touch storage on every keystroke.
    const timer = setTimeout(() => {
      writeSmsDrafts(draftStorage, tenantId, smsDrafts, newSms as StoredComposeDraft | null)
    }, 400)
    return () => clearTimeout(timer)
  }, [draftStorage, embedded, tenantId, restoredDraftTenant, smsDrafts, newSms])
  const smsPoller = useRef<ReturnType<typeof startVisiblePolling> | null>(null)
  const refreshSms = useCallback(() => { smsPoller.current?.refresh() }, [])
  const loadSms = useCallback(async (signal: AbortSignal) => {
    if (!tenantId) return
    const [directory, inbox] = await Promise.all([
      requestJson(`/api/conversations?tenant=${tenantId}`, { signal }),
      requestJson(`/api/inbox?tenant=${tenantId}${inboxCampaignId ? `&campaign_id=${encodeURIComponent(inboxCampaignId)}` : ''}`, { signal }),
    ])
    if (signal.aborted) return
    const nextPeople: ConversationPerson[] = directory.people
    const smsThreads: LiveThread[] = (inbox as SmsInboxThread[]).map(thread => {
      let person = nextPeople.find(person => person.profileId && person.profileId === thread.profile_id && person.profileType === thread.profile_type)
      // A thread that does not match the directory by profile id used to become a second
      // person: the same human appeared once from the roster (no number) and once from the
      // thread (with one), which is what made recipients look duplicated. The SMS contact
      // id is the same identity, so join on it before inventing a row.
      if (!person && thread.contact_id) person = nextPeople.find(person => person.smsContactId === thread.contact_id)
      person = smsHistoryOwner(directory.people, person, thread.other_phone)
      if (person && !person.phone && thread.other_phone) person.phone = thread.other_phone
      if (person && !person.smsPicker?.directAdult && thread.display_name && thread.display_name !== thread.student_name) {
        person.name = thread.display_name
        person.student = thread.student_name || person.student
      }
      if (!person) {
        person = { id: `phone:${thread.thread_key}`, name: thread.display_name || thread.other_phone, phone: thread.other_phone, email: '', student: thread.student_name || '', stage: thread.client_status || '', profileType: thread.profile_type, profileId: thread.profile_id, intakeType: thread.profile_intake_type || undefined, smsContactId: thread.contact_id }
        nextPeople.push(person)
      }
      return { ...personThread(directSmsPerson(person) || person), id: `sms:${thread.thread_key}`, phone: thread.other_phone, unread: thread.has_unread,
        messages: thread.messages.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)).map(message => ({
          id: message.id, channel: 'sms', direction: message.direction, body: message.body || '', timestamp: message.created_at,
          time: `${formatCommunicationTimestamp(message.created_at)}${message.direction === 'outbound' ? ` · ${message.status}` : ''}`,
          unread: message.direction === 'inbound' && message.status !== 'read', campaignId: message.campaign_id || undefined,
        })) }
    })
    setPeople(nextPeople)
    setThreads(current => [...smsThreads, ...current.filter(thread => thread.channel === 'email')])
    setLoadError('')
  }, [tenantId, inboxCampaignId])
  useEffect(() => {
    if (!tenantId) return
    // A profile composer needs identity once, not a background SMS inbox poller.
    if (embedded) {
      const controller = new AbortController()
      void requestJson(`/api/conversations?tenant=${tenantId}`, { signal: controller.signal })
        .then(directory => { if (!controller.signal.aborted) { setPeople(directory.people); setLoadError('') } })
        .catch(error => { if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : 'Could not load recipient.') })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
      return () => controller.abort()
    }
    let stopped = false
    const poller = startVisiblePolling(async signal => {
      try { await loadSms(signal) }
      catch (error) { if (!stopped) setLoadError(signal.aborted ? 'Conversation refresh timed out. Please retry.' : error instanceof Error ? error.message : 'Could not load conversations.') }
      finally { if (!stopped) setLoading(false) }
    })
    smsPoller.current = poller
    return () => { stopped = true; poller.stop(); smsPoller.current = null }
  }, [loadSms, tenantId, !!embedded]) // eslint-disable-line react-hooks/exhaustive-deps -- embedded identity is fixed for this mounted composer
  useEffect(() => {
    if (embedded) return
    const reset = () => {
      setLocation(initialLocation)
      setProfile(null)
      setNewMessageOpen(false)
      setSearch(''); resetDates()
      remembered.current = {}
      // Remove recipient-compose parameters so another click cannot reopen a draft.
      window.history.replaceState({ ...window.history.state, odeonWorkspace: undefined }, '', window.location.pathname)
      refreshSms()
    }
    window.addEventListener(CONVERSATIONS_HOME_EVENT, reset)
    return () => window.removeEventListener(CONVERSATIONS_HOME_EVENT, reset)
  }, [resetDates, refreshSms, embedded])
  useEffect(() => {
    // Broadcasts load once per tenant, and again on retry. The route answers 404
    // while the feature is switched off, and 403 when the signed-in person cannot
    // see broadcasts. Both are normal states, not an outage: a teacher must never
    // get an error banner for a section they are not allowed to see. Any other
    // failure keeps the last good list and says so.
    if (!tenantId || embedded) return
    let cancelled = false
    setBroadcastsLoading(true)
    setBroadcastsError('')
    void fetch(`/api/inbox/broadcasts?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
      .then(async response => {
        if (broadcastsUnavailable(response.status)) return { broadcasts: [] as SmsBroadcast[] }
        if (!response.ok) throw new Error('Broadcasts could not be loaded.')
        return response.json() as Promise<{ broadcasts?: SmsBroadcast[] }>
      })
      .then(data => { if (!cancelled) { setBroadcasts(data?.broadcasts ?? []); setBroadcastsError('') } })
      .catch(() => { if (!cancelled) setBroadcastsError('Broadcasts could not be loaded. Your messages are unaffected.') })
      .finally(() => { if (!cancelled) setBroadcastsLoading(false) })
    return () => { cancelled = true }
  }, [tenantId, embedded, broadcastRefresh])
  useEffect(() => {
    // A Campaigns reply link lands on the same send, not a copy of it. The URL
    // stays as the deep link, but only the first load opens the detail; closing it
    // returns to the normal Communications list without reopening.
    const targetId = broadcastId || campaignId
    if (!targetId || embedded || broadcastsLoading) return
    if (handledBroadcastLink.current === targetId) return
    const target = broadcasts.find(broadcast => broadcast.campaignId === targetId)
    if (!target) return
    handledBroadcastLink.current = targetId
    history.navigate({ view: 'broadcast', contactId: '', channel: 'sms', activeId: targetId, screen: 'reader' })
  }, [broadcastId, campaignId, broadcasts, broadcastsLoading, embedded, history])
  useEffect(() => {
    const resize = () => {
      if (workspace.current) setWorkspaceHeight(Math.max(360, window.innerHeight - workspace.current.getBoundingClientRect().top - (mobile ? 12 : 28)))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [location.view, loading, mobile, sendError, emailError, openBroadcast])
  useEffect(() => {
    if (!tenantId) return
    let cancelled = false
    void requestJson(`/api/communications/senders?tenant=${tenantId}`).then(data => { if (!cancelled) setOrganisationSenders(data.senders || []) }).catch(() => { if (!cancelled) setOrganisationSenders([]) }).finally(() => { if (!cancelled) setSendersLoaded(true) })
    void requestJson(`/api/conversations/email?tenant=${tenantId}`).then(data => {
      if (cancelled) return
      setMailboxes(data.mailboxes); setMailboxId(current => current || data.mailboxes[0]?.id || ''); setMailboxesLoaded(true)
      if (data.emailPreview === true) setEmailPreview(true)
    }).catch(error => { if (!cancelled) { setEmailError(error.message); setMailboxesLoaded(true) } })
    return () => { cancelled = true }
  }, [tenantId])
  useEffect(() => {
    if (!tenantId) return
    let cancelled = false
    setTemplates(initialMockTemplates().filter(template => template.channel === 'sms'))
    setTemplateError('')
    void requestJson(`/api/conversations/templates?tenant=${encodeURIComponent(tenantId)}`).then(data => {
      if (!Array.isArray(data.templates)) throw new Error('Invalid template response')
      if (!cancelled) setTemplates([...initialMockTemplates().filter(template => template.channel === 'sms'), ...data.templates])
    }).catch(() => { if (!cancelled) setTemplateError('Shared email templates could not be loaded. Refresh to try again.') }).finally(() => { if (!cancelled) setTemplatesLoaded(true) })
    return () => { cancelled = true }
  }, [tenantId])
  useEffect(() => {
    if (!tenantId) return
    let cancelled = false
    void requestJson(`/api/conversations/signature?tenant=${tenantId}`).then(data => {
      if (!cancelled) { setSignature(data); setSignatureError('') }
    }).catch(() => { if (!cancelled) setSignatureError('Company signature could not be loaded. Check company settings before sending.') }).finally(() => { if (!cancelled) setSignatureLoaded(true) })
    return () => { cancelled = true }
  }, [tenantId])
  useEffect(() => {
    setReadEmailIds(new Set())
    if (!tenantId || !mailboxId) return
    try { setReadEmailIds(new Set(JSON.parse(sessionStorage.getItem(`pulse:email-read:${tenantId}:${mailboxId}`) || '[]'))) } catch { /* Optional session storage. */ }
  }, [tenantId, mailboxId])
  useEffect(() => {
    // Load the complete selected range, never unbounded mailbox history.
    if (embedded || !tenantId || !mailboxId || location.view !== 'contacts') return
    let cancelled = false
    let running = false
    let pending = false
    let stored = false
    let lastRefresh = 0
    const controller = new AbortController()
    const refresh = async () => {
      if (cancelled || document.visibilityState === 'hidden') return
      // A sync that finishes while the previous read is still open must still re-read.
      if (running) { pending = true; return }
      running = true
      lastRefresh = Date.now()
      setSummaryLoading(true)
      try {
        let summaries: LiveThread[] = []
        await loadConversationEmailPages<LiveThread>(async cursor => {
          const params = new URLSearchParams({ tenant: tenantId, mailbox: mailboxId, summary: '1', from: dateFrom, to: dateTo, ...localEmailBounds(dateFrom, dateTo) })
          if (cursor) params.set('cursor', cursor)
          const data = await requestJson(`/api/conversations/email?${params}`, { signal: controller.signal })
          stored = !!data.sync
          if (!cancelled) setEmailSyncState(data.sync?.state || '')
          return data
        }, page => {
          summaries = mergeEmailPages(summaries, page)
        }, () => cancelled)
        if (!cancelled) {
          setEmailSummaries([...new Map(summaries.map(thread => [thread.id, thread])).values()])
          setSummaryError('')
        }
      } catch (error) { if (!cancelled) setSummaryError(error instanceof Error ? error.message : 'Email history could not be loaded.') }
      finally {
        running = false
        if (!cancelled) setSummaryLoading(false)
        if (pending && !cancelled) { pending = false; void refresh() }
      }
    }
    refreshEmailSummaries.current = refresh
    void refresh()
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'hidden') return
      if (stored || Date.now() - lastRefresh >= 300000) void refresh()
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)
    return () => {
      cancelled = true
      controller.abort()
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
      refreshEmailSummaries.current = null
    }
  }, [embedded, tenantId, mailboxId, location.view, dateFrom, dateTo])
  const syncEmail = useCallback(async () => {
    if (emailSyncing) return
    setEmailSyncing(true); setSummaryError('')
    try {
      await requestJson(`/api/conversations/email/sync?tenant=${tenantId}`, { method: 'POST' })
      await refreshEmailSummaries.current?.()
    } catch (error) { setSummaryError(error instanceof Error ? error.message : 'Email sync could not start.') }
    finally { setEmailSyncing(false) }
  }, [emailSyncing, tenantId])
  useEffect(() => {
    if (!previewHistory) return
    const sampleThreads = createConversationEmailPreview(people)
    setThreads(current => [...current.filter(thread => !thread.id.startsWith('preview-email:')), ...sampleThreads])
    setLoadedEmailPeople(sampleThreads.map(thread => thread.contactId))
  }, [previewHistory, people])
  const emailRequest = useRef(0)
  const loadEmails = useCallback(async (personId: string, quiet = false) => {
    if (!mailboxId || !personId || !tenantId || !people.some(person => person.id === personId && person.email.trim() && isInboxEmailContact(person))) return
    const request = ++emailRequest.current
    if (!quiet) { setEmailLoading(true); setEmailError('') }
    try {
      let history: LiveThread[] = []
      let stored = false
      await loadConversationEmailPages<LiveThread>(async cursor => {
        const params = new URLSearchParams({ tenant: tenantId, mailbox: mailboxId, person: personId, from: dateFrom, to: dateTo, ...localEmailBounds(dateFrom, dateTo) })
        if (cursor) params.set('cursor', cursor)
        const data = await requestJson(`/api/conversations/email?${params}`)
        stored = !!data.sync
        if (request === emailRequest.current) setEmailSyncState(data.sync?.state || '')
        return data
      }, page => {
        history = mergeEmailPages(history, page)
        setThreads(current => [...current.filter(thread => thread.channel !== 'email' || thread.contactId !== personId || (emailDrafts[thread.id] && !history.some(next => next.id === thread.id))), ...new Map(history.map(thread => [thread.id, thread])).values()])
      }, () => request !== emailRequest.current)
      if (request !== emailRequest.current) return
      // A completed empty response must also remove deleted messages. Keep
      // draft-only threads, and never replace an unsent editor's draft state.
      setThreads(current => [...current.filter(thread => thread.channel !== 'email' || thread.contactId !== personId || (emailDrafts[thread.id] && !history.some(next => next.id === thread.id))), ...history])
      setLoadedEmailPeople(current => [...new Set([...current, personId])])
      setEmailError('')
      return stored
    } catch (error) { if (request === emailRequest.current) setEmailError(error instanceof Error ? error.message : 'Could not load email.') }
    finally { if (request === emailRequest.current) setEmailLoading(false) }
  }, [tenantId, mailboxId, emailDrafts, people, dateFrom, dateTo])
  const loadEmailsRef = useRef(loadEmails)
  useEffect(() => { loadEmailsRef.current = loadEmails }, [loadEmails])
  useEffect(() => {
    // A new message needs sender/recipient data, not a Gmail history request.
    if (!location.contactId || location.view !== 'contact' || location.channel !== 'email') return
    const refresh = startStoredEmailRefresh({
      load: quiet => loadEmailsRef.current(location.contactId, quiet),
      visible: () => document.visibilityState !== 'hidden',
    })
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'hidden') refresh.refresh()
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)
    const requestRef = emailRequest
    return () => {
      refresh.stop()
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
      requestRef.current++
    }
  }, [location.channel, location.contactId, location.view, mailboxId, tenantId, dateFrom, dateTo])
  const pageFocusKey = location.view === 'sms-compose' ? 'sms-compose' : location.view === 'contacts' ? 'contacts' : location.view === 'broadcast' ? 'broadcast' : `${location.contactId}-conversation`
  useEffect(() => { heading.current?.focus() }, [pageFocusKey])
  useEffect(() => {
    if (location.view !== 'compose' || !reader.current || !replyEditor.current) return
    const panel = reader.current
    const editorTop = replyEditor.current.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop
    // Leave a real slice of the preceding message visible, rather than a banner.
    panel.scrollTop = Math.max(0, editorTop - Math.min(96, panel.clientHeight * 0.2))
  }, [location.view, location.activeId])

  const markEmailLocallyRead = (thread: LiveThread): LiveThread => thread.channel === 'email' ? { ...thread, unread: thread.messages.some(message => message.direction === 'inbound' && message.unread && !readEmailIds.has(message.id)), messages: thread.messages.map(message => readEmailIds.has(message.id) ? { ...message, unread: false } : message) } : thread
  const scopeEmail = (thread: LiveThread): LiveThread => {
    if (thread.channel !== 'email' || emailDrafts[thread.id]) return thread
    const person = people.find(person => person.id === thread.contactId)
    if (!person || !isInboxEmailContact(person)) return { ...thread, messages: [] }
    try {
      const range = emailDateRange(dateFrom, dateTo, new Date(), localEmailBounds(dateFrom, dateTo))
      return { ...thread, messages: thread.messages.filter(message => {
        const timestamp = Date.parse(message.timestamp || '')
        return timestamp >= range.start && timestamp < range.end
      }) }
    } catch { return { ...thread, messages: [] } }
  }
  const summaryIsNewer = (summary: LiveThread) => {
    const loaded = threads.find(thread => thread.id === summary.id)
    return !loaded || lastContactTimestamp([scopeEmail(summary)]) > lastContactTimestamp([scopeEmail(loaded)])
  }
  const newerSummaries = emailSummaries.filter(summaryIsNewer)
  const contactHistories = [...threads.filter(thread => !newerSummaries.some(summary => summary.id === thread.id)), ...newerSummaries].map(scopeEmail).filter(thread => thread.channel !== 'email' || thread.messages.length || emailDrafts[thread.id]).map(markEmailLocallyRead)
  const directoryById = new Map(people.map(person => [person.id, person]))
  // A personal thread can arrive before a routed email. Never use its phone as
  // the delivery address of a group, band or household selection.
  const contacts = groupPrototypeContacts(mergeConversationThreads(people, contactHistories)).map(item => {
    const entry = directoryById.get(item.id)
    return entry?.smsPicker?.directAdult ? { ...item, phone: entry.phone } : item
  }).sort((a, b) => compareConversations(a, b, sort, sortDirection))
  const smsPickerPeople = contacts.map(contact => directoryById.get(contact.id) || contact)
  const routedContact = contacts.find(item => item.id === location.contactId) || contacts[0] || { ...personThread({ id: '', name: 'Contact', email: '', phone: '', student: '', stage: '', profileType: null, profileId: null, smsContactId: null }), threads: [], newSms: 0, newEmails: 0 }
  const selectedPerson = directoryById.get(location.contactId)
  const direct = location.channel === 'sms' && location.activeId.startsWith('direct-sms:')
  const personal = direct && selectedPerson ? directSmsPerson(selectedPerson) : undefined
  const contact = direct ? { ...routedContact, id: location.contactId, name: personal?.name || 'Contact', student: '',
    phone: personal && directDraftId(personal) === location.activeId ? personal.phone : '' } : routedContact
  const selectedBulkContact = openBroadcast && location.recipientId ? contacts.find(item => item.id === location.recipientId) || null : null
  const selectedBulkThread = selectedBulkContact
    ? selectedBulkContact.threads.find(thread => thread.channel === 'sms' && thread.messages.some(message => message.campaignId === openBroadcast?.campaignId))
      || selectedBulkContact.threads.find(thread => thread.channel === 'sms')
    : undefined
  const bulkDraft = selectedBulkThread ? smsDrafts[selectedBulkThread.id] || '' : ''

  const emails = threads.filter(thread => thread.contactId === contact.id && thread.channel === 'email').map(scopeEmail).filter(thread => thread.messages.length || emailDrafts[thread.id]).map(markEmailLocallyRead).sort((a, b) => lastContactTimestamp([b]).localeCompare(lastContactTimestamp([a])))
  const active = emails.find(thread => thread.id === location.activeId) || newestEmail(emails)
  useEffect(() => {
    if (location.channel !== 'email' || location.view !== 'contact' || (!desktop && location.screen !== 'reader') || !active) return
    const inbound = active.messages.filter(message => message.direction === 'inbound' && message.unread)
    if (!inbound.length) return
    setReadEmailIds(current => {
      const ids = new Set([...current, ...inbound.map(message => message.id)])
      try { sessionStorage.setItem(`pulse:email-read:${tenantId}:${mailboxId}`, JSON.stringify([...ids])) } catch { /* Optional session storage. */ }
      return ids
    })
  }, [active, desktop, location.channel, location.screen, location.view, mailboxId, tenantId])
  const emptySms = { ...contact, id: `${contact.id}-sms-draft`, contactId: contact.id, channel: 'sms' as const, messages: [] }
  const destination = smsDestination(contact.phone)
  const candidates = threads.filter(thread => thread.channel === 'sms' && thread.contactId === contact.id &&
    (!selectedPerson?.smsPicker?.directAdult || (destination && smsDestination(thread.phone) === destination)))
  const sms = direct ? { ...(candidates[0] || emptySms), id: location.activeId, name: contact.name, student: '', phone: contact.phone }
    : location.activeId === emptySms.id && smsDrafts[emptySms.id]?.trim() ? emptySms
    : candidates.find(thread => thread.id === location.activeId) || candidates[0] || emptySms
  const draft = active ? emailDrafts[active.id] : undefined
  // Old Back/Forward entries must not recreate a sent or discarded draft.
  const contextThread = draft?.contextThreadId ? emails.find(thread => thread.id === draft.contextThreadId) : active
  const contextMessages = contextThread?.messages || []
  const composing = location.view === 'compose' && !!active && !!draft
  const composingSms = location.view === 'sms-compose' && !!newSms && location.activeId === newSms.id
  const smsRecipients = contacts.filter(person => newSms?.ids.includes(person.id))
  const standalone = !!draft && draft.contactOnly === false
  const latestMessage = (person: typeof contact) => person.threads.flatMap(thread => thread.messages).sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')).at(0)
  useEffect(() => {
    if (!requestedRecipient || loading || loadError || !tenantId) return
    const key = JSON.stringify([requestedTenant, requestedRecipient, requestedChannel, requestedCompose])
    if (handledComposeLink.current === key) return
    handledComposeLink.current = key
    const person = resolveConversationRecipient(people, requestedRecipient)
    if ((requestedTenant && requestedTenant !== tenantId) || !person || !['sms', 'email'].includes(requestedChannel || '') || requestedCompose !== '1') {
      setComposeLinkError('This recipient link is unavailable in the current account. Return to the original card and open it again.')
      return
    }
    const channel = requestedChannel as PrototypeChannel
    if (!(channel === 'email' ? person.email : person.phone)) {
      setComposeLinkError(`This recipient has no ${channel === 'email' ? 'email address' : 'phone number'}.`)
      return
    }
    setComposeLinkError('')
    if (channel === 'email') {
      // Draft creation does not require provider consent; only sending does.
      const id = `email-draft-${++draftSequence.current}`
      setThreads(current => [{ ...personThread(person), id, channel: 'email', subject: '', messages: [] }, ...current])
      setEmailDrafts(current => ({ ...current, [id]: { subject: '', html: '<p><br></p>', contactOnly: true, recipients: { to: [person.id], cc: [], bcc: [] } } }))
      history.navigate({ view: 'compose', contactId: person.id, channel, activeId: id, screen: 'reader' })
    } else {
      history.navigate({ view: 'contact', contactId: person.id, channel, activeId: '', screen: 'reader' })
      markSmsRead(person.id)
    }
    // Process a link once, never recreate drafts during polling, consent loads or Back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedTenant, requestedRecipient, requestedChannel, requestedCompose, tenantId, loading, loadError, people])
  // One row per send, in the same list and the same columns as a person.
  const visibleBroadcasts = (channelFilter === 'email' ? [] : broadcasts).filter(broadcast => {
    const activity = broadcastLastActivity(broadcast)
    if ((dateFrom && localMessageDay(activity) < dateFrom) || (dateTo && localMessageDay(activity) > dateTo)) return false
    if (!search.trim()) return true
    return `${broadcastLabel(broadcast.sentCount)} ${broadcast.body} ${broadcast.recipients.map(recipient => recipient.name || '').join(' ')}`
      .toLowerCase().includes(search.trim().toLowerCase())
  })
  const broadcastCampaignIds = new Set(visibleBroadcasts.map(broadcast => broadcast.campaignId))
  const smsDraftIds = new Set(Object.entries(smsDrafts).filter(([, body]) => body.trim()).map(([id]) => id))
  // Only a personal SMS row opens the direct reader. Batch and email callers
  // continue to consume the routed contacts above.
  function personalRow(item: typeof contacts[number]) {
    const entry = directoryById.get(item.id)
    if (!entry?.student || channelFilter === 'email' || (channelFilter === 'all' && item.channel !== 'sms')) return undefined
    const own = directSmsPerson(entry)
    return own?.phone ? own : undefined
  }
  const listContacts = contacts.map(item => {
    const own = personalRow(item)
    return own ? { ...item, name: own.name, student: '', phone: own.phone } : item
  })
  const visibleContacts = filterConversationChannels(listContacts, channelFilter).filter(person => {
    if (channelFilter === 'email' && !person.threads.some(thread => thread.channel === 'email' && thread.messages.length)) return false
    // A recipient stays under the broadcast while the conversation has no gap
    // over 24 hours. Email, drafts and direct messages that start a new thread
    // keep their own row.
    if (broadcastCampaignIds.size > 0 && !person.threads.some(thread => smsDraftIds.has(thread.id))
      && isBroadcastConversationWithinWindow(person, broadcastCampaignIds)) return false
    const matches = `${person.name} ${person.student} ${person.email} ${person.phone} ${person.threads.flatMap(thread => thread.messages.map(message => message.body)).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase())
    const date = localMessageDay(latestMessage(person)?.timestamp)
    return matches && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo)
  }).sort((a, b) => compareConversations(a, b, sort, sortDirection))
  type DraftRow = { id: string; name: string; channel: PrototypeChannel; body: string; open: () => void; discard: () => void }
  const draftRows: DraftRow[] = []
  if (newSms?.body.trim()) {
    const { id, body } = newSms
    const names = smsRecipients.map(person => directoryById.get(person.id)?.smsPicker?.name || person.name)
    draftRows.push({ id: `compose:${id}`, name: names.join(', ') || 'Text message', channel: 'sms', body,
      open: () => navigate({ view: 'sms-compose', activeId: id, channel: 'sms' }), discard: () => setNewSms(null) })
  }
  for (const id of smsDraftIds) {
    const thread = threads.find(item => item.id === id && item.channel === 'sms')
    const directOwner = id.startsWith('direct-sms:') ? people.find(item => directDraftId(item) === id) : undefined
    const person = (directOwner && directSmsPerson(directOwner)) || contacts.find(item => item.id === thread?.contactId || `${item.id}-sms-draft` === id)
    if (!person) continue
    draftRows.push({ id: `sms:${id}`, name: person.name, channel: 'sms', body: smsDrafts[id],
      open: () => navigate({ view: 'contact', contactId: person.id, activeId: id, channel: 'sms', screen: 'reader' }),
      discard: () => setSmsDrafts(current => { const next = { ...current }; delete next[id]; return next }) })
  }
  for (const [id, saved] of Object.entries(emailDrafts)) {
    const thread = threads.find(item => item.id === id)
    if (!thread) continue
    const recipient = contacts.find(person => person.id === thread.contactId)
    draftRows.push({ id: `email:${id}`, name: recipient?.name || thread.name || 'Email', channel: 'email', body: saved.bodyText || prototypeHtmlText(saved.html) || saved.subject,
      open: () => navigate({ view: 'compose', activeId: id, contactId: thread.contactId, channel: 'email', screen: 'reader' }),
      discard: () => {
        setEmailDrafts(current => { const next = { ...current }; delete next[id]; return next })
        setThreads(current => current.filter(item => item.id !== id || item.messages.length))
      } })
  }
  type CommunicationRow = { person?: typeof visibleContacts[number]; broadcast?: SmsBroadcast; draft?: DraftRow }
  const communicationRows: CommunicationRow[] = [
    ...visibleContacts.map(person => ({ person })),
    ...visibleBroadcasts.map(broadcast => ({ broadcast })),
  ]
  const visibleRows = communicationRows.sort((left, right) => {
    if (left.person && right.person) return compareConversations(left.person, right.person, sort, sortDirection)
    if (left.broadcast && right.broadcast) {
      const value = broadcastLastActivity(left.broadcast).localeCompare(broadcastLastActivity(right.broadcast))
      return sort === 'name' ? broadcastLabel(left.broadcast.sentCount).localeCompare(broadcastLabel(right.broadcast.sentCount)) : (sortDirection === 'asc' ? value : -value)
    }
    const leftTime = left.person ? lastContactTimestamp(left.person.threads) : broadcastLastActivity(left.broadcast!)
    const rightTime = right.person ? lastContactTimestamp(right.person.threads) : broadcastLastActivity(right.broadcast!)
    return sortDirection === 'asc' ? leftTime.localeCompare(rightTime) : rightTime.localeCompare(leftTime)
  })
  const tableRows: CommunicationRow[] = [
    ...draftRows.filter(draft => (channelFilter === 'all' || channelFilter === draft.channel)
      && `${draft.name} ${draft.body}`.toLowerCase().includes(search.trim().toLowerCase())).map(draft => ({ draft })),
    ...visibleRows,
  ]
  const showEmailList = desktop || (location.screen === 'list' && emails.length > 0)
  const showReader = desktop || location.screen === 'reader' || !emails.length

  function navigate(patch: Partial<ConversationLocation>) {
    const directDraft = patch.contactId && patch.contactId !== location.contactId ? undefined : location.directDraft
    history.navigate({ ...location, directDraft, ...patch })
    setNotice('')
  }
  function openBroadcastDetail(broadcast: SmsBroadcast) {
    history.navigate({ view: 'broadcast', contactId: '', channel: 'sms', activeId: broadcast.campaignId, recipientId: '', screen: 'reader' })
    setNotice('')
  }
  function selectBulkRecipient(contactId: string) {
    if (!openBroadcast) return
    history.navigate({ view: 'broadcast', contactId: '', channel: 'sms', activeId: openBroadcast.campaignId, recipientId: contactId, screen: 'reader' })
    setNotice('')
  }
  function leaveSms() {
    setNewSms(null)
    setLeaveSmsOpen(false)
    history.close()
  }
  function goBackToConversations() {
    if (embedded) { embedded.onClose(); return }
    if (composingSms && newSms?.body.trim()) {
      setLeaveSmsOpen(true)
      return
    }
    if (location.view === 'sms-compose') leaveSms()
    else if (location.view === 'contact' || location.view === 'broadcast') history.back()
    else history.close()
  }
  function markSmsRead(id: string, phone?: string) {
    const entry = directoryById.get(id)
    const expected = phone ?? (entry?.smsPicker?.directAdult ? smsDestination(entry.phone) : undefined)
    const thread = threads.find(thread => thread.contactId === id && thread.channel === 'sms' && thread.unread && (expected === undefined || (!!expected && smsDestination(thread.phone) === expected)))
    if (!thread) return
    void requestJson(`/api/inbox?tenant=${tenantId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ other_phone: thread.phone }) }).then(() => {
      setThreads(current => current.map(item => item.id === thread.id ? { ...item, unread: false, messages: item.messages.map(message => ({ ...message, unread: false })) } : item))
      window.dispatchEvent(new CustomEvent('pulse:conversation-count-changed'))
    }).catch(error => setSendError(error.message))
  }
  function selectContact(id: string, fromBroadcastId?: string) {
    const person = contacts.find(item => item.id === id)
    if (!person) return
    const own = personalRow(person)
    if (own && !fromBroadcastId) {
      startNewSms([id], id)
      return
    }
    const next = { ...(remembered.current[id] || { ...initialLocation, contactId: id, channel: person.channel }) }
    if (channelFilter !== 'all') { next.channel = channelFilter; next.activeId = ''; next.screen = 'reader' }
    history.navigate({ ...next, view: 'contact', fromBroadcastId })
    setNotice('')
    if (next.channel === 'sms') markSmsRead(id)
  }
  function switchChannel(channel: PrototypeChannel) {
    const directDraft = direct ? location.activeId : location.directDraft
    navigate({ view: 'contact', channel, directDraft, activeId: channel === 'email' ? active?.id || '' : directDraft || location.activeId, screen: channel === 'email' ? 'reader' : 'list' })
    if (channel === 'sms') markSmsRead(contact.id, directDraft ? directDraft.split(':').at(-1) : undefined)
    if (channel === 'sms' && composing) setNotice('Email saved as draft.')
  }
  function readThread(id: string) {
    const thread = threads.find(thread => thread.id === id)
    if (thread) {
      const ids = new Set([...readEmailIds, ...thread.messages.filter(message => message.direction === 'inbound').map(message => message.id)])
      setReadEmailIds(ids)
      try { sessionStorage.setItem(`pulse:email-read:${tenantId}:${mailboxId}`, JSON.stringify([...ids])) } catch { /* Reading still works without storage. */ }
    }
    navigate({ view: 'contact', activeId: id, screen: 'reader' })
  }
  function openDraft() {
    if (!active) return
    setEmailDrafts(current => current[active.id] ? current : { ...current, [active.id]: { subject: active.messages.length ? `Re: ${active.subject || ''}` : active.subject || '', html: '<p><br></p>', contactOnly: true, recipients: { to: [contact.id], cc: [], bcc: [] } } })
    navigate({ view: 'compose', activeId: active.id, channel: 'email', screen: 'reader' })
  }
  function newEmail(recipients?: MockEmailRecipients) {
    // Drafting is available before provider consent; sending remains permission-gated.
    const primary = recipients ? contacts.find(person => person.id === recipients.to[0]) || contact : contact
    const id = `email-draft-${++draftSequence.current}`
    setThreads(current => [{ ...primary, id, contactId: primary.id, channel: 'email', subject: '', unread: false, messages: [] }, ...current])
    setEmailDrafts(current => ({ ...current, [id]: { subject: '', html: '<p><br></p>', contactOnly: !recipients, recipients: recipients || { to: [contact.id], cc: [], bcc: [] } } }))
    navigate({ view: 'compose', contactId: primary.id, activeId: id, channel: 'email', screen: 'reader' }); setNewMessageOpen(false)
  }
  function updateDraft(next: PrototypeEmailDraft) {
    if (!active) return
    setEmailDrafts(current => ({ ...current, [active.id]: { ...next, bodyText: prototypeHtmlText(next.html) } }))
    if (!active.messages.length) setThreads(current => current.map(thread => thread.id === active.id ? { ...thread, subject: next.subject } : thread))
  }
  async function sendSmsTo(target: { name: string; phone: string }, thread: LiveThread, body: string, mediaUrl = '', contactId: string | null = null, directSms = false) {
    if (!body.trim() || !target.phone || sendLock.current) return
    sendLock.current = true; setSending(true); setSendError('')
    try {
      await requestJson(`/api/inbox/reply?tenant=${tenantId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact_id: contactId, ...(directSms ? { direct_sms: true } : {}), body, to_phone: target.phone, media_url: mediaUrl || undefined }) })
      setSmsDrafts(current => ({ ...current, [thread.id]: '' }))
      setNotice('Text message submitted.')
      refreshSms()
    } catch (error) { setSendError(error instanceof Error ? error.message : 'Text could not be sent.'); throw error }
    finally { sendLock.current = false; setSending(false) }
  }
  async function sendSms(body = smsDrafts[sms.id] || '', mediaUrl = '') {
    await sendSmsTo(contact, sms, body, mediaUrl, selectedPerson?.smsContactId || null, direct)
  }
  async function sendEmail(body: string, html: string) {
    if (emailPreview) {
      setNotice('Preview only — no email sent.')
      return
    }
    // Never leave a send silently inert: each stop states its reason.
    if (!active || !draft) { setSendError('This email draft is no longer open. Reopen the message and try again.'); return }
    if (!body.trim()) { setSendError('Add a message before sending.'); return }
    if (!mailbox) { setSendError('Choose the shared academy mailbox before sending.'); return }
    if (sendLock.current) { setSendError('An email is already being sent. Wait for it to finish.'); return }
    sendLock.current = true; setSending(true); setSendError('')
    try {
      const recipients = draft.recipients || { to: [contact.id], cc: [], bcc: [] }
      const thread = active as LiveThread
      await requestJson(`/api/conversations/email?tenant=${tenantId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mailboxId, senderEmail, ...recipients, subject: draft.subject, body, html, threadId: thread.providerThreadId }) })
      setEmailDrafts(current => { const next = { ...current }; delete next[active.id]; return next })
      setThreads(current => current.filter(item => item.id !== active.id || item.messages.length))
      setNotice('Email sent.')
      if (embedded) { embedded.onSent?.(); embedded.onClose(); return }
      navigate({ view: 'contact', contactId: recipients.to[0], activeId: '', channel: 'email', screen: 'list' })
      await loadEmails(recipients.to[0])
    } catch (error) { setSendError(error instanceof Error ? error.message : 'Email could not be sent.') }
    finally { sendLock.current = false; setSending(false) }
  }
  function discardDraft() {
    if (!active) return
    setEmailDrafts(current => { const next = { ...current }; delete next[active.id]; return next })
    if (!active.messages.length) setThreads(current => current.filter(thread => thread.id !== active.id))
    navigate({ view: standalone ? 'contacts' : 'contact', activeId: active.messages.length ? active.id : '', screen: active.messages.length ? 'reader' : 'list' })
    setDiscardOpen(false)
  }

  function startNewSms(ids: string[], directId?: string) {
    const person = ids.length === 1 ? directoryById.get(ids[0]) : undefined
    const own = person && person.id === directId ? directSmsPerson(person) : undefined
    if (person && (own || person.phone)) {
      setNewMessageOpen(false)
      const directDraft = own ? directDraftId(own) : undefined
      navigate({ view: 'contact', contactId: person.id, channel: 'sms', directDraft, activeId: directDraft || '', screen: 'reader' })
      markSmsRead(person.id, own?.phone)
      return
    }
    const id = `new-sms-${++draftSequence.current}`
    setNewSms({ id, ids, body: '' })
    setNewMessageOpen(false)
    navigate({ view: 'sms-compose', activeId: id, channel: 'sms' })
  }
  const returnToConversation = () => navigate({ view: standalone ? 'contacts' : 'contact' })
  const draftAction = 'Reply'

  if (loading || (embedded && location.channel === 'email' && (!mailboxesLoaded || !sendersLoaded || !signatureLoaded || !templatesLoaded)) || (embedded && location.view === 'contacts' && !composeLinkError && !loadError)) return <PageContainer style={{ padding: embedded ? 0 : mobile ? spacing.md : spacing['3xl'], boxSizing: 'border-box', minWidth: 0 }}>{embedded ? <ProfilePanelSkeleton /> : <><PageHeader title="Communications" /><CommunicationsSkeleton /></>}</PageContainer>
  if (loadError) return <PageContainer><Notice variant="error">{loadError}</Notice><Button onClick={() => { setLoadError(''); setLoading(true); refreshSms() }}>Retry</Button></PageContainer>
  if (composeLinkError) return <PageContainer><PageHeader title="Recipient unavailable" /><Notice variant="error">{composeLinkError}</Notice><Button onClick={() => { setComposeLinkError(''); setLocation(initialLocation) }}>Browse Communications</Button></PageContainer>

  return <PageContainer style={{ padding: embedded ? 0 : mobile ? spacing.md : spacing['3xl'], boxSizing: 'border-box', minWidth: 0, color: colors.text, fontFamily: typography.fontSans, ...(embedded ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' } : {}) }}>
    {!embedded && !standalone && <div ref={heading} tabIndex={-1} style={{ outline: 'none' }}>
      <PageHeader title={openBroadcast ? broadcastLabel(openBroadcast.sentCount) : location.view === 'sms-compose' ? 'Write a text message' : location.view === 'contacts' ? 'Communications' : location.view === 'broadcast' ? 'Message unavailable' : standalone ? 'New message' : contact.name}
        breadcrumbs={!openBroadcast && !standalone && location.view !== 'contacts' && !location.fromBroadcastId ? [{ label: 'Communications', onClick: goBackToConversations }] : undefined}
        titleContent={!openBroadcast && location.view !== 'contacts' && location.view !== 'sms-compose' && location.view !== 'broadcast' && !standalone ? <ContactProfileLink name={contact.name} disabled={!selectedPerson?.profileId || sending} onClick={() => selectedPerson && setProfile(personal || selectedPerson)} /> : undefined}
        onBack={openBroadcast ? () => location.recipientId ? history.backTo(1) : history.back() : location.view === 'contacts' ? undefined : goBackToConversations} backLabel={openBroadcast && location.recipientId ? 'Back to message' : location.view === 'contact' && location.fromBroadcastId ? 'Back to message' : 'Back to Communications'}
        right={!openBroadcast && location.view === 'contacts' ? <div role="group" aria-label="Communications actions" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}>
          {channelFilter === 'email' && <Button type="button" variant="secondary" size="md" disabled={emailSyncing} onClick={() => void syncEmail()}>{emailSyncing ? 'Syncing…' : 'Sync now'}</Button>}
          <MessageActions onSms={() => { setNewMessageChannel('sms'); setNewMessageOpen(true) }} onEmail={() => { setNewMessageChannel('email'); setNewMessageOpen(true) }} />
        </div> : undefined} />
    </div>}

    <fieldset disabled={sending} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
    {openBroadcast ? <BroadcastSmsWorkspace broadcast={openBroadcast} contacts={contacts} selectedContact={selectedBulkContact} thread={selectedBulkThread}
      draft={bulkDraft}
      onDraftChange={value => selectedBulkThread && setSmsDrafts(current => ({ ...current, [selectedBulkThread.id]: value }))}
      onSend={() => { if (selectedBulkContact && selectedBulkThread) void sendSmsTo(selectedBulkContact, selectedBulkThread, bulkDraft, '', people.find(person => person.id === selectedBulkContact.id)?.profileId || null).catch(() => {}) }}
      onDraft={async () => {
        if (!selectedBulkContact || !selectedBulkThread) throw new Error('Select a recipient first.')
        const data = await requestJson('/api/draft-message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          description: bulkDraft.trim() || 'Write a warm friendly reply',
          recipient_context: `Writing to ${selectedBulkContact.name}. Recent conversation: ${selectedBulkThread.messages.slice(-5).map(message => `${message.direction}: ${message.body}`).join('\n')}`,
        }) })
        return data.draft
      }}
      onSelect={selectBulkRecipient} mobile={mobile} desktop={desktop} sending={sending} sendError={sendError} /> : location.view === 'broadcast' ? <section aria-label="Message unavailable" style={{ minWidth: 0, width: '100%' }}>
      <Notice variant="error">This message is no longer available.</Notice>
      <Button type="button" variant="secondary" onClick={() => history.back()}>Back to Communications</Button>
    </section> : location.view === 'contacts' ? <div style={{ width: '100%', minWidth: 0 }}>
      <section aria-label="Communication filters" style={{ display: 'grid', gridTemplateColumns: mobile ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) repeat(2, minmax(0, 1fr))', alignItems: 'end', gap: spacing.md, marginBottom: spacing.lg }}>
        <Input type="search" aria-label="Search communications" placeholder="Search communications…" value={search} onChange={event => setSearch(event.target.value)} />
        <Input type="date" aria-label="From date" label="From date" value={dateFields.from} max={dateFields.to || undefined} onChange={event => changeDate('from', event.target.value)} />
        <Input type="date" aria-label="To date" label="To date" value={dateFields.to} min={dateFields.from || undefined} onChange={event => changeDate('to', event.target.value)} />
      </section>
      <section aria-label="Communications list">
      <RichDataTable preferenceSchema={CONVERSATION_TABLE_SCHEMA} preferenceState={tablePreferences} rows={tableRows}
        displayToolbar={<><div role="group" aria-label="Filter conversation channel" style={{ display: 'flex', gap: spacing.sm, flexShrink: 0 }}>
          {(['all', 'sms', 'email'] as const).map(channel => <ControlButton key={channel} kind="toggle" selected={channelFilter === channel} aria-pressed={channelFilter === channel} onClick={() => setChannelFilter(channel)}>{channel === 'all' ? 'All' : channel === 'sms' ? 'SMS' : 'Email'}</ControlButton>)}
        </div></>} getRowKey={row => row.draft ? `draft:${row.draft.id}` : row.broadcast ? broadcastRowId(row.broadcast.campaignId) : row.person!.id} ariaLabel="Communications" alignToSelectionInset stickyHeaderOffset={0}
        loading={tableRows.length === 0 && (summaryLoading || broadcastsLoading)} skeletonRows={8}
        getRowStyle={row => row.person && conversationAttention(row.person.threads).unread ? { background: '#F0F8FA' } : undefined}
        sort={{ key: sort, direction: sortDirection }} onSortChange={next => { setSort(next.key); setSortDirection(next.direction); tablePreferences.updatePreferences({ ...tablePreferences.preferences, sort: next }) }}
        onRowClick={row => row.draft ? row.draft.open() : row.broadcast ? openBroadcastDetail(row.broadcast) : selectContact(row.person!.id)} emptyContent="No communications match your filters"
        columns={[
          { id: 'name', header: 'Name', width: 'minmax(220px, 2fr)', sortable: true, sortKey: 'name', render: row => {
            if (row.draft) {
              const { name, body, open, discard } = row.draft
              return <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
                <FilePenLine size={20} aria-hidden="true" style={{ color: colors.textMuted, flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <PersonName as="button" aria-label={`Continue draft for ${name}`} onClick={open} style={{ textAlign: 'left', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</PersonName>
                  <div style={{ ...meta, marginTop: spacing.xs, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><strong>Draft</strong>{body.trim() ? ` · ${draftPreview(body)}` : ''}</div>
                </div>
                <OverflowMenu label={`Draft actions for ${name}`} items={[{ label: 'Discard draft', onSelect: discard }]} />
              </div>
            }
            if (row.broadcast) {
              const waiting = broadcastMetaMeta(row.broadcast)
              return <div><div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}><span role="img" aria-label="Message to several contacts" title={`Sent to ${row.broadcast.sentCount} contacts`} style={{ color: row.broadcast.awaitingCount > 0 ? colors.tealDark : colors.textMuted, display: 'inline-flex', flexShrink: 0 }}><Users size={20} aria-hidden="true" /></span><PersonName as="button" aria-label={`Open ${broadcastLabel(row.broadcast.sentCount)}`} onClick={() => openBroadcastDetail(row.broadcast!)} style={{ textAlign: 'left' }}>{broadcastLabel(row.broadcast.sentCount)}</PersonName></div><div style={{ ...meta, marginTop: spacing.xs, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{waiting && <span style={{ color: colors.tealDark }}>{waiting} · </span>}{broadcastQuote(row.broadcast.body)}</div></div>
            }
            const person = row.person!
            const attention = conversationAttention(person.threads); const latest = latestMessage(person); const sent = latest?.direction === 'outbound'; return <div><div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>{attention.unattended && <span role="img" aria-label={attention.unread ? 'Unread and unattended message' : 'Unattended message'} title={`Awaiting your reply · ${attention.channels.join(' and ')}${attention.unread ? ' · Unread' : ''}`} style={{ color: colors.tealDark, display: 'inline-flex', flexShrink: 0 }}>{attention.channels.includes('sms') && <ArrowDownLeft size={20} aria-hidden="true" />}{attention.channels.includes('email') && <Mail size={20} aria-hidden="true" />}</span>}{!attention.unattended && sent && <span role="img" aria-label="Last message sent" title="Last message sent" style={{ color: colors.textMuted, display: 'inline-flex', flexShrink: 0 }}><ArrowUpRight size={20} aria-hidden="true" /></span>}{!attention.unattended && !latest && <span aria-hidden="true" style={{ width: 20, height: 20, flexShrink: 0 }} />}<PersonName as="button" aria-label={`Open conversation with ${person.name}`} onClick={() => selectContact(person.id)} style={{ textAlign: 'left' }}>{person.name}</PersonName></div><div style={{ ...meta, marginTop: spacing.xs }}>{attention.unattended && <span style={{ color: colors.tealDark }}>{attention.unread ? 'Unread · Unattended' : 'Unattended'} · </span>}{channelFilter !== 'email' && `${person.newSms} new SMS`}{channelFilter !== 'sms' && (loadedEmailPeople.includes(person.id) || emailSummaries.some(thread => thread.contactId === person.id)) ? `${channelFilter === 'all' ? ' · ' : ''}${person.newEmails} unread emails` : ''}</div></div> } },
          { id: 'time', header: 'Last contacted', width: 'minmax(180px, 1fr)', sortable: true, sortKey: 'time', defaultSortDirection: 'desc', render: row => row.draft ? '—' : row.broadcast ? formatContactTiming(broadcastLastActivity(row.broadcast)) : channelFilter === 'email' && !row.person!.threads.length && !loadedEmailPeople.includes(row.person!.id) ? 'Open to load email history' : formatContactTiming(lastContactTimestamp(row.person!.threads)) },
        ]} />
      </section>
      {broadcastsError && <div style={{ marginTop: spacing.md }}>
        <Notice variant="error">{broadcastsError}</Notice>
        <Button type="button" variant="secondary" size="sm" disabled={broadcastsLoading} onClick={() => setBroadcastRefresh(current => current + 1)}>Try again</Button>
      </div>}
      {summaryError && <p role="status" style={meta}>{summaryError}</p>}
      {channelFilter === 'email' && conversationEmailStatus(emailSyncState) && <p role="status" style={meta}>{conversationEmailStatus(emailSyncState)}</p>}
      {emailError && <Notice variant="warning">{emailError}</Notice>}
      {summaryError && <Button type="button" variant="secondary" size="sm" disabled={summaryLoading} onClick={() => { void refreshEmailSummaries.current?.() }}>Retry email history</Button>}
    </div> : location.view === 'sms-compose' ? composingSms && newSms ? <section aria-label="New SMS composer" style={{ minWidth: 0 }}>
      <SurfacePanel padding="0" style={{ ...pane, height: 'max(440px, calc(100dvh - 160px))', overflow: 'hidden' }}>
        <div style={{ ...row, justifyContent: 'flex-end', padding: `${spacing.sm} ${spacing.lg}`, borderBottom: `1px solid ${colors.border}` }}>
          <Button variant="ghost" size="sm" onClick={() => { setSmsRecipientQuery(''); setEditingSmsRecipients(true) }}>Edit recipients</Button>
        </div>
        <ComposePanel key={newSms.id} channel="sms" composeSource="scratch" composeIntent="neutral"
          recipientIds={smsRecipients.filter(person => person.phone).map(person => people.find(item => item.id === person.id)?.smsContactId).filter((id): id is string => !!id)}
          recipientCount={smsRecipients.filter(person => person.phone).length} filterExplanation=""
          recipientPreview={smsRecipients.filter(person => person.phone).map(person => ({ id: people.find(item => item.id === person.id)?.smsContactId || person.id, first_name: person.name.split(' ')[0], last_name: person.name.split(' ').slice(1).join(' ') }))}
          excludedRecipients={smsRecipients.filter(person => !person.phone).map(person => ({ id: person.id, name: person.name, reason: 'No phone number' }))}
          draft={{ body: newSms.body, onChange: body => setNewSms(current => current ? { ...current, body } : current) }}
          onSent={() => { setNewSms(null); navigate({ view: 'contacts', activeId: '' }); refreshSms() }} />
      </SurfacePanel>
      <Modal isOpen={editingSmsRecipients} onClose={() => setEditingSmsRecipients(false)} ariaLabel="Edit SMS recipients" size="wide"><ModalHeader compact title="Select text message recipients" onClose={() => setEditingSmsRecipients(false)} /><ModalBody style={{ display: 'flex', flexDirection: 'column' }}><div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 }}><SmsRecipientPicker query={smsRecipientQuery} people={smsPickerPeople} selected={newSms.ids} onQueryChange={setSmsRecipientQuery} onChange={ids => setNewSms(current => current ? { ...current, ids } : current)} /></div></ModalBody><ModalFooter><Button onClick={() => setEditingSmsRecipients(false)}>Done</Button></ModalFooter></Modal>
      <Modal isOpen={discardOpen} onClose={() => setDiscardOpen(false)} ariaLabel="Discard text message" size="sm"><ModalHeader title="Discard this text message?" onClose={() => setDiscardOpen(false)} /><ModalBody>Your recipients and unsent text will be removed.</ModalBody><ModalFooter><Button variant="secondary" onClick={() => setDiscardOpen(false)}>Keep message</Button><Button variant="destructive" onClick={() => { setNewSms(null); navigate({ view: 'contacts', activeId: '' }) }}>Discard message</Button></ModalFooter></Modal>
    </section> : <p role="status">This text message is no longer available. Go back to Communications to start a new message.</p> : standalone && composing && active && draft ? <section aria-label="New email message" style={{ minWidth: 0, width: '100%' }}>
      {sendError && <Notice variant="error" style={{ marginBottom: spacing.md }}>{sendError}</Notice>}
      {discardOpen && <section aria-label="Discard email draft" style={{ padding: spacing.lg }}><p>Discard this draft?</p><Button variant="secondary" onClick={() => setDiscardOpen(false)}>Keep draft</Button><Button onClick={discardDraft}>Discard draft</Button></section>}
      {templateError && <p role="status" style={meta}>{templateError}</p>}
      {signatureError && <p role="status" style={meta}>{signatureError}</p>}
      <PrototypeEmailComposer title="New message" onBack={goBackToConversations} sharedTemplateTenantId={emailPreview ? undefined : tenantId} fromControl={fromControl} disabled={sending || !canComposeEmail} senderEmail={senderEmail} key={active.id} name="" email="" student="" draft={draft} onChange={updateDraft} onSend={sendEmail} onCollapse={returnToConversation} onDiscard={() => setDiscardOpen(true)} replying={false} signatureHtml={signatureHtml} signatureImageUrl={signature?.logoUrl} companyLogoUrl={signature?.companyLogoUrl} senderName={senderName} people={contacts} templates={templates} onCreateTemplate={template => setTemplates(current => [...current, template])} />
    </section> : <div ref={workspace} style={embedded ? { ...pane, flex: 1 } : undefined}><SurfacePanel padding="0" style={{ ...pane, height: embedded ? undefined : workspaceHeight ?? 'calc(100dvh - 160px)', overflow: 'hidden', ...(embedded ? { flex: 1, border: 0, borderRadius: 0, boxShadow: 'none' } : {}) }}>
      <section aria-label={`Conversation with ${contact.name}`} style={{ ...pane, flex: 1 }}>
        {!embedded && <header style={{ ...row, flexWrap: 'nowrap', justifyContent: 'space-between', padding: mobile ? spacing.md : spacing.xl, borderBottom: `1px solid ${colors.border}`, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, minWidth: 0 }}>
            <Avatar firstName={contact.name.split(' ')[0]} lastName={contact.name.split(' ').slice(1).join(' ')} size={40} />
            <div style={{ minWidth: 0 }}><strong>{contact.name}</strong><div style={{ ...meta, marginTop: spacing.xs, overflowWrap: 'anywhere' }}>{[contact.student ? `Student: ${contact.student}` : '', location.channel === 'sms' ? contact.phone || 'No phone number' : contact.email || 'No email address'].filter(Boolean).join(' · ')}</div></div>
          </div>
          {!embedded && <div role="group" aria-label="Conversation channel" style={{ display: 'flex', gap: spacing.sm, flexShrink: 0 }}>
            {(['sms', 'email'] as const).map(channel => <ControlButton key={channel} kind="toggle" selected={location.channel === channel} aria-pressed={location.channel === channel} onClick={() => switchChannel(channel)}>{channel === 'sms' ? 'SMS' : 'Email'}</ControlButton>)}
          </div>}
        </header>}
        {sendError && <Notice variant="error" style={{ margin: spacing.md, flexShrink: 0 }}>{sendError}</Notice>}
        {location.channel === 'email' && emailBlockedReason && <Notice style={{ margin: spacing.md, flexShrink: 0 }}>{emailBlockedReason}</Notice>}
        {location.channel === 'email' && location.view === 'contact' && conversationEmailStatus(emailSyncState) && <p role="status" style={{ ...meta, margin: spacing.md }}>{conversationEmailStatus(emailSyncState)}</p>}
        {location.channel === 'email' && location.view !== 'compose' && emailError && <Notice variant="warning" style={{ margin: spacing.md, flexShrink: 0 }}><div style={row}><span>{emailError}</span><Button variant="secondary" size="sm" disabled={emailLoading} onClick={() => void loadEmails(contact.id)}>Retry history</Button></div></Notice>}
        {location.channel === 'sms' ? <PrototypeSmsConversation key={sms.id} compact={!!embedded} live disabled={sending || !contact.phone} thread={sms} mobile={mobile} draft={smsDrafts[sms.id] || ''} onChange={value => setSmsDrafts(current => ({ ...current, [sms.id]: value }))} onSend={() => void sendSms().catch(() => {})} onDraft={async () => {
          const data = await requestJson('/api/draft-message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description: smsDrafts[sms.id]?.trim() || 'Write a warm friendly reply', recipient_context: `Writing to ${contact.name}. Recent conversation: ${sms.messages.slice(-5).map(message => `${message.direction}: ${message.body}`).join('\n')}` }) })
          return data.draft
        }} /> : <div style={{ ...pane, flex: 1, display: 'grid', gridTemplateColumns: desktop ? 'minmax(0, 3fr) minmax(0, 7fr)' : 'minmax(0, 1fr)' }}>
          {showEmailList && <aside aria-label="Email conversations" style={{ ...pane, borderRight: desktop ? `1px solid ${colors.border}` : undefined, overflowY: 'auto' }}>

            {emails.map(thread => {
              const latest = thread.messages.at(-1)
              return <ControlButton kind="block" key={thread.id} aria-label={`Read email: ${thread.subject || 'Untitled draft'}`} selected={active?.id === thread.id} onClick={() => readThread(thread.id)}>
                <div style={{ ...row, justifyContent: 'space-between', ...meta }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.sm }}>{latest && <EmailDirection direction={latest.direction} />}{latest?.emailFrom || (latest?.direction === 'inbound' ? thread.name : latest ? senderName : 'Draft')}</span><span>{latest?.time.split(' · ')[0] || 'Unsent'}</span></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md }}>{thread.unread && <span role="img" aria-label="Unread email" style={{ display: 'inline-block', width: 8, height: 8, flexShrink: 0, borderRadius: '50%', background: colors.teal }} />}<strong style={{ color: colors.text }}>{thread.subject || 'Untitled draft'}</strong></div>
                <p style={{ ...meta, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', margin: `${spacing.sm} 0 0` }}>{emailDrafts[thread.id] ? `Draft · ${emailDrafts[thread.id].bodyText || 'No message yet'}` : latest?.body || 'Unsent draft'}</p>
              </ControlButton>
            })}
          </aside>}
          {showReader && <section ref={reader} aria-label="Email reader" style={{ ...pane, overflowY: embedded ? 'hidden' : 'auto', background: colors.background, padding: embedded ? 0 : mobile ? spacing.md : spacing.xl }}>
            {!embedded && !desktop && emails.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md }}><BackControl label="Back to emails" onClick={() => navigate({ screen: 'list' })} /><h2 style={{ ...typography.h2, margin: 0 }}>Email conversation</h2></div>}
            {!active ? emailLoading ? <ProfilePanelSkeleton /> : <div style={{ margin: 'auto' }}><EmptyState icon={<Mail />} title="No email history" description="No received or sent emails are available for this contact." action={<Button onClick={() => newEmail()}><Pencil size={14} aria-hidden="true" />New email</Button>} /></div> : <div style={{ width: '100%', minWidth: 0, ...(embedded ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } as CSSProperties : {}) }}>
              {!embedded && <div style={{ ...row, justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: spacing['3xl'] }}><SectionTitle>{active.subject || 'New email'}</SectionTitle>{active.messages.length > 0 && <ControlButton kind="link" onClick={() => newEmail()}><Pencil size={14} aria-hidden="true" />New email</ControlButton>}</div>}
              {!!draft?.contextThreadId && <p style={meta}>Previous conversation: {contextThread?.subject}</p>}
              {contextMessages.length > 0 && <div aria-label="Previous email context">
              {contextMessages.map((message, index) => {
                const header = <div style={{ ...row, justifyContent: 'space-between' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.sm }}><EmailDirection direction={message.direction} /><strong>{message.emailFrom || (message.direction === 'inbound' ? contact.name : senderName)}</strong></span><span style={meta}>{message.timestamp ? formatCommunicationTimestamp(message.timestamp) : message.time}</span></div>
                const content = <>{message.simulated && <span style={meta}>Sample email</span>}<p style={{ ...meta, overflowWrap: 'anywhere' }}>From: {message.emailFrom || (message.direction === 'inbound' ? contact.email : senderEmail)}<br />To: {message.emailTo?.join(', ') || (message.direction === 'inbound' ? senderEmail : contact.email)}{!!message.emailCc?.length && <><br />Cc: {message.emailCc.join(', ')}</>}</p><EmailBody message={message} /></>
                return index < contextMessages.length - 1 ? <Disclosure key={message.id} summary={header} style={{ padding: `${spacing.xl} 0`, borderBottom: `1px solid ${colors.border}`, marginBottom: spacing.xl }}>{content}</Disclosure> : <article key={message.id} style={{ padding: `${spacing.xl} 0` }}>{header}{content}</article>
              })}
              </div>}
              <div ref={replyEditor} style={{ ...(embedded ? { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } : {}), marginTop: embedded ? 0 : spacing.xl, paddingTop: contextMessages.length ? spacing.xl : 0, borderTop: contextMessages.length ? `1px solid ${colors.border}` : undefined, paddingBottom: embedded ? 0 : spacing.xl }}>
                {composing && draft ? <>
                  {discardOpen ? <section aria-label="Discard email draft" style={{ padding: spacing.xl, border: `1px solid ${colors.border}`, marginBottom: spacing.lg }}><strong>Discard this draft?</strong><p style={meta}>Only this unsent draft will be removed.</p><div style={row}><Button variant="secondary" onClick={() => setDiscardOpen(false)}>Keep draft</Button><Button onClick={discardDraft}>Discard draft</Button></div></section> : null}
                  {signatureError && <p role="status" style={meta}>{signatureError}</p>}
                  <PrototypeEmailComposer sharedTemplateTenantId={emailPreview ? undefined : tenantId} fromControl={fromControl} disabled={sending || !canComposeEmail} senderEmail={senderEmail} key={active.id} name={contact.name} email={contact.email} student={contact.student} draft={draft} onChange={updateDraft} onSend={sendEmail} onCollapse={returnToConversation} onDiscard={() => setDiscardOpen(true)} replying={active.messages.length > 0} signatureHtml={signatureHtml} signatureImageUrl={signature?.logoUrl} companyLogoUrl={signature?.companyLogoUrl} senderName={senderName} people={contacts} templates={templates} onCreateTemplate={template => setTemplates(current => [...current, template])} />
                </> : draft ? <section aria-label="Email draft preview" style={{ border: `1px solid ${colors.border}`, borderRadius: 8, padding: spacing['2xl'], background: colors.surface }}><strong style={{ color: colors.crimson }}>Draft</strong><p style={{ ...meta, margin: `${spacing.sm} 0` }}>To: {draft.recipients?.to.map(id => contacts.find(person => person.id === id)?.name).join(', ') || contact.name}</p><p style={{ ...typography.body, whiteSpace: 'pre-wrap', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{draft.bodyText || 'No message yet'}</p><div style={row}><Button variant="secondary" onClick={openDraft}>Continue draft</Button><Button variant="destructive" onClick={discardDraft}>Discard draft</Button></div></section>
                  : active.messages.length > 0 ? <Button variant="secondary" onClick={openDraft}>{draftAction}</Button> : null}
              </div>
            </div>}
          </section>}
        </div>}
      </section>
    </SurfacePanel></div>}
    </fieldset>
    <PrototypeNewMessage key={newMessageChannel + String(newMessageOpen)} initialChannel={newMessageChannel} open={newMessageOpen} onClose={() => setNewMessageOpen(false)} people={contacts} smsPeople={smsPickerPeople} preselected={location.view === 'contacts' ? undefined : contact.id} onEmail={newEmail} onSms={startNewSms} />
    {profile && <ConversationProfilePanel key={profile.id} person={profile} tenantId={tenantId} onClose={() => setProfile(null)} onCompose={channel => {
      setProfile(null)
      if (channel === 'email') {
        if (active && emailDrafts[active.id]) navigate({ view: 'compose', channel, activeId: active.id, screen: 'reader' })
        else newEmail()
      } else {
        if (location.channel !== 'sms') navigate({ view: 'contact', channel, screen: 'reader' })
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="SMS message"]')?.focus())
      }
    }} />}

    <Modal isOpen={leaveSmsOpen} onClose={() => setLeaveSmsOpen(false)} ariaLabel="Discard message and go back" size="sm"><ModalHeader title="Go back to Communications?" onClose={() => setLeaveSmsOpen(false)} /><ModalBody>Going back to Communications will discard the current message</ModalBody><ModalFooter><Button variant="secondary" onClick={() => setLeaveSmsOpen(false)}>Cancel</Button><Button onClick={leaveSms}>Continue</Button></ModalFooter></Modal>
    {location.channel === 'email' && location.view !== 'contacts' && emailLoading && <CommunicationsSkeleton />}
    {notice && <p role="status" style={{ ...meta, marginTop: spacing.xl }}>{notice}</p>}
  </PageContainer>
}
