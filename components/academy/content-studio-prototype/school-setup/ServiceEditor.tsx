'use client'

import { Select } from '@/components/academy/ui/Select'
import { orderBases, orderTimings } from '@/lib/academy/service-order'
import { useState } from 'react'
import { BookOpen, FileText, Plus, Tag, Trash2 } from 'lucide-react'
import { Button } from '@/components/academy/ui/Button'
import { ControlButton } from '@/components/academy/ui/ControlButton'
import { Input } from '@/components/academy/ui/Input'
import { FieldGrid } from '@/components/academy/ui/FieldGrid'
import { DenseSectionPanel } from '@/components/academy/ui/DenseSectionPanel'
import { Checkbox } from '@/components/academy/ui/Checkbox'
import { SearchSelect } from '@/components/academy/ui/SearchSelect'
import { EmptyState } from '@/components/academy/ui/EmptyState'
import { FieldLabel } from '@/components/academy/ui/FieldLabel'
import { SectionTitle } from '@/components/academy/ui/SectionTitle'
import { changeOffering, changeServiceAxis, draftPairs, mergeServiceValues, levelIds, defaultLevelNames, lessonFormats, schedulingChoices, selection, ownPriceChoices, planLabelFor, serviceHasOwnPrice, servicePriceDraft, serviceDurations, type SetupCurriculum, type SetupMaterial, type SetupRecord } from './setup-content'
import styles from './school-setup.module.css'
import ServiceImageSection from './ServiceImageSection'
import LessonPricing from './DurationPricing'
import { Switch } from '@/components/academy/ui/Switch'
import { spacing } from '@/lib/academy/tokens'

type Props = {
  fresh?: boolean
  values: Record<string, string>
  levelNames: Record<string, string>
  enabledLevels?: string[]
  curriculum: SetupCurriculum
  materials: SetupMaterial[]
  plans?: SetupRecord[]
  lessonLengths?: number[]
  onValue: (key: string, value: string) => void
  onPricing: (values: Record<string, string>) => void
  onValues: (patch: Record<string, string>) => void
  onCurriculum: (curriculum: SetupCurriculum) => void
}

const money = (cost: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(cost))

function MaterialLabel({ material }: { material: SetupMaterial }) {
  const Icon = material.fileName || material.fileUrl ? FileText : BookOpen
  const text = <><Icon size={17} aria-hidden="true" /><span>{material.name}, <span className={styles.materialCost}>{money(material.cost)}</span></span></>
  return material.fileUrl
    ? <a className={styles.materialLabel} href={material.fileUrl} target="_blank" rel="noopener noreferrer" aria-label={`${material.name}, ${money(material.cost)}, PDF`}>{text}</a>
    : <span className={styles.materialLabel}>{text}</span>
}

export default function ServiceEditor({ fresh, values, levelNames, enabledLevels = levelIds.slice(0, 3), curriculum, materials, plans = [], lessonLengths = [], onValue, onValues, onPricing, onCurriculum }: Props) {
  const order = values.bookingKind === 'order'
  const [picker, setPicker] = useState<string | null>(null)
  const toggle = (key: string, id: string, checked: boolean) => {
    const selected = selection(values[key])
    const ids = checked ? [...selected, id] : selected.filter(value => value !== id)
    if (key === 'planIds') onValues(mergeServiceValues(values, { planIds: ids }))
    else if (key === 'formats') onPricing(changeServiceAxis(values, key, JSON.stringify(ids)))
    else onValue(key, JSON.stringify(ids))
  }
  const lengths = serviceDurations(values)
  const formats = lessonFormats.filter(format => selection(values.formats).includes(format.id))
  const pairs = draftPairs(values)
  const selectedPlans = selection(values.planIds)
  const visiblePlans = [...plans, ...selectedPlans.filter(id => !plans.some(plan => plan.id === id)).map(id => ({ id, values: { name: `Unavailable pricing model: ${id}` } }))]
  const visibleLevels = [...new Set([...enabledLevels, ...selection(values.levelIds), ...Object.keys(curriculum)])]
  const attach = (id: string) => {
    if (!picker) return
    onCurriculum({ ...curriculum, [picker]: [...new Set([...(curriculum[picker] || []), id])] })
    setPicker(null)
  }
  // Offer what the school teaches, plus any length this class already uses so nothing is lost.
  const durations = [...new Set([...(lessonLengths.length ? lessonLengths.map(String) : ['30', '45', '60']), ...values.durations.split(',').map(value => value.trim()).filter(Boolean)])]

  return <div style={{ display: 'grid', gap: spacing.lg }}>
    <DenseSectionPanel title="Name and image" headingLevel="h2" contentStyle={{ minWidth: 0 }}>
      <div className={styles.formStack}>
        <FieldGrid columns={1}><Input label="Service name" required value={values.name} onChange={event => onValue('name', event.target.value)} /></FieldGrid>
        {fresh && <Select label="Service type" value={order ? 'order' : 'lesson'} onChange={e => onValues({
          bookingKind: e.target.value === 'order' ? 'order' : '',
          orderBasis: values.orderBasis || 'fixed', invoiceTiming: values.invoiceTiming || 'completion',
        })}>
          <option value="lesson">Lesson or program</option>
          <option value="order">Service without a time slot</option>
        </Select>}
        <ServiceImageSection name={values.name} value={values.image || ''} embedded onChange={value => onValue('image', value)} />
      </div>
    </DenseSectionPanel>
    {order ? <DenseSectionPanel title="Billing" headingLevel="h2" contentStyle={{ minWidth: 0 }}>
      <div className={styles.formStack}>
        <FieldGrid>
          <Select label="Pricing basis" value={values.orderBasis} onChange={e => onValue('orderBasis', e.target.value)}>
            {Object.entries(orderBases).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </Select>
          <Input label="Rate ($)" inputMode="decimal" required value={values.orderRate || ''} onChange={e => onValue('orderRate', e.target.value)} />
        </FieldGrid>
        <Select label="Issue invoice" value={values.invoiceTiming} onChange={e => onValue('invoiceTiming', e.target.value)}>
          {Object.entries(orderTimings).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
        </Select>
      </div>
    </DenseSectionPanel> : <>
    <DenseSectionPanel title="Length and format"  headingLevel="h2" contentStyle={{ minWidth: 0 }}>
      <div className={styles.serviceSettings}>
        <div className={styles.formStack}>
          <SectionTitle as="h3" style={{ marginBottom: 0 }}>Lesson length</SectionTitle>
          <div className={styles.stackedChoices}>{durations.map(duration => <Checkbox key={duration} label={`${duration} min`} checked={values.durations.split(',').map(value => value.trim()).includes(duration)} onChange={event => {
            const selected = values.durations.split(',').map(value => value.trim()).filter(Boolean)
            const next = (event.target.checked ? [...selected, duration] : selected.filter(value => value !== duration)).join(', ')
            onPricing(changeServiceAxis(values, 'durations', next))
          }} />)}</div>
        </div>
        <div className={styles.formStack}>
          <SectionTitle as="h3" style={{ marginBottom: 0 }}>Lesson format</SectionTitle>
          <div className={styles.stackedChoices}>{lessonFormats.map(format => <Checkbox key={format.id} label={format.label} checked={selection(values.formats).includes(format.id)} onChange={event => toggle('formats', format.id, event.target.checked)} />)}</div>
        </div>
        <div className={styles.formStack}>
          <SectionTitle as="h3" style={{ marginBottom: 0 }}>Ages</SectionTitle>
          <div className={styles.settingSwitch}><Switch label="All ages" checked={!values.minAge && !values.maxAge} onChange={event => {
            // Turning it on clears the range: a class open to everyone carries no numbers.
            if (event.target.checked) onValues({ minAge: '', maxAge: '' })
          }} /></div>
          {(values.minAge || values.maxAge) && <FieldGrid columns={2}>
            <Input label="Minimum age" type="number" min={0} value={values.minAge || ''} onChange={event => onValue('minAge', event.target.value)} />
            <Input label="Maximum age" type="number" min={0} value={values.maxAge || ''} onChange={event => onValue('maxAge', event.target.value)} />
          </FieldGrid>}
        </div>
      </div>
    </DenseSectionPanel>
    <DenseSectionPanel title="Scheduling" headingLevel="h2" contentStyle={{ minWidth: 0 }}>
      <div className={styles.formStack}>
      <p className={styles.sectionDescription}>Choose how this class can be booked. Pick only the options that suit its lesson formats.</p>
      <div className={styles.schedulingChoices}>{schedulingChoices.map(option => <Checkbox key={option.value} label={option.label} aria-label={option.label} description={option.description} checked={selection(values.scheduling).includes(option.value)} onChange={event => toggle('scheduling', option.value, event.target.checked)} />)}</div>
      </div>
    </DenseSectionPanel>
    <DenseSectionPanel title="Pricing" headingLevel="h2" contentStyle={{ minWidth: 0 }}>
      <div className={styles.formStack}>
      <div className={styles.settingSwitch}><Switch label="Uses the school's pricing" checked={!serviceHasOwnPrice(values)} onChange={event => {
        const schoolPricing = event.target.checked
        onPricing({ ...(schoolPricing ? values : servicePriceDraft(values, plans)), ownPrice: schoolPricing ? ownPriceChoices[0] : ownPriceChoices[1] })
      }} /></div>
      {formats.length > 1 && lengths.length > 1 && <div className={styles.formStack}>
        <SectionTitle as="h3">Offered</SectionTitle>
        <FieldGrid columns={2}>{formats.flatMap(({ id, label }) => lengths.map(minutes =>
          <Checkbox key={`${id}:${minutes}`} label={`${label} · ${minutes} min`} disabled={!pairs}
            checked={pairs?.some(row => row.format === id && row.minutes === minutes) ?? false}
            onChange={event => onPricing(changeOffering(values, id, minutes, event.target.checked))} />))}</FieldGrid>
      </div>}
      {serviceHasOwnPrice(values) && <LessonPricing service values={values} lengths={lengths} onChange={onPricing} />}
      {visiblePlans.length ? <div className={styles.stackedChoices}>{visiblePlans.map(plan => {
        // A plan name is derived from its prices, so a school never reads a stale one.
        const label = plans.some(item => item.id === plan.id) ? planLabelFor(plan, values) : plan.values.name
        return <Checkbox key={plan.id} label={label} aria-label={label} checked={selection(values.planIds).includes(plan.id)} onChange={event => toggle('planIds', plan.id, event.target.checked)} />
      })}</div> : <EmptyState icon={<Tag />} variant="embedded" density="compact" title="No pricing models yet" description="Create a model in Plans & prices, then select it here." />}
      </div>
    </DenseSectionPanel>
    <DenseSectionPanel title="Levels and curriculum" headingLevel="h2" contentStyle={{ minWidth: 0 }}>
      <p className={styles.sectionDescription}>Add the books and materials each level needs.</p>
      <div className={styles.records}>{visibleLevels.map(id => {
        const index = levelIds.indexOf(id)
        const name = levelNames[id] || defaultLevelNames[id] || `Unavailable level: ${id}`
        const offered = selection(values.levelIds).includes(id)
        const assigned = (curriculum[id] || []).map(materialId => materials.find(item => item.id === materialId) || { id: materialId, name: `Unavailable material: ${materialId}`, cost: '' })
        return <div key={id} className={styles.levelBlock}>
          <div className={styles.levelHead}>
            <Checkbox label={<SectionTitle as="h3" style={{ marginBottom: 0 }}>{name}</SectionTitle>} checked={offered} onChange={event => toggle('levelIds', id, event.target.checked)} />
            {offered && <Button type="button" variant="secondary" size="sm" aria-label={`Add material to Level ${index + 1}`} aria-expanded={picker === id} onClick={() => setPicker(picker === id ? null : id)}><Plus size={16} aria-hidden="true" />Add material</Button>}
          </div>
          {(offered || assigned.length > 0) && <div className={styles.levelMaterials}><FieldLabel>Books &amp; materials</FieldLabel>
          {assigned.length ? <ul className={styles.materialList} aria-label={`${name} materials`}>{assigned.map(item => <li className={styles.materialLine} key={item.id}>
            {materials.some(material => material.id === item.id) ? <MaterialLabel material={item} /> : <span className={styles.materialLabel}>{item.name}</span>}
            <ControlButton type="button" kind="icon" aria-label={`Remove ${item.name} from ${name}`} onClick={() => onCurriculum({ ...curriculum, [id]: (curriculum[id] || []).filter(value => value !== item.id) })}><Trash2 size={16} aria-hidden="true" /></ControlButton>
          </li>)}</ul> : <EmptyState variant="embedded" density="compact" icon={<BookOpen size={28} aria-hidden="true" />} title="No materials selected" description="Add a book or PDF from the library for this level." />}
          {picker === id && offered && <section aria-label={`Level ${index + 1} material library`} className={styles.materialSearch}>
            <SearchSelect label="Search materials" closeLabel="Close material picker" options={materials.map(item => ({ value: item.id, label: `${item.name}, ${money(item.cost)} ${item.fileName || ''}`, content: <span className={styles.materialLabel}>{item.fileName ? <FileText size={17} aria-hidden="true" /> : <BookOpen size={17} aria-hidden="true" />}<span>{item.name}, <span className={styles.materialCost}>{money(item.cost)}</span></span></span>, disabled: (curriculum[id] || []).includes(item.id) }))} onSelect={attach} onClose={() => setPicker(null)} />
          </section>}
          </div>}
        </div>
      })}</div>
    </DenseSectionPanel>
    </>}
  </div>
}
