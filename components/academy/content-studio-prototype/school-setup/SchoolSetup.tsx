'use client'

import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Clock, GraduationCap, MapPin, Menu, Pencil, Plus, Settings, Users, Wallet } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useSchoolNavigationGuard } from '@/lib/use-school-navigation-guard'
import { useIsMobile } from '@/lib/useMediaQuery'
import { useDialogLayer } from '@/lib/useDialogLayer'
import Image from 'next/image'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { EmptyState } from '@/components/academy/ui/EmptyState'
import { Select } from '@/components/ui/Select'
import { colors, typography } from '@/lib/tokens'
import { academyHoursDefaults, createDiscounts, formatAcademyHours, normalizePricing, pricingName, classPricesVary, removedPriceError, hasSchoolLevel, formatRows, savedServicePricing, serviceHasOwnPrice, missingLessonPrice, cloneCurriculum, createMaterials, createSetupData, defaultLevelNames, levelIds, lessonFormats, schedulingChoices, selection, serviceDefaults, setupAreas, mergeServiceValues, schoolLessonLengths, validateRooms, validateSetup, visibleFields, type ServiceBulkChanges, type SetupDiscount, type DiscountPolicy, type SetupCurriculum, type SetupMaterial, type SetupArea, type SetupExperience, type SetupRecord, type SetupRoom } from './setup-content'
import ServiceEditor from './ServiceEditor'
import EventTypeEditor from './EventTypeEditor'
import ServiceTable from './ServiceTable'
import CurriculumSection from './CurriculumSection'
import DiscountsPanel from './DiscountsPanel'
import LessonPricing from './DurationPricing'
import TeacherEditor from './TeacherEditor'
import type { BookingContext } from '@/lib/academy/academy-calendar-booking'
import RoomTable from './RoomTable'
import RoomsEditor from './RoomsEditor'
import LocationHours from './LocationHours'
import HeadlinerLogo from '@/components/academy/layout/HeadlinerLogo'
import ClosureTable from './ClosureTable'
import { policyEditorValues, validatePolicyDraft } from './policy-content'
import PolicyEditor from './PolicyEditor'
import AgreementsPanel from './AgreementsPanel'
import styles from './school-setup.module.css'
import WorkAreaNavigation from '@/components/layout/WorkAreaNavigation'
import { readCatalogueSettings, withCatalogueSettings, type CatalogueSettings } from '@/lib/academy/academy-catalogue-settings'

const icons: Record<string, typeof Settings> = {
  school: Settings, locations: MapPin, plans: Wallet, services: BookOpen,
  groupTypes: Users, eventTypes: CalendarDays, teachers: Users, policies: Settings,
}
const iconFor = (id: string) => icons[id] || Settings
const theme = { '--setup-cream': colors.cream, '--setup-ink': colors.espresso, '--setup-border': colors.border, '--setup-muted': colors.textSecondary, '--setup-surface': colors.surface, fontFamily: typography.fontSans } as CSSProperties
type Editor = { id: string; values: Record<string, string>; rooms: SetupRoom[]; curriculum: SetupCurriculum; materials: SetupMaterial[]; fresh: boolean; title: string; initial: string }
function createEditor(area: SetupArea, data: Record<string, SetupRecord[]>, record?: SetupRecord, lastServiceId?: string, materials: SetupMaterial[] = []): Editor {
  const values = area.id === 'policies' ? policyEditorValues(record?.values || { name: 'School defaults' }) : { ...(record?.values || area.defaults) }
  if (area.id === 'eventTypes') Object.assign(values, { requiresStaff: values.requiresStaff || 'No', minimumStaff: values.minimumStaff || '1' })
  if (!record && area.id === 'services') Object.assign(values, serviceDefaults(data.services.find(item => item.id === lastServiceId) || data.services[data.services.length - 1]))
  if (area.id === 'school') Object.assign(values, { ...defaultLevelNames, ...values })
  if (area.id === 'teachers' && !values.levelIds) values.levelIds = JSON.stringify(levelIds)
  if (!record) {
    if ('service' in values) values.service = data.services[0]?.id || ''
    if ('location' in values) values.location = data.locations[0]?.id || ''
    if (area.id === 'plans') values.price = ''
  }
  const rooms = record?.rooms?.map(room => ({ ...room, serviceIds: [...room.serviceIds] })) || (area.id === 'locations' ? [{ id: 'first-room', name: '', capacity: '1', serviceIds: [], allServices: true }] : [])
  if (area.id === 'plans') Object.assign(values, normalizePricing(values))
  const curriculum = cloneCurriculum(record?.curriculum)
  return { curriculum, materials, id: record?.id || `new-${area.id}`, values, rooms, fresh: !record, title: record?.values.name || '', initial: JSON.stringify({ values, rooms, curriculum, materials }) }
}

/** A saved setup can legitimately miss a section; the editor still has to render. */
function configuredSetup(data?: Record<string, SetupRecord[]>): Record<string, SetupRecord[]> {
  const base = createSetupData('new')
  if (!data) return createSetupData('configured')
  const merged: Record<string, SetupRecord[]> = { ...base }
  for (const [key, value] of Object.entries({ ...base, ...data })) merged[key] = Array.isArray(value) ? value : (base[key] || [])
  return merged
}

export default function SchoolSetup({ termsTenant, configuredData, onConfiguredChange, onSaveConfigured, configuredDiscounts, configuredDiscountPolicy, onDiscountsChange, persistenceStatus, demo = false, sampleNotice = demo, embedded = false, companySettings, offeringTypes, billingSettings, emailTemplates, administrativeTime, companyName, onExit }: { termsTenant?: string; onSaveConfigured?: (data: Record<string, SetupRecord[]>) => Promise<boolean>; bookingContext?: BookingContext; persistenceStatus?: string; configuredDiscountPolicy?: DiscountPolicy; configuredDiscounts?: SetupDiscount[]; onDiscountsChange?: (discounts: SetupDiscount[], policy: DiscountPolicy) => void; configuredData?: Record<string, SetupRecord[]>; onConfiguredChange?: (data: Record<string, SetupRecord[]>) => void; demo?: boolean; sampleNotice?: boolean; embedded?: boolean; emailTemplates?: ReactNode; administrativeTime?: ReactNode; companySettings?: ReactNode; offeringTypes?: ReactNode; billingSettings?: ReactNode; companyName?: string; onExit?: () => void } = {}) {
  const configured = Boolean(configuredData)
  const hasEmailTemplates = Boolean(emailTemplates)
  const hasAdministrativeTime = Boolean(administrativeTime)
  const hasOfferingTypes = Boolean(offeringTypes)
  const [view, setView] = useState('overview')
  const [experience, setExperience] = useState<SetupExperience>(embedded || configuredData ? 'configured' : 'new')
  const [experiences, setExperiences] = useState(() => ({ new: createSetupData('new'), configured: configuredSetup(configuredData) }))
  useEffect(() => { onConfiguredChange?.(experiences.configured) }, [experiences.configured, onConfiguredChange])
  const data = experiences[experience]
  const [initialCatalogue] = useState(() => readCatalogueSettings(experiences.configured))
  const [libraries, setLibraries] = useState(() => ({ new: createMaterials('new'), configured: initialCatalogue?.materials ?? createMaterials('configured') }))
  const [schoolLevels, setSchoolLevels] = useState(() => ({ new: { ...defaultLevelNames }, configured: { ...defaultLevelNames, ...Object.fromEntries(levelIds.flatMap(id => configuredData?.school?.[0]?.values[id] !== undefined ? [[id, configuredData.school[0].values[id]]] : [])) } }))
  const [enabledLevels, setEnabledLevels] = useState(() => ({ new: levelIds.slice(0, 3), configured: initialCatalogue?.enabledLevels ?? levelIds.slice(0, 3) }))
  const [discountPolicies, setDiscountPolicies] = useState<Record<SetupExperience, DiscountPolicy>>({ new: { combination: 'best', order: 'percentage-first' }, configured: configuredDiscountPolicy ?? initialCatalogue?.discountPolicy ?? { combination: 'best', order: 'percentage-first' } })
  const [discounts, setDiscounts] = useState(() => ({ new: createDiscounts('new'), configured: configuredDiscounts ?? initialCatalogue?.discounts ?? createDiscounts('configured') }))
  useEffect(() => { onDiscountsChange?.(discounts.configured, discountPolicies.configured) }, [discounts.configured, discountPolicies.configured, onDiscountsChange])
  const [curriculumDirty, setCurriculumDirty] = useState(false)
  const [lastServices, setLastServices] = useState<Record<SetupExperience, string>>({ new: '', configured: '' })
  const [draft, setEditor] = useState<Editor | null>(null)
  // Rooms are edited on their own surface, entered from the location's read view.
  const [roomsEditing, setRoomsEditing] = useState(false)
  const area = view === 'calendar' ? { ...setupAreas.find(item => item.id === 'policies')!, title: 'Calendar' } : setupAreas.find(item => item.id === view)
  const inlineSettings = Boolean(area?.singleton)
  const editor = draft || (area && (inlineSettings || (area.id !== 'plans' && !data[area.id].length)) ? createEditor(area, data, area.singleton ? data[area.id][0] : undefined, lastServices[experience], libraries[experience]) : null)
  const dirty = Boolean(editor && editor.initial !== JSON.stringify({ values: editor.values, rooms: editor.rooms, curriculum: editor.curriculum, materials: editor.materials }))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [backHref, setBackHref] = useState('/content-studio-prototype/students?prototype=v3')
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const sync = () => { const params = new URLSearchParams(window.location.search); const id = params.get('section'); setExperience(embedded || configured || params.get('experience') === 'configured' ? 'configured' : 'new'); setView((id === 'calendar' || id === 'curriculum' || (hasEmailTemplates && id === 'email-templates') || (hasAdministrativeTime && id === 'administrative-time') || (hasOfferingTypes && id === 'offering-types') || setupAreas.some(area => area.id === id)) ? id! : 'overview'); setEditor(null); setCurriculumDirty(false); setError(''); setNotice('') }
    sync()
    const url = new URL(demo ? '/dashboard' : window.location.pathname === '/school-setup' ? '/students' : '/content-studio-prototype/students', window.location.origin)
    url.searchParams.set('prototype', 'v3')
    const tenant = new URLSearchParams(window.location.search).get('tenant')
    if (tenant) url.searchParams.set('tenant', tenant)
    setBackHref(url.pathname + url.search)
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [demo, embedded, hasOfferingTypes, configured, hasEmailTemplates, hasAdministrativeTime])
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  useSchoolNavigationGuard(dirty || curriculumDirty || saving)
  async function commit(next: Record<string, SetupRecord[]>) {
    if (savingRef.current) return false
    savingRef.current = true; setSaving(true)
    try {
      if (experience === 'configured' && onSaveConfigured && await onSaveConfigured(next) !== true) return false
      setExperiences(current => ({ ...current, [experience]: next }))
      return true
    } catch {
      setError('Changes could not be saved. Try again.')
      return false
    } finally { savingRef.current = false; setSaving(false) }
  }
  /** One edit across many classes, saved in a single commit so a half-applied change is impossible. */
  function pricingError(service: SetupRecord, plans: SetupRecord[]) {
    if (service.values.bookingKind === 'order') return null
    const services = setupAreas.find(item => item.id === 'services')
    if (services && (service.values.offeredPairs !== undefined || service.values.defaultFormat !== undefined)) {
      const error = validateSetup(services, service.values)
      if (error) return error
    }
    if (serviceHasOwnPrice(service.values)) return services && service.values.formatDurationPrices !== undefined
      ? validateSetup(services, service.values) : null
    const linked = plans.filter(plan => selection(service.values.planIds).includes(plan.id))
    const formats = selection(service.values.formats)
    for (const plan of linked) {
      const competing = linked.filter(item => item.values.kind === 'Subscription' && item.values.basis === 'Per scheduled lesson' && item.values.cadence === plan.values.cadence)
      if (formats.length > 1 && competing.includes(plan) && competing.length > 1 &&
        (plan.values.formatDurationPrices === undefined || (formats.includes('private') && !formatRows(plan.values).some(row => row.format === 'private')))) {
        return `Choose one ${plan.values.cadence.toLowerCase()} lesson plan for ${service.values.name} or set its own prices.`
      }
      const missing = missingLessonPrice(service.values, plan.values)
      if (missing) return missing
    }
    return null
  }
  async function applyBulkServices(ids: string[], changes: ServiceBulkChanges) {
    const next = { ...data, services: data.services.map(record => ids.includes(record.id) ? { ...record, values: mergeServiceValues(record.values, changes) } : record) }
    for (const service of next.services.filter(record => ids.includes(record.id))) {
      if (changes.levelIds && !hasSchoolLevel(service.values, enabledLevels[experience])) {
        setError('Choose at least one school level.'); return false
      }
      const message = pricingError(service, data.plans)
      if (message) { setError(message); return false }
    }
    return commit(next)
  }
  async function persistCatalogue(patch: Partial<CatalogueSettings>, names = schoolLevels[experience]) {
    const settings: CatalogueSettings = { version: 1, enabledLevels: enabledLevels[experience], materials: libraries[experience], discounts: discounts[experience], discountPolicy: discountPolicies[experience], ...patch }
    return commit(withCatalogueSettings(data, settings, names))
  }
  function canLeave() { if (savingRef.current) return false; return !(dirty || curriculumDirty) || window.confirm('Discard unsaved changes?') }
  function navigate(next: string) {
    if (!canLeave()) return
    setView(next); setCurriculumDirty(false); setEditor(null); setError(''); setNotice('')
    const url = new URL(window.location.href)
    if (next === 'overview') url.searchParams.delete('section'); else url.searchParams.set('section', next)
    window.history.pushState(null, '', url); mainRef.current?.focus(); window.scrollTo(0, 0)
  }
  function edit(record?: SetupRecord) {
    if (!area || !canLeave()) return
    setCurriculumDirty(false)
    setRoomsEditing(false)
    setEditor(createEditor(area, data, record, lastServices[experience], libraries[experience])); setError(''); setNotice(''); mainRef.current?.focus(); window.scrollTo(0, 0)
  }
  function closeEditor() {
    if (!canLeave()) return
    setRoomsEditing(false)
    if (area && area.id !== 'plans' && !data[area.id].length) { setEditor(null); setView('overview'); setError(''); const url = new URL(window.location.href); url.searchParams.delete('section'); window.history.pushState(null, '', url) }
    else { setEditor(null); setError(''); mainRef.current?.focus() }
  }
  function replacePricing(values: Record<string, string>) {
    if (!editor) return
    setEditor({ ...editor, values: area?.id === 'plans' ? normalizePricing(values) : values }); setError('')
  }
  function updateValues(patch: Record<string, string>) {
    if (!editor) return
    const next = { ...editor.values, ...patch }
    setEditor({ ...editor, values: area?.id === 'plans' ? normalizePricing(next) : next }); setError('')
  }
  function updateValue(key: string, value: string) {
    updateValues({ [key]: value })
  }
  function updateRooms(rooms: SetupRoom[]) {
    if (!editor) return
    setEditor({ ...editor, rooms }); setError('')
  }
  function loadLogo(file?: File) {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) { setError('Choose a PNG, JPEG or WebP logo under 5 MB.'); return }
    const reader = new FileReader()
    reader.onload = () => { if (typeof reader.result === 'string') updateValue('logo', reader.result) }
    reader.onerror = () => setError('The logo could not be read. Try another file.')
    reader.readAsDataURL(file)
  }
  async function save() {
    if (!area || !editor) return
    if (area.id === 'services' && editor.values.bookingKind !== 'order' && !hasSchoolLevel(editor.values, enabledLevels[experience])) {
      setError('Choose at least one school level.'); return
    }
    const savedValues = area.id === 'services' ? savedServicePricing(editor.values) : editor.values
    const previous = editor.fresh ? undefined : data[area.id].find(item => item.id === editor.id)
    if (area.id === 'plans' || area.id === 'services') {
      const removed = removedPriceError(previous?.values, savedValues, area.id === 'services')
      if (removed) { setError(removed); return }
    }
    const message = (area.id === 'policies' && view !== 'calendar' ? validatePolicyDraft(editor.values) : null) || validateSetup(area, savedValues) || (area.id === 'locations' ? validateRooms(editor.rooms, data.services.map(record => record.id)) : null)
    if (message) { setError(message); return }
    if (area.id === 'teachers') {
      const serviceIds: string[] = editor.values.assignments ? JSON.parse(editor.values.assignments).map((assignment: { serviceId: string }) => assignment.serviceId) : [editor.values.service]
      const locationIds = editor.values.locationIds ? selection(editor.values.locationIds) : [editor.values.location]
      if (serviceIds.some(id => !data.services.some(record => record.id === id))) { setError('Choose an available service.'); return }
      if (locationIds.some(id => !data.locations.some(record => record.id === id))) { setError('Choose an available location.'); return }
    }
    if (area.id === 'services' && selection(savedValues.planIds).some(id => !data.plans.some(plan => plan.id === id))) { setError('Choose available pricing models.'); return }
    const record: SetupRecord = { ...previous, id: editor.fresh ? (area.singleton ? data[area.id][0]?.id : undefined) || crypto.randomUUID() : editor.id, ...(area.id === 'locations' ? { rooms: editor.rooms.map(room => ({ ...room, name: room.name === previous?.rooms?.find(item => item.id === room.id)?.name ? room.name : room.name.trim() })) } : {}), values: Object.fromEntries(Object.entries(area.id === 'plans' ? normalizePricing(editor.values) : savedValues).map(([key, value]) => [key, value === previous?.values[key] ? value : value.trim()])) }
    if (area.id === 'policies') record.values.agreements = data.policies[0]?.values.agreements || ''
    if (area.id === 'plans' || area.id === 'services') {
      for (const service of area.id === 'services' ? [record] : data.services.filter(item => !serviceHasOwnPrice(item.values) && selection(item.values.planIds).includes(record.id))) {
        const problem = pricingError(service, area.id === 'plans' ? data.plans.map(plan => plan.id === record.id ? record : plan) : data.plans)
        if (problem) { setError(problem); return }
      }
    }
    if (area.id === 'services') record.curriculum = cloneCurriculum(editor.curriculum)
    const next = { ...data, [area.id]: editor.fresh && !(area.singleton && data[area.id].length) ? [...data[area.id], record] : data[area.id].map(item => item.id === record.id ? record : item) }
    if (!await commit(next)) return
    if (area.id === 'services') { setLastServices(current => ({ ...current, [experience]: record.id })); setLibraries(current => ({ ...current, [experience]: editor.materials })) }
    setEditor(null); setError(''); setNotice('Changes saved.'); mainRef.current?.focus()
  }
  function display(key: string, value: string) {
    if (key === 'hours') return formatAcademyHours(value) || 'Not set'
    if (key === 'service') return data.services.find(record => record.id === value)?.values.name || 'Service unavailable'
    if (key === 'location') return data.locations.find(record => record.id === value)?.values.name || 'Location unavailable'
    if (['price', 'fee', 'deposit'].includes(key)) return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value))
    if (key === 'levelIds') return selection(value).map(id => schoolLevels[experience][id]).join(', ')
    return value || 'Not set'
  }
  const completed = setupAreas.filter(item => data[item.id].length > 0).length
  const mobile = useIsMobile()
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)
  const drawer = useDialogLayer(!embedded && mobile && menuOpen, closeMenu)
  const nextArea = setupAreas.find(item => !data[item.id].length)
  const actions = ['curriculum', 'offering-types', 'email-templates'].includes(view) ? null : inlineSettings ? (dirty ? <Button form="setup-editor" type="submit">Save changes</Button> : null) : editor ? <><Button variant="secondary" onClick={closeEditor}>Cancel</Button><Button form="setup-editor" type="submit">Save changes</Button></> : area ? <Button onClick={() => edit(area.singleton ? data[area.id][0] : undefined)}>{area.singleton && data[area.id].length ? <Pencil size={15} /> : <Plus size={15} />}{area.singleton ? (data[area.id].length ? 'Edit details' : `Set up ${area.singular}`) : `Add ${area.singular}`}</Button> : experience === 'new' && nextArea ? <Button onClick={() => navigate(nextArea.id)}>{completed ? 'Continue setup' : 'Start setup'}<ArrowRight size={16} /></Button> : null
  return <div style={theme} inert={saving ? true : undefined}>
    <div className={`${styles.shell} ${embedded ? styles.embedded : ''}`}>
    <a href="#setup-content" className={styles.skip}>Skip to setup content</a>
    {!embedded && mobile && <header className={styles.topbar}><ControlButton kind="icon" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={22} /></ControlButton><a href={backHref} className={styles.brand} onClick={event => {
            // The brand is the way out now that the red button is gone, and a caller that
            // owns the exit still gets to handle it.
            if (!onExit) return
            if (!canLeave()) { event.preventDefault(); return }
            event.preventDefault(); onExit()
          }}>{demo ? <HeadlinerLogo height={28} /> : <><GraduationCap size={23} aria-hidden="true" /><strong>odeon.</strong></>}</a></header>}
    <div className={styles.layout}>
      {(() => {
        const navigation = <>
          {!embedded && <><div className={styles.sidebarBrand}><a href={backHref} className={styles.brand} onClick={event => {
            // The brand is the way out now that the red button is gone, and a caller that
            // owns the exit still gets to handle it.
            if (!onExit) return
            if (!canLeave()) { event.preventDefault(); return }
            event.preventDefault(); onExit()
          }}>{demo ? <HeadlinerLogo height={36} /> : <><GraduationCap size={23} aria-hidden="true" /><strong>odeon.</strong></>}</a>{mobile && <ControlButton kind="close" aria-label="Close menu" onClick={closeMenu} />}</div></>}
          <div className={styles.areaSwitcher}><WorkAreaNavigation access={{}} leadCount={0} conversationCount={0} switcherOnly light onNavigate={closeMenu} /></div><nav aria-label="School onboarding sections" onClick={event => { if ((event.target as HTMLElement).closest('button')) closeMenu() }}>
        <ControlButton kind="navigation" selected={view === 'overview'} aria-current={view === 'overview' ? 'page' : undefined} onClick={() => navigate('overview')}>Overview</ControlButton>
        {setupAreas.map(item => { const Icon = iconFor(item.id); return <Fragment key={item.id}>
          <ControlButton kind="navigation" selected={view === item.id} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><Icon size={17} aria-hidden="true" />{embedded && item.id === 'school' ? 'Company settings' : item.title}</ControlButton>
          {item.id === 'services' && offeringTypes && <ControlButton kind="navigation" selected={view === 'offering-types'} aria-current={view === 'offering-types' ? 'page' : undefined} onClick={() => navigate('offering-types')}><Users size={17} aria-hidden="true" />Group & event types</ControlButton>}
        </Fragment> })}
        {emailTemplates && <ControlButton kind="navigation" selected={view === 'email-templates'} aria-current={view === 'email-templates' ? 'page' : undefined} onClick={() => navigate('email-templates')}>Email templates</ControlButton>}
        {administrativeTime && <ControlButton kind="navigation" selected={view === 'administrative-time'} aria-current={view === 'administrative-time' ? 'page' : undefined} onClick={() => navigate('administrative-time')}><Clock size={17} aria-hidden="true" />Administrative time</ControlButton>}
        <ControlButton kind="navigation" selected={view === 'calendar'} aria-current={view === 'calendar' ? 'page' : undefined} onClick={() => navigate('calendar')}><CalendarDays size={17} aria-hidden="true" />Calendar</ControlButton>
        <ControlButton kind="navigation" selected={view === 'curriculum'} aria-current={view === 'curriculum' ? 'page' : undefined} onClick={() => navigate('curriculum')}><BookOpen size={17} aria-hidden="true" />Curriculum</ControlButton>
      </nav></>
        return !embedded && mobile ? menuOpen && drawer.mounted && createPortal(<div ref={drawer.rootRef} style={theme}><div className={styles.drawerBackdrop} onClick={closeMenu} /><aside ref={drawer.dialogRef} role="dialog" aria-modal="true" aria-label="School navigation" tabIndex={-1} className={`${styles.sidebar} ${styles.drawer}`}>{navigation}</aside></div>, document.body) : <aside className={styles.sidebar}>{navigation}</aside>
      })()}
      <main id="setup-content" tabIndex={-1} ref={mainRef} className={styles.main} aria-label={companyName ? `${companyName} onboarding` : 'School onboarding'}>
        {sampleNotice && !embedded && view !== 'email-templates' && <p role="status" className={styles.betaNotice}>Beta · Sample data · No live school changes, payments or messages. Changes are not shared with other testers.</p>}

        <section className={styles.progress} aria-label="Setup progress"><div><span>{completed} of {setupAreas.length} sections set up</span><strong>{Math.round(completed / setupAreas.length * 100)}%</strong></div><progress aria-label="School setup completion" max={setupAreas.length} value={completed} /></section>
        <header className={styles.pageHeader}><div><div className={styles.editorTitle}>{area && editor && !inlineSettings && data[area.id].length > 0 && <ControlButton kind="icon" aria-label={editor ? `Back to ${data[area.id].length ? area.title : 'overview'}` : 'Back to overview'} onClick={editor ? closeEditor : () => navigate('overview')}><ArrowLeft size={24} /></ControlButton>}<h1>{inlineSettings ? (embedded && area?.id === 'school' ? 'Company settings' : area?.title) : editor && area ? (view === 'calendar' ? 'Edit calendar' : editor.fresh ? (area.singleton ? area.title : `Add ${area.singular}`) : (area.id === 'locations' && roomsEditing ? `Rooms · ${editor.values.name}` : `Edit ${area.id === 'locations' ? `“${editor.title}”` : editor.title}`)) : area?.title || (view === 'email-templates' ? 'Email templates' : view === 'administrative-time' ? 'Administrative time' : view === 'curriculum' ? 'Curriculum' : view === 'offering-types' ? 'Group & event types' : null) || (experience === 'new' ? 'Set up your school' : 'School Setup')}</h1></div></div><div className={styles.actions}>{actions}</div></header>
        {view === 'plans' && !editor && <p className={styles.sectionDescription}>Create reusable pricing models for your school. Choose which models to offer when editing each service; the same model can be used by multiple services.</p>}
        {inlineSettings && dirty && <p role="status" className={styles.sectionDescription}>Unsaved changes</p>}
        {(persistenceStatus || (persistenceStatus === undefined && notice)) && <p role="status" className={styles.notice}>{persistenceStatus ?? notice}</p>}
        {view === 'email-templates' && emailTemplates}{view === 'administrative-time' && administrativeTime}{view === 'school' && companySettings}{view === 'plans' && billingSettings}{view === 'email-templates' || view === 'administrative-time' ? null : view === 'offering-types' ? offeringTypes : view === 'curriculum' ? <CurriculumSection key={experience} levelNames={schoolLevels[experience]} enabledLevels={enabledLevels[experience]} materials={libraries[experience]} onDirty={setCurriculumDirty} onSave={async (names, materials, enabled) => { if (!await persistCatalogue({ enabledLevels: enabled, materials }, names)) return false; setEnabledLevels(current => ({ ...current, [experience]: enabled })); setSchoolLevels(current => ({ ...current, [experience]: names })); setLibraries(current => ({ ...current, [experience]: materials })); setCurriculumDirty(false); return true }} /> : !area ? <>{experience === 'configured' && <div className={styles.summary}><div><span>School</span><strong>{data.school[0]?.values.name || 'Not set'}</strong></div><div><span>Timezone</span><strong>{data.school[0]?.values.timezone || 'Not set'}</strong></div><div><span>Currency</span><strong>USD</strong></div></div>}<div className={styles.grid}>{setupAreas.map(item => {
          const Icon = iconFor(item.id)
          const records = data[item.id] || []
          const summary = !records.length ? 'Not set up' : item.singleton ? (item.id === 'school' ? records[0].values.name : 'School-wide rules & agreements') : `${records.length} ${item.singular}${records.length === 1 ? '' : 's'}`
          return <DenseSectionPanel key={item.id} title={item.title} headingLevel="h2" actions={<Button size="sm" variant={records.length ? 'secondary' : 'primary'} aria-label={`${records.length ? 'Manage' : 'Set up'} ${item.title}`} onClick={() => navigate(item.id)}>{records.length ? 'Manage' : 'Set up'}<ArrowRight size={15} /></Button>}><div className={styles.tile}>{records.length ? <><Icon size={24} aria-hidden="true" /><strong>{summary}</strong></> : <EmptyState variant="embedded" density="compact" icon={<Icon size={28} aria-hidden="true" />} title="Not set up" description={`Set up ${item.title.toLowerCase()} to get started.`} />}</div></DenseSectionPanel>
        })}</div></> : editor ? <form id="setup-editor" noValidate onSubmit={event => { event.preventDefault(); save() }} className={['teachers', 'policies'].includes(area.id) ? styles.teacherForm : area.id === 'services' ? styles.cardForm : area.id === 'locations' && roomsEditing ? styles.editorWide : styles.editor}>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          {area.id === 'locations' && !roomsEditing && <h2 className={styles.sectionTitle}>Location Details</h2>}
          {area.id === 'plans' && <p className={styles.sectionDescription} role="status">{pricingName(editor.values)}</p>}
          {area.id === 'plans' && classPricesVary(data.services || []) && <p className={styles.sectionDescription}>Class prices vary by service</p>}
          {area.id === 'plans' && editor.values.kind === 'Subscription' && editor.values.basis === 'Per scheduled lesson' && <LessonPricing values={editor.values} lengths={schoolLessonLengths(data.school[0]?.values).length ? schoolLessonLengths(data.school[0]?.values) : undefined} onChange={replacePricing} />}
          {area.id === 'teachers' && <TeacherEditor showAvailability={false} showAdminDuties={false} showBookingRules={false} showAssignments={false} bookingDefaults={data.policies[0]?.values} values={editor.values} services={data.services} locations={data.locations} levels={Object.fromEntries(enabledLevels[experience].map(id => [id, schoolLevels[experience][id]]))} onChange={values => { setEditor({ ...editor, values }); setError('') }} />}
          {area.id === 'policies' && (view === 'calendar' ? <ClosureTable values={editor.values} locations={data.locations} onChange={value => updateValue('closures', value)} /> : <PolicyEditor values={editor.values} onChange={values => { setEditor({ ...editor, values }); setError('') }} />)}
          {area.id === 'eventTypes' && <EventTypeEditor values={editor.values} onValue={updateValue} />}
          {!['services', 'teachers', 'policies', 'eventTypes'].includes(area.id) && !(area.id === 'locations' && roomsEditing) && <div className={area.id === 'policies' || area.id === 'plans' ? styles.policyFields : undefined}><FieldGrid>{visibleFields(area, editor.values).filter(item => !(area.id === 'locations' && item.key === 'hours')).map(item => {
            const references = item.key === 'service' ? data.services : item.key === 'location' ? data.locations : null
            const options = references?.map(record => ({ value: record.id, label: record.values.name })) || item.options?.map(value => ({ value, label: value }))
            const update = (value: string) => updateValue(item.key, value)
            return options ? <Select key={item.key} label={item.label} value={editor.values[item.key] || ''} onChange={event => update(event.target.value)} required={!item.optional}><option value="">Choose…</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</Select> : <Input key={item.key} label={item.label} type={item.type || 'text'} min={item.type === 'number' ? 0 : undefined} step={['price', 'fee', 'deposit'].includes(item.key) ? '0.01' : item.type === 'number' ? '1' : undefined} required={!item.optional} value={editor.values[item.key] || ''} onChange={event => update(event.target.value)} />
          })}</FieldGrid></div>}

          {area.id === 'locations' && !roomsEditing && <LocationHours value={editor.values.hours || academyHoursDefaults} onChange={value => updateValue('hours', value)} />}
          {area.id === 'services' && <ServiceEditor fresh={editor.fresh} onPricing={replacePricing} plans={data.plans} lessonLengths={schoolLessonLengths(data.school[0]?.values)} values={editor.values} levelNames={schoolLevels[experience]} enabledLevels={enabledLevels[experience]} curriculum={editor.curriculum} materials={editor.materials} onValue={updateValue} onValues={updateValues} onCurriculum={curriculum => setEditor(current => ({ ...(current || editor), curriculum }))} />}
          {area.id === 'school' && <section className={styles.formSection} aria-label="School logo"><Input label="School logo" type="file" accept="image/png,image/jpeg,image/webp" hint="PNG, JPEG or WebP, up to 5 MB" onChange={event => loadLogo(event.target.files?.[0])} />{editor.values.logo && <div className={styles.logoPreview}><Image src={editor.values.logo} alt="School logo preview" width={180} height={100} unoptimized /><Button variant="secondary" onClick={() => updateValue('logo', '')}>Remove logo</Button></div>}</section>}
          {area.id === 'locations' && roomsEditing && <RoomsEditor rooms={editor.rooms} services={data.services} onChange={updateRooms} />}
        </form> : <div className={styles.records}>{area.id === 'services' && <ServiceTable services={data.services} plans={data.plans} levelNames={schoolLevels[experience]} enabledLevels={enabledLevels[experience]} onEdit={record => edit(record)} onBulkApply={applyBulkServices} />}{area.id === 'plans' && !data.plans.length && <EmptyState variant="panel" density="compact" icon={<Wallet size={28} aria-hidden="true" />} title="No pricing models yet" description="Add a plan to set your prices and billing rules." />}{area.id !== 'services' && data[area.id].map(record => <DenseSectionPanel key={record.id} title={view === 'calendar' ? 'School calendar' : area.id === 'plans' ? pricingName(record.values) : record.values.name} headingLevel="h2" actions={!area.singleton ? <Button variant="ghost" aria-label={`Edit ${area.id === 'plans' ? pricingName(record.values) : record.values.name}`} onClick={() => edit(record)}><Pencil size={15} aria-hidden="true" />Edit</Button> : undefined}><dl className={area.id === 'locations' ? `${styles.facts} ${styles.locationFacts}` : styles.facts}>{(area.id === 'policies' ? [] : visibleFields(area, record.values)).filter(item => item.key !== 'name').map(item => <div key={item.key}><dt>{item.label}</dt><dd>{display(item.key, record.values[item.key])}</dd></div>)}</dl>{area.id === 'services' && <dl className={styles.facts}><div><dt>Lesson formats</dt><dd>{lessonFormats.filter(format => selection(record.values.formats).includes(format.id)).map(format => format.label).join(' · ')}</dd></div><div><dt>Scheduling</dt><dd>{schedulingChoices.filter(option => selection(record.values.scheduling).includes(option.value)).map(option => option.label).join(', ')}</dd></div><div><dt>Pricing models</dt><dd>{selection(record.values.planIds).map(id => { const plan = data.plans.find(item => item.id === id); return plan ? pricingName(plan.values) : '' }).filter(Boolean).join(' · ') || 'None selected'}</dd></div><div><dt>Levels offered</dt><dd>{display('levelIds', record.values.levelIds)}</dd></div></dl>}{area.id === 'teachers' && <p>{display('levelIds', record.values.levelIds)}</p>}{area.id === 'school' && record.values.logo && <div className={styles.logoPreview}><Image src={record.values.logo} alt="School logo" width={180} height={100} unoptimized /></div>}{area.id === 'locations' && <section className={styles.roomsSection} aria-label="Rooms"><div className={styles.roomsHeadingRow}><h3 className={styles.roomsHeading}>Rooms · {(record.rooms || []).length}</h3><Button variant="ghost" aria-label={`Edit rooms in ${record.values.name}`} onClick={() => { edit(record); setRoomsEditing(true) }}><Pencil size={15} aria-hidden="true" />Edit rooms</Button></div><RoomTable rooms={record.rooms || []} services={data.services} locationName={record.values.name} /></section>}</DenseSectionPanel>)}{area.id === 'plans' && <DiscountsPanel key={experience} policy={discountPolicies[experience]} onPolicySave={async policy => { if (!await persistCatalogue({ discountPolicy: policy })) return false; setDiscountPolicies(current => ({ ...current, [experience]: policy })); return true }} value={discounts[experience]} onSave={async value => { if (!await persistCatalogue({ discounts: value })) return false; setDiscounts(current => ({ ...current, [experience]: value })); return true }} onDirty={setCurriculumDirty} />}</div>}
        {area?.id === 'policies' && view !== 'calendar' && <AgreementsPanel key={experience} tenant={experience === 'configured' ? termsTenant : undefined} timezone={data.school[0]?.values.timezone} value={data.policies[0]?.values.agreements || ''} services={data.services} onDirty={setCurriculumDirty} onSave={async value => { if (!await commit({ ...data, policies: data.policies.length ? data.policies.map(record => ({ ...record, values: { ...record.values, agreements: value } })) : [{ id: crypto.randomUUID(), values: { name: 'School defaults', agreements: value } }] })) return false; setCurriculumDirty(false); return true }} />}
      </main>
    </div>
    </div>
  </div>
}