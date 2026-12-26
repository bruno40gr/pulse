'use client'

import { currentStudentEnrollments } from '@/lib/contact-subscriptions'
import type { InvoiceService, SubscriptionChange } from '@/lib/contact-billing'
import { Plus, X } from 'lucide-react'
import { NotificationCard } from '@/components/ui/NotificationCard'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, Input, Select, SlidePanelHeader, SlidePanelTabBar, Textarea } from '@/components/ui'
import type { Contact } from '@/app/dashboard/contacts/page'
import { BillingFundingSummary } from './BillingFundingSummary'
import { LessonSummary } from '@/components/ui/LessonSummary'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { AccountWorkspace, InlineWorkspaceContext } from '@/components/academy/content-studio-prototype/students/AccountWorkspace'
import { TuitionReview } from './TuitionReview'
import { SubscriptionEditor } from '@/components/academy/content-studio-prototype/students/SubscriptionEditor'
import { AddMethod, BillingPayers } from './BillingPayers'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { RecordPayment } from './RecordPayment'
import { BillingViews, UpcomingTuition, money, type BillingHistory } from './BillingViews'
import s from './Billing.module.css'
import { Tabs } from '@/components/ui/Tabs'
import { billingPayers, cents, remaining, billingFigures, validCharge, validDetail, type InvoiceDetail, type BillingAccount, type BillingArrangement, type Charge } from '@/lib/contact-billing'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { colors, spacing, typography } from '@/lib/tokens'

const dateLabel = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())

type MonthlyOffer = { service: string; plan: string; level: string; minutes: number; title: string; levelName: string; priceCents: number;
  cadence: string; basis: string; firstPeriod: string }

function SubscriptionMigration({ plan, choices, schedule, catalogue, current, native }: {
  native?: { invoices: Charge[]; open: (id: string) => void }
  catalogue?: string; current?: { level?: string | number | null; duration?: string | number | null }
  plan: BillingArrangement; choices: SubscriptionChange[]; schedule?: (change: SubscriptionChange) => void
}) {
  const [target, setTarget] = useState('')
  const [revision, setRevision] = useState<number>()
  const [offers, setOffers] = useState<MonthlyOffer[] | null>()
  useEffect(() => {
    if (!catalogue) return
    const cancel = new AbortController()
    const params = new URLSearchParams(catalogue.split('?')[1])
    fetch(catalogue, { cache: 'no-store', signal: cancel.signal }).then(async response => {
      const body = await response.json()
      if (!response.ok || body.canWrite !== false || body.unavailable || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
        ['tenant', 'account', 'student', 'enrollment'].some(field => params.get(field) !== body[field]) ||
        !Array.isArray(body.options) || !body.options.every((item: MonthlyOffer) => item &&
          [item.service, item.plan, item.level, item.title, item.levelName, item.cadence, item.basis, item.firstPeriod]
            .every(v => typeof v === 'string' && v.trim()) &&
          ['Fixed amount', 'Per scheduled lesson'].includes(item.basis) &&
          Number.isInteger(item.minutes) && item.minutes > 0 && Number.isSafeInteger(item.priceCents) && item.priceCents >= 0)) {
        throw Error('Subscription options unavailable.')
      }
      if (!cancel.signal.aborted) { setRevision(body.revision); setOffers(body.options) }
    }).catch(() => { if (!cancel.signal.aborted) setOffers(null) })
    return () => cancel.abort()
  }, [catalogue])
  if (catalogue && offers === undefined) return <LoadingSkeleton label="Loading subscription options" />
  const options = (offers ?? []).filter(item => item.title.toLowerCase() !== plan.title.trim().toLowerCase() ||
    item.minutes !== Number(current?.duration) || (item.level !== `level${current?.level}` && item.levelName !== String(current?.level)))
  const key = (item: MonthlyOffer) => JSON.stringify([item.service, item.plan, item.level, item.minutes])
  const preview = options.find(item => key(item) === target)
  const pending = plan.scheduledChange
  const choice = pending ?? choices.find(item => item.subscriptionId === target)
  const label = (item: SubscriptionChange) => `${item.title} · Level ${item.level} · ${item.duration} min`
  return <DenseSectionPanel title={native ? plan.title : "Change subscription"} actions={!native && !pending &&
    <Button type="button" disabled={!choice || !schedule} onClick={() => choice && schedule?.(choice)}>Schedule change</Button>}>
    <FieldGrid columns={1}>
      {pending ? <DetailField label="New subscription" value={label(pending)} /> :
        <Select label="New subscription" value={target} disabled={!choices.length && !options.length} onChange={event => setTarget(event.target.value)}>
          <option value="">{choices.length || options.length ? 'Choose subscription' : 'Unavailable'}</option>
          {options.map(item => <option key={key(item)} value={key(item)}>{item.title} · {item.levelName} · {item.minutes} min</option>)}
          {choices.map(item => <option key={item.subscriptionId} value={item.subscriptionId}>{label(item)}</option>)}
        </Select>}
      {native ? (preview && catalogue && revision !== undefined ?
        <TuitionReview key={target} catalogue={catalogue} revision={revision} offer={preview} invoices={native.invoices} open={native.open} /> :
        !options.length && <Notice>No alternative subscription plans are available.</Notice>) : <>
      <FieldGrid>
        <DetailField label={plan.frequency?.includes('(estimate)') ? 'Estimated rate' : 'Current price'} value={[money(plan.priceCents ?? null), plan.frequency].filter(Boolean).join(' · ')} />
        <DetailField label={preview?.basis === 'Per scheduled lesson' ? 'New price per lesson' : 'New monthly price'}
          value={money(choice?.priceCents ?? preview?.priceCents ?? null)} />
      </FieldGrid>
      <DetailField label="Effective date" value={choice ? new Date(`${choice.effectiveFrom}T12:00:00Z`).toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
      }) : 'Unavailable'} />
      </>}
    </FieldGrid>
  </DenseSectionPanel>
}
const theme = {
  '--sheet': colors.surface, '--line': colors.border, '--quiet': colors.textSecondary, '--ground': colors.surfaceMuted,
  '--table-row-hover': colors.tableRowHover,
  '--gap': spacing.xl, '--base': typography.sizeBase, '--small': typography.sizeSm,
} as CSSProperties
const stack = { display: 'grid', minWidth: 0, gap: spacing.lg }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: spacing.md }
const columns = { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: spacing.sm }

const tabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'invoices', label: 'Invoices' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'arrangements', label: 'Payers & plans' },
]

export type BillingDrafts = { invoice?: InvoiceDraft; payment?: { id: string; value: string }; manual?: import('./RecordPayment').PaymentDraft; scopes?: Record<string, BillingDrafts> }
type InvoiceDraft = { id: string; learner: string; payer: string; lines: { description: string; quantity: string; rate: string }[]; fields: InvoiceDetail['fields']; message: string; credit: string; discount?: string; due: string }
type Props = {
  profilePlan?: { student: string; enrollment: string }
  onPlanAccess?: (scope: string) => void
  localReview?: ReturnType<typeof import('@/lib/academy/kim-billing-session').createKimBillingSession>
  drafts?: BillingDrafts; initialTab?: 'overview' | 'arrangements' | 'transactions'; contactName?: string; back?: () => void; onViewFunding?: () => void
  people?: Contact[]; tenant: string; account: string; student?: string; compact?: boolean
}

export function ContactBilling(props: Props) {
  if (props.localReview && (props.tenant !== 'preview' || props.account !== 'preview:kim')) throw Error('Invalid review scope.')
  return <AccountBilling key={[props.tenant, props.account, props.student, props.profilePlan?.student, props.profilePlan?.enrollment, !!props.localReview].join('/')} {...props} />
}

function AccountBilling({ tenant, account, student, compact, profilePlan, onPlanAccess, contactName, back, onViewFunding, people = [], drafts, initialTab = 'overview', localReview }: Props) {
  const url = '/api/contacts/billing?' + new URLSearchParams({ tenant, account })
  const [data, setData] = useState<BillingAccount>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<'summary' | 'add'>('summary')
  const mobile = useMediaQuery('(max-width: 960px)')
  const narrow = useMediaQuery('(max-width: 980px)')
  const [documentId, setDocumentId] = useState('')
  const [histories, setHistories] = useState<Record<string, BillingHistory>>({})
  const positions = useRef(new Map<string, { top: number; left: number; preview: number }>())
  const [selectedStudent, setFilter] = useState(student || '')
  const filter = data?.partialAsOf ? '' : selectedStudent
  const [tab, setTab] = useState<string>(initialTab)
  const scroll = useRef<HTMLDivElement>(null)
  const [paymentTarget, setPaymentTarget] = useState<string | null>(null)
  const payerFormId = useId()
  const [addingCard, setAddingCard] = useState(false)
  const [editingArrangement, setEditingArrangement] = useState<string>()
  const [arrangementPayer, setArrangementPayer] = useState('')
  const [arrangementMethod, setArrangementMethod] = useState('')
  const pending = useRef(false)
  const history = histories[filter] ?? {}
  const remember = (patch: BillingHistory, key = filter) => setHistories(previous => ({
    ...previous, [key]: { ...previous[key], ...patch },
  }))
  const positionKey = JSON.stringify([filter, tab, editingArrangement])
  const reviewPlans = data?.canOpenBillingForms === true && !data.canWrite && !!data.partialAsOf && !data.unavailable
  useEffect(() => {
    if (!onPlanAccess) return
    onPlanAccess(reviewPlans ? JSON.stringify([tenant, account, student]) : '')
    return () => onPlanAccess('')
  }, [onPlanAccess, reviewPlans, tenant, account, student])
  const ready = !!data
  useLayoutEffect(() => {
    const pane = scroll.current
    if (!pane) return
    const table = pane.querySelector<HTMLElement>('[role="table"] > div:last-child')
    const saved = positions.current.get(positionKey)
    if (saved) {
      pane.scrollTop = saved.top
      if (table) table.scrollLeft = saved.left
      const preview = pane.querySelector<HTMLElement>(`.${s.reader}`)
      if (preview) preview.scrollTop = saved.preview
    }
    function capture() {
      if (!pane) return
      positions.current.set(positionKey, { top: pane.scrollTop, left: table?.scrollLeft ?? 0,
        preview: pane.querySelector<HTMLElement>(`.${s.reader}`)?.scrollTop ?? 0 })
    }
    pane.addEventListener('scroll', capture, true)
    return () => pane.removeEventListener('scroll', capture, true)
  }, [positionKey, ready])
  const scope = filter || 'account'
  if (drafts && !drafts.scopes) drafts.scopes = {}
  if (drafts?.scopes && !drafts.scopes[scope]) drafts.scopes[scope] = {}
  const formDrafts = data?.canWrite ? drafts?.scopes?.[scope] : undefined

  useEffect(() => {
    if (localReview) {
      setData(localReview.read())
      return
    }
    const cancel = new AbortController()
    fetch(url, { cache: 'no-store', signal: cancel.signal }).then(async response => {
      const result = await response.json()
      if (cancel.signal.aborted) return
      if (response.ok) setData(result)
      else setError(response.status === 403 ? 'Billing access required.' : 'Could not load billing.')
    }).catch(() => { if (!cancel.signal.aborted) setError('Could not load billing.') })
    return () => cancel.abort()
  }, [url, retry, localReview])

  async function submit(action: object) {
    if (!data?.canWrite) throw Error('Changes unavailable.')
    if (localReview) return { ok: true, result: localReview.save({ ...action }) }
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
    return { ok: response.ok, result: await response.json() }
  }

  async function manage(action: Record<string, unknown>) {
    if (pending.current || !data?.canWrite || (action.kind === 'append-field' ? !data.canAppendFields : !data.payerContacts || !data.canEditArrangements)) throw Error('Changes unavailable.')
    pending.current = true
    setBusy(true)
    try {
      const { ok, result } = await submit(action)
      if (!ok) throw Error(result.error || 'Could not save changes.')
      setData(result)
    } finally { pending.current = false; setBusy(false) }
  }

  async function save(action: object, message: string, invoice?: Charge) {
    if (pending.current || !data?.canWrite) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { ok, result } = await submit(action)
      if (!ok) return setError(result.error || 'Check your changes.')
      setData(result)
      closePlan()
      if (invoice) {
        if (formDrafts) delete formDrafts.invoice
        if (filter && filter !== invoice.student) setFilter(invoice.student || '')
        remember({ invoice: invoice.id, status: '' }, filter ? invoice.student || '' : '')
        if (narrow) setDocumentId(invoice.id)
        scroll.current?.scrollTo(0, 0)
      } else if (paymentTarget !== null && formDrafts) delete formDrafts.manual
      setPaymentTarget(null)
      setMode('summary')
      if (paymentTarget !== null) scroll.current?.scrollTo(0, 0)
      setNotice(message)
    } catch {
      setError('Save could not be confirmed. Retry here or check billing before entering it again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function openInvoice(id: string) {
    if (tab === 'invoices') {
      remember({ invoice: id })
      const saved = positions.current.get(positionKey)
      if (saved && history.invoice !== id) saved.preview = 0
    }
    if (tab !== 'invoices' || narrow) setDocumentId(id)
    setNotice('')
  }
  const scopedPeople = people.filter(p => p.tenant_id === tenant && p.account_id === account && p.student_id)
  const students = data?.unavailable ? scopedPeople.map(p => ({ id: p.student_id ?? '', name: [p.first_name, p.last_name].join(' ').trim() })) : data?.students ?? []
  const header = !compact && back && <SlidePanelHeader profileHeight compact={mobile} title={profilePlan ? 'Edit subscription' : 'Billing'}
    breadcrumbs={contactName ? [{ label: contactName, onClick: back }] : undefined}
    breadcrumbPlacement="subtitle"
    titleSize={mobile ? typography.sizeLg : typography.size2xl}
    headingLevel="h1" onClose={back} />
  if (!data && !error) return <>{header}<LoadingSkeleton label="Loading billing" /></>
  if (!data && compact && error === 'Billing access required.') return null
  if (!data) return <>{header}<DenseSectionPanel title="Billing"><div role="alert">{error}</div>
    {error !== 'Billing access required.' && <Button variant="secondary" onClick={() => { setError(''); setRetry(retry + 1) }}>Retry</Button>}
  </DenseSectionPanel></>

  const charges = (data.charges ?? []).filter(c => !filter || c.student === filter)
  const { outstanding, overdue, first, second } = billingFigures(data, charges, today())
  const change = (next: typeof mode) => { setError(''); setNotice(''); setMode(next) }
  const studentName = (id: string | null) => students.find(s => s.id === id)?.name ||
    scopedPeople.find(p => p.student_id === id)?.first_name || (id ? 'Former student' : data.name)
  // Imported invoices belong to the account. Profile subscriptions have their own student links.
  const planPeople = data.partialAsOf || data.unavailable ? scopedPeople : people
  const planStudents = data.partialAsOf ? planPeople.map(p => ({ id: p.student_id ?? '', name: [p.first_name, p.last_name].join(' ').trim() })) : students
  const subscriptions = planStudents.filter(s => !filter || filter === s.id).flatMap(s =>
    currentStudentEnrollments(planPeople.find(p => p.student_id === s.id)?.profile_enrollments ?? []).map(e => ({
      ...e, studentId: s.id, name: s.name, label: e.instrument || e.session_name || e.plan_name || 'Subscription',
    })))
  const arrangements: BillingArrangement[] = data.arrangements?.filter(item => !filter || item.student === filter) ?? []
  const rows: (BillingArrangement & { reviewedPayer?: string; historicalRate?: number })[] = [...arrangements]
  for (const sub of subscriptions) {
    if (!arrangements.some(a => a.student === sub.studentId && a.subscriptionId === sub.id)) {
      const evidence = data.partialAsOf && !data.canWrite ? data.reviewedPlans?.find(plan =>
        plan.student === sub.studentId && plan.enrollment === sub.id) : undefined
      const nativeRate = data.outlook?.find(row => row.student === sub.studentId && row.enrollment === sub.id)
      rows.push({ id: `${sub.studentId}/${sub.id}`, subscriptionId: sub.id, student: sub.studentId, title: sub.label,
        priceCents: nativeRate?.rate, frequency: nativeRate?.unit && 'Per ' + nativeRate.unit + (nativeRate.provisional ? ' (estimate)' : ''),
        reviewedPayer: evidence?.payerName, historicalRate: evidence?.priceCents })
    }
  }
  function lesson(item: BillingArrangement) {
    const sub = subscriptions.find(e => e.studentId === item.student && e.id === item.subscriptionId)
    if (!sub) return <span>{item.title}<small>{item.description}</small>
      {item.scheduledChange && <small>{dateLabel(item.scheduledChange.effectiveFrom)}: {item.scheduledChange.title} · Level {item.scheduledChange.level} · {item.scheduledChange.duration} min</small>}</span>
    const plan = sub.plan_name || sub.session_name
    return <span><LessonSummary part="identity" instrument={sub.label} level={sub.level} plan={plan} />
      <small><LessonSummary part="details" format={sub.service_type} duration={sub.duration} plan={plan} /></small></span>
  }
  // Form choices never change source attribution or imply a funding assignment.
  const openOnly = data.canOpenBillingForms === true && !data.canWrite
  const holders = openOnly ? [...new Map(scopedPeople.flatMap(p => (p.account_holders ?? []).flatMap(h =>
    h.account_id === account && h.person_id && h.name?.trim()
      ? [[h.person_id, { id: h.person_id, name: h.name.trim() }] as const] : []))).values()] : []
  const formData = openOnly ? { ...data, holders, payerContacts: holders, students: planStudents } : data
  const record = (invoice = '') => {
    setError('')
    setNotice('')
    if (openOnly || (data.canWrite && data.manualPayments)) setPaymentTarget(invoice)
  }
  const canManage = data.canWrite && data.canEditArrangements && !!data.payerContacts
  const pay = (openOnly || (data.canWrite && data.manualPayments)) && outstanding !== null && outstanding > 0 && <Button disabled={busy} onClick={() => record()}>{openOnly || canManage ? 'Take payment' : 'Record payment'}</Button>
  const payers = billingPayers(formData)
  const nativePlan = (item: BillingArrangement) => !localReview && !data.partialAsOf &&
    data.nativeReviewPlans?.some(row => row.student === item.student && row.enrollment === item.subscriptionId)
  const canOpen = (item: BillingArrangement) => nativePlan(item) || reviewPlans || (!!canManage && arrangements.includes(item))
  const learnerName = (item: BillingArrangement) => planStudents.find(s => s.id === item.student)?.name || studentName(item.student)
  function closePlan() {
    setAddingCard(false)
    setEditingArrangement(undefined)
    setArrangementPayer('')
    setArrangementMethod('')
  }
  function openPlan(item: BillingArrangement) {
    if (busy || !canOpen(item)) return
    change('summary')
    setEditingArrangement(item.id)
    const payer = !reviewPlans && payers.find(p => p.id === item.payerId)
    setArrangementPayer(payer ? payer.id : '')
    setArrangementMethod(payer && formData.paymentMethods?.some(m => !m.status && m.payerId === payer.id && m.id === item.methodId) ? item.methodId || '' : '')
  }
  const active = profilePlan
    ? reviewPlans && !localReview ? rows.find(item => item.student === profilePlan.student && item.subscriptionId === profilePlan.enrollment) : undefined
    : rows.find(item => item.id === editingArrangement && canOpen(item))
  const selected = subscriptions.find(e => e.studentId === active?.student && e.id === active?.subscriptionId)
  const cards = reviewPlans ? [] : data.paymentMethods?.filter(m => !m.status && m.payerId === arrangementPayer) ?? []
  const selectedPayer = payers.find(p => p.id === arrangementPayer)
  const canAssign = !!canManage && !!active && !busy && !!selectedPayer && cards.some(m => m.id === arrangementMethod)
  const assignment = active && <form id={payerFormId} style={stack} onSubmit={event => {
    event.preventDefault()
    if (canAssign) void save({ kind: 'arrangement', id: active.id, payerId: arrangementPayer, methodId: arrangementMethod }, 'Billing arrangement saved.')
  }}>
    <FieldGrid><Select label="Payer" value={arrangementPayer} onChange={event => { setArrangementPayer(event.target.value); setArrangementMethod('') }}>
      <option value="">Choose payer</option>{payers.map(holder => <option key={holder.id} value={holder.id}>{holder.name}</option>)}
    </Select><Select label="Payment method" value={arrangementMethod} onChange={event => setArrangementMethod(event.target.value)}>
      <option value="">Choose payment method</option>{cards.map(method => <option key={method.id} value={method.id}>{method.label}</option>)}
    </Select></FieldGrid>
    <div><Button type="button" variant="secondary" size="sm" disabled={!selectedPayer || busy}
      onClick={() => setAddingCard(true)}>Add payment method</Button></div>
  </form>
  const native = !!active && nativePlan(active)
  const catalogue = active && (native || (reviewPlans && !localReview && data.canReadSubscriptionRates === true &&
    data.reviewedPlans?.some(item => item.student === active.student && item.enrollment === active.subscriptionId)))
    ? `${url}&${new URLSearchParams({ subscriptionRate: 'options', student: active.student, enrollment: active.subscriptionId })}` : undefined
  const subscriptionEditor = native && active
    ? <SubscriptionMigration native={{ invoices: charges.filter(c => !c.draft && c.student === active.student),
        open: id => { closePlan(); setTab('invoices'); remember({ invoice: id, status: '' }); openInvoice(id) } }} key={catalogue} plan={active} catalogue={catalogue} current={selected} choices={[]} />
    : active && <>
      <SubscriptionEditor extended paymentFormId={payerFormId} payer={assignment} disablePayer={!canAssign}
        migration={<SubscriptionMigration key={catalogue ?? active.id} plan={active} catalogue={catalogue} current={selected}
          choices={localReview && canManage ? localReview.replacements(active.id) : []}
          schedule={localReview && canAssign && !addingCard && active.payerId === arrangementPayer && active.methodId === arrangementMethod
            ? change => void save({ kind: 'migrate', id: active.id, student: active.student, subscriptionId: active.subscriptionId,
              payerId: active.payerId, methodId: active.methodId, target: change.subscriptionId, priceCents: change.priceCents,
              effectiveFrom: change.effectiveFrom }, 'Subscription change scheduled.') : undefined} />}
        student={learnerName(active)} enrollment={{ program: active.title, ...(reviewPlans ? {
          level: [1, 2, 3].find(n => String(n) === String(selected?.level)),
          duration: [30, 45, 60].find(n => String(n) === String(selected?.duration)),
          teacher: selected?.teacher_assignment_needs_review ? undefined : selected?.instructor || undefined,
          regularTime: selected?.lesson_day && selected.lesson_time ? `${selected.lesson_day} at ${selected.lesson_time}` : undefined,
          status: selected?.status || undefined,
        } : active.lesson) }} />
      {addingCard && selectedPayer && <AddMethod payer={selectedPayer} busy={busy} manage={canManage ? manage : undefined}
        close={() => setAddingCard(false)} saved={id => { setArrangementMethod(id); setAddingCard(false) }} />}
  </>
  const payerNames = openOnly ? holders.map(h => h.name) : [...new Set([...(payers.map(holder => holder.name) ?? []), ...people.flatMap(p => (p.account_holders ?? []).flatMap(h =>
    (!h.account_id || h.account_id === account) && h.name?.trim() ? [h.name.trim()] : []))])]
  const missing = <div role="status">Invoice and payment records aren’t connected yet.</div>
  const closePayment = () => { setPaymentTarget(null); setError('') }
  const paymentForm = paymentTarget !== null && <RecordPayment embedded={!!documentId} data={formData} manage={canManage ? manage : undefined} drafts={formDrafts} selected={paymentTarget} student={filter || null} payers={payerNames}
      chargeCard={localReview && canManage ? payment => {
        try {
          setData(localReview.post({ ...payment, kind: 'payment', date: today() }))
          if (formDrafts) delete formDrafts.manual
          closePayment()
          scroll.current?.scrollTo(0, 0)
          setNotice(`Payment successful · ${money(payment.cents)}`)
        } catch { setError('Check the invoice, amount and card.') }
      } : undefined}
      charges={charges} studentName={studentName} busy={busy} error={error} submit={save}
      close={closePayment} />
  const messages = <>
    {!documentId && paymentForm}
    {!documentId && notice && <Notice variant="success">{notice}</Notice>}
    {!documentId && error && paymentTarget === null && mode !== 'add' && <div role="alert" style={{ color: colors.error }}>{error}</div>}
    {mode === 'add' && <ChargeForm catalogue={localReview ? undefined : url + '&invoiceServices=1'} discounts={openOnly || !!localReview} error={error} drafts={formDrafts} data={formData} student={filter} busy={busy} cancel={() => change('summary')}
      submit={charge => save({ ...charge, kind: 'create' }, charge.draft ? 'Draft saved.' : 'Invoice issued for ' + money(remaining(charge)) + '.', charge)} />}
  </>
  if (profilePlan) return <>{header}<div style={theme} className={s.root}>
    <div className={s.scroll}><div className={s.body}>
      {subscriptionEditor || <div role="alert">Subscription unavailable.</div>}
    </div></div>
  </div></>
  if (compact) return <div style={stack}>
    {messages}
    <DenseSectionPanel title="Account balance" actions={pay} headerAlignment="center" contentStyle={stack}>
      {data.unavailable ? missing : <>
        <div style={columns}>
          <NotificationCard fullWidth tone={(outstanding ?? 0) > 0 ? 'danger' : 'neutral'} label={first} value={money(outstanding)} />
          <NotificationCard fullWidth tone={(overdue ?? 0) > 0 ? 'danger' : 'neutral'} label={second} value={money(overdue)} />
        </div>
        <DetailField label="Unpaid invoices" value={outstanding === null ? 'Unavailable' : String(charges.filter(c => (remaining(c) ?? 0) > 0).length)} />
      </>}
      <UpcomingTuition data={data} filter={filter} studentName={studentName} day={today()} compact />
    </DenseSectionPanel>
  </div>
  const go = (next: string) => {
    closePlan()
    setTab(next)
    change('summary')
  }
  return <>{header}<div style={theme} className={s.root}>
    <SlidePanelTabBar isMobile={mobile} style={{ padding: '0 clamp(16px, 4vw, 80px)', gap: spacing.sm }}>
      {students.length > 1 ? <Select aria-label="Billing student" controlSize="toolbar" fullWidth={false}
        wrapperStyle={{ alignSelf: 'center', width: 'fit-content', flexShrink: 0 }}
        value={filter} onChange={event => {
          closePlan(); setDocumentId(''); setFilter(event.target.value); change('summary')
        }}>
        <option value="">All students</option>
        {students.map(st => <option key={st.id} value={st.id}>{st.name}</option>)}
      </Select> : students.length === 1 ? <span style={{ alignSelf: 'center', color: colors.textSecondary, fontSize: typography.sizeSm, whiteSpace: 'nowrap', flexShrink: 0 }}>{students[0].name}</span> : null}
      <Tabs scrollable ariaLabel="Billing sections" items={tabs} activeKey={tab} onChange={go}
        style={{ flex: 1, borderBottom: 'none', alignSelf: 'stretch' }} />
    </SlidePanelTabBar>
    <div className={s.scroll} key={positionKey} ref={scroll}><div className={s.body}>
      {messages}
      {tab === 'arrangements' ? active ? <InlineWorkspaceContext.Provider value={true}>
        <AccountWorkspace title={native ? 'Review subscription change' : 'Edit subscription'} accountName={learnerName(active)} backLabel="Payers & plans" onBack={closePlan}>
          {subscriptionEditor}
        </AccountWorkspace>
      </InlineWorkspaceContext.Provider> : <div className={s.stack} style={{ gap: spacing['3xl'] }}>
        {(openOnly || canManage) && <BillingPayers data={formData} manage={canManage ? manage : undefined} busy={busy} />}
        <section style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
        <SectionTitle as="h2" variant="card">Subscription billing</SectionTitle>
        <ResponsiveDataTable rows={rows} getRowKey={item => item.id} ariaLabel="Subscription billing" minDesktopWidth={920}
          stickyHeader={false} emptyContent={(data.partialAsOf || data.unavailable) && (!planPeople.length || planPeople.some(p => (!filter || p.student_id === filter) && !p.profile_enrollments)) ? 'Unavailable' : 'No current subscriptions'} columns={[
            { id: 'plan', header: 'Subscription', width: '1.5fr', render: lesson },
            { id: 'student', header: 'Student', width: '1fr', render: item => planStudents.find(s => s.id === item.student)?.name || studentName(item.student) },
            { id: 'price', header: 'Price', width: '1fr', render: item => item.priceCents === undefined && item.historicalRate !== undefined
              ? <span>Opus reference <small>{money(item.historicalRate)}</small></span> : money(item.priceCents ?? null) },
            { id: 'frequency', header: 'Frequency', width: '1fr', render: item => item.frequency || 'Unavailable' },
            { id: 'payer', header: 'Payer', width: '1fr', render: item => item.reviewedPayer || payers.find(h => h.id === item.payerId)?.name || 'Unavailable' },
            { id: 'method', header: 'Payment method', width: '1.2fr', render: item => data.paymentMethods?.find(m => m.id === item.methodId && m.payerId === item.payerId)?.label || 'Unavailable' },
            { id: 'next', header: 'Next invoice', width: '1.2fr', render: item => item.nextInvoice ? `${money(item.nextInvoice.cents)} · ${dateLabel(item.nextInvoice.date)}` : 'Unavailable' },
            { id: 'edit', header: '', width: reviewPlans || canManage || rows.some(nativePlan) ? '9rem' : '0fr', render: item => nativePlan(item) ?
              <Button variant="secondary" size="sm" disabled={busy} aria-label={`Review change: ${item.title} for ${learnerName(item)}`} onClick={() => openPlan(item)}>Review change</Button> : canOpen(item) &&
              <Button variant="secondary" size="sm" disabled={busy} aria-label={`Edit subscription: ${item.title} for ${learnerName(item)}`} onClick={() => openPlan(item)}>Edit subscription</Button> },
          ]} />
        </section>
        {!localReview && <BillingFundingSummary tenant={tenant} account={account} people={people} students={students} filter={filter} onView={onViewFunding} />}
      </div> : <BillingViews manage={manage} history={history} remember={remember} openInvoice={openInvoice}
        refunds={localReview && canManage ? { available: localReview.refundable, submit: event => {
          setData(localReview.post({ ...event, kind: 'refund', date: today() }))
          setNotice(`${money(event.cents)} refunded`)
        } } : undefined}
        documentId={documentId} closeDocument={paymentTarget !== null ? closePayment : () => { setDocumentId(''); setError('') }} theme={theme} narrow={narrow}
        payment={documentId && paymentTarget !== null ? paymentForm : null} notice={notice} error={error} data={data} charges={charges}
        filter={filter} tab={tab} currentDay={today()} today={data.partialAsOf ?? today()} studentName={studentName} busy={busy} pay={pay} record={record}
        create={() => change('add')} issue={id => save({kind:'issue', id}, 'Invoice issued.')} />}
    </div></div>
  </div></>
}

function ChargeForm({ catalogue, discounts, error, data, student, busy, cancel, submit, drafts }: {
  catalogue?: string; discounts: boolean; error: string; data: BillingAccount; student?: string; busy: boolean; cancel: () => void; submit: (charge: Charge) => void; drafts?: BillingDrafts
}) {
  const payers = billingPayers(data)
  const [id] = useState(() => drafts?.invoice?.id || crypto.randomUUID())
  const [learner, setLearner] = useState(drafts?.invoice?.learner ?? (data.students.find(s => s.id === student)?.id || ''))
  const [services, setServices] = useState<InvoiceService[]>([])
  const [serviceError, setServiceError] = useState(false)
  useEffect(() => {
    if (!catalogue) return
    const cancel = new AbortController()
    setServices([])
    setServiceError(false)
    fetch(catalogue, { cache: 'no-store', signal: cancel.signal }).then(async response => {
      const result = await response.json()
      if (!response.ok || !Array.isArray(result.services)) throw Error()
      if (!cancel.signal.aborted) setServices(result.services)
    }).catch(() => { if (!cancel.signal.aborted) setServiceError(true) })
    return () => cancel.abort()
  }, [catalogue])
  const prices = [
    ...services.map(s => ({ ...s, id: `service:${s.id}`, note: '' })),
    ...(data.arrangements ?? []).flatMap(a => a.student === learner && a.priceCents != null && a.priceCents > 0
      ? [{ id: `plan:${a.id}`, description: a.title, cents: a.priceCents, note: a.frequency }] : []),
    ...(data.products ?? []).map(p => ({ id: `product:${p.id}`, description: p.name, cents: p.cents, note: '' })),
  ].map(p => ({
    ...p, option: [p.description, p.cents === null ? 'Enter rate' : money(p.cents), p.note].filter(Boolean).join(' · '),
  }))
  const blank = { description: '', quantity: '1', rate: '' }
  const [lines, setLines] = useState(drafts?.invoice?.lines ?? [blank])
  const [fields, setFields] = useState<InvoiceDetail['fields']>(drafts?.invoice?.fields ?? [])
  const [message, setMessage] = useState(drafts?.invoice?.message ?? '')
  const [payer, setPayer] = useState(drafts?.invoice?.payer ?? (data.canSelectPayer ? payers[0]?.id || '' : ''))
  const [discount, setDiscount] = useState(discounts ? drafts?.invoice?.discount ?? '' : '')
  const [credit, setCredit] = useState(drafts?.invoice?.credit ?? '')
  const [due, setDue] = useState(drafts?.invoice?.due ?? today)
  useEffect(() => {
    if (drafts) drafts.invoice = { id, learner, payer, lines, fields, message, credit, discount, due }
  }, [drafts, id, learner, payer, lines, fields, message, credit, discount, due])
  const detail = { fields, message, lines: lines.map(l => ({ description: l.description.trim(), quantity: /^\d+$/.test(l.quantity) ? Number(l.quantity) : NaN, rate: cents(l.rate) })) }
  const total = detail.lines.reduce((sum, l) => sum + l.rate * l.quantity, 0)
  const charge = { id, student: learner || null, description: detail.lines[0].description, cents: total, credit: cents(credit || '0'), paid: 0, due, draft: false,
    ...(discounts && discount ? { discount: cents(discount) } : {}),
    ...(payer ? { payerId: payer } : {}),
    ...(data.detailed ? { detail } : {}) }
  const valid = validCharge(charge) && validDetail(detail, total)
  const duplicate = valid && data.charges.some(c => c.student === charge.student && c.description.toLowerCase() === charge.description.toLowerCase() && c.cents === total)
  const [showCredit, setShowCredit] = useState(!!credit)
  const [showMessage, setShowMessage] = useState(!!message)
  const form = useRef<HTMLDivElement>(null)
  function focusAdded(field: string, index = 0) {
    requestAnimationFrame(() => {
      const control = form.current?.querySelectorAll<HTMLElement>(`[data-invoice="${field}"]`)[index]
      control?.focus({ preventScroll: true })
      control?.scrollIntoView({ block: 'center' })
    })
  }
  const close = () => { if (!busy) cancel() }
  return <Modal isOpen size="lg" layout="fixed" ariaLabel="Create invoice" onClose={close}>
    <ModalHeader title="Create invoice" onClose={close} />
    <div style={{ ...row, padding: `${spacing.md} ${spacing.xl}`, gap: spacing.sm }}>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setShowCredit(true); focusAdded('credit') }}>
        {!showCredit && <Plus size={15} aria-hidden="true" />}{showCredit ? 'Edit credit' : 'Add credit'}
      </Button>
      {data.detailed && <Button size="sm" variant="secondary" disabled={busy || fields.length >= 10} onClick={() => {
        setFields([...fields, { label: '', value: '' }]); focusAdded('label', fields.length)
      }}><Plus size={15} aria-hidden="true" />Add custom field</Button>}
      {data.detailed && <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setShowMessage(true); focusAdded('message') }}>
        {!showMessage && <Plus size={15} aria-hidden="true" />}{showMessage ? 'Edit message' : 'Add message'}
      </Button>}
    </div>
    <ModalBody style={{ paddingTop: spacing.sm }}>
      <div ref={form} style={stack}>
        <FieldGrid>
        {(data.canOpenBillingForms || (data.canSelectPayer && !!payers.length)) && <Select label="Bill to" disabled={busy || !payers.length} value={payer} onChange={event => setPayer(event.target.value)}>{data.canOpenBillingForms && <option value="">Choose payer</option>}{payers.map(holder => <option key={holder.id} value={holder.id}>{holder.name}</option>)}</Select>}
        {data.students.length > 0 && <Select label="Student" disabled={busy} value={learner} onChange={e => setLearner(e.target.value)}>
          <option value="">Entire account</option>{data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>}
        </FieldGrid>
        <Input label="Due date" type="date" disabled={busy} value={due} onChange={e => setDue(e.target.value)} />
        {serviceError && <span role="status">Couldn’t load services. Enter the description and rate manually.</span>}
        {lines.map((l, i) => {
          const edit = (patch: Partial<typeof blank>) => setLines(lines.map((v, j) => i === j ? { ...v, ...patch } : v))
          const amount = detail.lines[i].rate * detail.lines[i].quantity
          const descriptionId = `${id}-description-${i}`
          return <DenseSectionPanel key={i} title={`Line item ${i + 1}`} contentStyle={stack} headerAlignment="center"
            actions={i === 0 ? data.detailed && lines.length < 30 && <Button type="button" size="sm" variant="secondary" disabled={busy}
              onClick={() => { setLines([...lines, blank]); focusAdded('line', lines.length) }}>
              <Plus size={15} aria-hidden="true" />Add line item</Button> : <div style={row}>
              {Number.isFinite(amount) && <strong>{money(amount)}</strong>}
              <Button type="button" variant="ghost" disabled={busy} aria-label={`Remove line item ${i + 1}`}
                onClick={() => setLines(lines.filter((_, j) => i !== j))}><X size={16} aria-hidden="true" /></Button>
            </div>}>
            <Input data-invoice="line" list={prices.length ? descriptionId : undefined} label="Description" placeholder={prices.length ? 'Select or enter a description' : undefined}
              disabled={busy} maxLength={120} value={l.description} onChange={e => {
                const description = e.target.value
                const match = prices.find(p => p.option === description)
                edit(match ? { description: match.description, rate: match.cents === null ? '' : (match.cents / 100).toFixed(2) } : { description })
              }} />
            <datalist id={descriptionId}>{prices.map(p => <option key={p.id} value={p.option} />)}</datalist>
            <FieldGrid>
              {data.detailed && <Input label="Quantity" inputMode="numeric" disabled={busy} value={l.quantity} onChange={e => edit({ quantity: e.target.value })} />}
              <Input label="Rate ($)" inputMode="decimal" disabled={busy} value={l.rate} onChange={e => edit({ rate: e.target.value })} />
            </FieldGrid>
          </DenseSectionPanel>
        })}
        {discounts && <Input label="Discount ($)" inputMode="decimal" disabled={busy} value={discount}
          error={discount && (!Number.isSafeInteger(cents(discount)) || cents(discount) >= total - charge.credit) ? 'Enter less than the invoice balance.' : undefined}
          onChange={e => setDiscount(e.target.value)} />}
        {showCredit && <Input data-invoice="credit" label="Credit ($)" inputMode="decimal" disabled={busy} value={credit} onChange={e => setCredit(e.target.value)} />}
        {data.detailed && fields.map((f, i) => <DenseSectionPanel key={i} unframed title={`Custom field ${i + 1}`} headerAlignment="center"
          actions={<Button type="button" variant="ghost" disabled={busy} aria-label={`Remove custom field ${i + 1}`}
            onClick={() => setFields(fields.filter((_, j) => i !== j))}><X size={16} aria-hidden="true" /></Button>}>
          <FieldGrid>{(['label', 'value'] as const).map(k => <Input key={k} data-invoice={k} label={k === 'label' ? 'Label' : 'Value'} disabled={busy} maxLength={k === 'label' ? 60 : 200}
            value={f[k]} onChange={e => setFields(fields.map((v, j) => i === j ? { ...v, [k]: e.target.value } : v))} />)}</FieldGrid>
        </DenseSectionPanel>)}
        {data.detailed && showMessage && <Textarea data-invoice="message" label="Message on invoice" rows={4} disabled={busy} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} />}
        {duplicate && <div role="alert">A similar invoice exists. Only continue for a separate purchase.</div>}
      </div>
    </ModalBody>
    <ModalFooter>
      {error && <div role="alert" style={{ width: '100%', color: colors.error }}>{error}</div>}
      <strong aria-live="polite" style={{ width: '100%', display: 'flex', justifyContent: 'space-between' }}>Invoice total<span>{money(total - charge.credit - (charge.discount ?? 0))}</span></strong>
      <Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button variant="secondary" disabled={!data.canWrite || busy || !valid} onClick={() => submit({ ...charge, draft: true })}>Save draft</Button>
      <Button disabled={!data.canWrite || busy || !valid} onClick={() => submit(charge)}>Issue invoice</Button>
    </ModalFooter>
  </Modal>
}
