'use client'

import { useState } from 'react'
import { BadgePercent, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/academy/ui/Button'
import { ControlButton } from '@/components/academy/ui/ControlButton'
import { DenseSectionPanel } from '@/components/academy/ui/DenseSectionPanel'
import { EmptyState } from '@/components/academy/ui/EmptyState'
import { FieldGrid } from '@/components/academy/ui/FieldGrid'
import { Input } from '@/components/academy/ui/Input'
import { Select } from '@/components/academy/ui/Select'
import { conditionComparisons, discountValueLabels, discountFields, evaluateDiscount, newDiscountCondition, discountConditionLabel, validateDiscount, type DiscountCondition, type DiscountFacts, type DiscountField, type DiscountPolicy, type SetupDiscount } from './setup-content'
import DiscountPolicyPanel from './DiscountPolicyPanel'
import styles from './school-setup.module.css'

type TuitionScope = NonNullable<SetupDiscount['tuitionScope']>
const tuitionLabels = {
  additional: 'Additional subscriptions',
  teacher: 'Teacher’s own tuition',
} satisfies Record<TuitionScope, string>

export default function DiscountsPanel({ value, policy, onPolicySave, onSave, onDirty }: { policy: DiscountPolicy; onPolicySave: (policy: DiscountPolicy) => boolean | void | Promise<boolean | void>; value: SetupDiscount[]; onSave: (value: SetupDiscount[]) => boolean | void | Promise<boolean | void>; onDirty: (dirty: boolean) => void }) {
  const [policyEditing, setPolicyEditing] = useState(false)
  const [draft, setDraft] = useState<SetupDiscount | null>(null)
  const [initial, setInitial] = useState('')
  const [facts, setFacts] = useState<DiscountFacts>({})
  const [scopeAnswer, setScopeAnswer] = useState('')
  const [conditionDrafts, setConditionDrafts] = useState<Partial<Record<TuitionScope | 'custom', DiscountCondition[]>>>({})
  const [error, setError] = useState('')
  const cancel = () => { setDraft(null); setError(''); onDirty(false) }
  const edit = (discount?: SetupDiscount) => {
    const next: SetupDiscount = discount ? { ...discount, conditions: discount.conditions.map(condition => ({ ...condition })) } : { id: '', name: '', amount: '', unit: '%', match: 'all', conditions: [newDiscountCondition(crypto.randomUUID())] }
    setScopeAnswer(''); setConditionDrafts({})
    setFacts({}); setDraft(next); setInitial(JSON.stringify(next)); setError('')
  }
  const update = (next: SetupDiscount) => { setDraft(next); setError(''); onDirty(JSON.stringify(next) !== initial) }
  const changeScope = (scope: string) => {
    if (!draft) return
    const tuitionScope = scope === 'additional' || scope === 'teacher' ? scope : undefined
    setConditionDrafts({ ...conditionDrafts, [draft.tuitionScope ?? 'custom']: draft.conditions })
    setScopeAnswer('')
    setFacts({})
    const conditions = conditionDrafts[tuitionScope ?? 'custom'] ?? [tuitionScope
      ? { id: crypto.randomUUID(), field: 'status' as const, comparison: 'eq' as const, value: 'active' }
      : newDiscountCondition(crypto.randomUUID())]
    update({ ...draft, tuitionScope, conditions })
  }
  const eligibility = draft && evaluateDiscount(draft, facts, draft.tuitionScope && scopeAnswer
    ? { [draft.tuitionScope]: scopeAnswer === 'yes' } : undefined)
  const updateCondition = (id: string, changes: Partial<DiscountCondition>) => {
    if (draft) update({ ...draft, conditions: draft.conditions.map(condition => condition.id === id ? { ...condition, ...changes } : condition) })
  }
  return <><DiscountPolicyPanel value={policy} disabled={Boolean(draft)} onSave={onPolicySave} onDirty={onDirty} onEditing={setPolicyEditing} /><DenseSectionPanel title="Discounts" headingLevel="h2" actions={draft === null
    ? <Button type="button" size="sm" variant="secondary" disabled={policyEditing} onClick={() => edit()}><Plus size={14} aria-hidden="true" />Add discount</Button>
    : <div className={styles.headerActions}><Button type="button" size="sm" variant="secondary" onClick={cancel}>Cancel discount</Button><Button type="submit" form="school-discounts" size="sm">Save discount</Button></div>}>
    <p className={styles.sectionDescription}>Create percentage or fixed-amount discounts with your own names and eligibility conditions, separately from pricing models.</p>
    {draft ? <form id="school-discounts" noValidate onSubmit={async event => {
      event.preventDefault()
      const message = validateDiscount(draft)
      if (message) { setError(message); return }
      const previous = value.find(item => item.id === draft.id)
      const saved = { ...draft, id: draft.id || crypto.randomUUID(), name: draft.name === previous?.name ? draft.name : draft.name.trim(), amount: draft.amount === previous?.amount ? draft.amount : String(Number(draft.amount)), conditions: draft.conditions.map(condition => ({ ...condition, value: condition.value === previous?.conditions.find(item => item.id === condition.id)?.value ? condition.value : condition.value.trim() })) }
      if (await onSave(draft.id ? value.map(item => item.id === draft.id ? saved : item) : [...value, saved]) === false) return; cancel()
    }}>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <FieldGrid columns={1}><Input label="Discount name" required value={draft.name} onChange={event => update({ ...draft, name: event.target.value })} /></FieldGrid>
      <div className={styles.formSection}><FieldGrid><Input label="Discount amount" type="number" min="0.01" max={draft.unit === '%' ? 100 : undefined} step="0.01" required value={draft.amount} onChange={event => update({ ...draft, amount: event.target.value })} /><Select label="Discount type" value={draft.unit} onChange={event => update({ ...draft, unit: event.target.value as SetupDiscount['unit'] })}><option value="%">Percentage (%)</option><option value="$">Fixed amount (USD)</option></Select></FieldGrid></div>
      <div className={styles.formSection}><FieldGrid><Input label="Starts on (optional)" type="date" value={draft.startsOn || ''} onChange={event => update({ ...draft, startsOn: event.target.value })} /><Input label="Ends on (optional)" type="date" min={draft.startsOn || undefined} value={draft.endsOn || ''} onChange={event => update({ ...draft, endsOn: event.target.value })} /></FieldGrid><p className={styles.sectionDescription}>Leave dates blank for no time limit. The discount applies through the end date in your school’s timezone.</p></div>
      <div className={styles.conditionStack}>
        <Select label="Applies to" value={draft.tuitionScope ?? 'custom'} onChange={event => changeScope(event.target.value)}>
          <option value="custom">Custom conditions</option>
          {Object.entries(tuitionLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        {draft.tuitionScope === 'additional' ? <p>{discountConditionLabel(draft.conditions[0])}</p> : <>
        <Select label="Qualify when" value={draft.match} onChange={event => update({ ...draft, match: event.target.value as SetupDiscount['match'] })}><option value="all">All conditions match</option><option value="any">Any condition matches</option></Select>
        <div className={styles.records}>{draft.conditions.map((condition, index) => <DenseSectionPanel key={condition.id} title={`Condition ${index + 1}`} headingLevel="h3" contentStyle={{ display: 'grid', gap: 22 }} actions={<ControlButton type="button" kind="icon" aria-label={`Remove condition ${index + 1}`} onClick={() => update({ ...draft, conditions: draft.conditions.filter(item => item.id !== condition.id) })}><Trash2 size={16} aria-hidden="true" /></ControlButton>}>
          <FieldGrid columns={1}>
            <Select label={`Condition ${index + 1} field`} value={condition.field} onChange={event => updateCondition(condition.id, newDiscountCondition(condition.id, event.target.value as DiscountField))}>{discountFields.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}</Select>
            {condition.field !== 'familyStudents' && <Select label={`Condition ${index + 1} comparison`} value={condition.comparison} onChange={event => updateCondition(condition.id, { comparison: event.target.value as DiscountCondition['comparison'] })}>{conditionComparisons(condition.field).map(comparison => <option key={comparison.value} value={comparison.value}>{comparison.label}</option>)}</Select>}
            {condition.field !== 'familyStudents' && (() => {
              const field = discountFields.find(item => item.key === condition.field)!
              return field.type === 'choice' ? <Select label={discountValueLabels[condition.field]} value={condition.value} onChange={event => updateCondition(condition.id, { value: event.target.value })}>{field.options.map(option => <option key={option} value={option}>{option}</option>)}</Select>
                : <Input label={discountValueLabels[condition.field]} type="number" min={field.min} step={1} required value={condition.value} onChange={event => updateCondition(condition.id, { value: event.target.value })} />
            })()}
          </FieldGrid>
          {condition.field !== 'familyStudents' && <p className={styles.sectionDescription}>{discountConditionLabel(condition)}</p>}
          <p className={styles.sectionDescription}>{discountFields.find(field => field.key === condition.field)?.description}</p>
        </DenseSectionPanel>)}</div>
        <Button type="button" size="sm" variant="secondary" onClick={() => update({ ...draft, conditions: [...draft.conditions, newDiscountCondition(crypto.randomUUID())] })}><Plus size={14} aria-hidden="true" />Add condition</Button>
        </>}
      </div>
      <DenseSectionPanel title="Check eligibility" headingLevel="h3" contentStyle={{ display: 'grid', gap: 22 }}>
        <p className={styles.sectionDescription}>Enter values for a case to see how this rule evaluates. These values are not saved with the discount.</p>
        {draft.tuitionScope && <FieldGrid columns={1}>
          <Select label={draft.tuitionScope === 'additional' ? 'Is this an additional subscription?' : 'Is the teacher the student?'} value={scopeAnswer} onChange={event => setScopeAnswer(event.target.value)}>
            <option value="">Not provided</option><option value="yes">Yes</option><option value="no">No</option>
          </Select>
        </FieldGrid>}
        <FieldGrid>{[...new Set(draft.conditions.map(condition => condition.field))].map(key => {
          const field = discountFields.find(item => item.key === key)!
          return key === 'familyStudents' ? <Select key={key} label="Another actively enrolled student in the same family?" value={facts[key] || ''} onChange={event => setFacts(current => ({ ...current, [key]: event.target.value }))}><option value="">Not provided</option><option value="2">Yes</option><option value="1">No</option></Select> : field.type === 'choice' ? <Select key={key} label={`Check ${field.label}`} value={facts[key] || ''} onChange={event => setFacts(current => ({ ...current, [key]: event.target.value }))}><option value="">Not provided</option>{field.options.map(option => <option key={option} value={option}>{option}</option>)}</Select>
            : <Input key={key} label={`Check ${field.label} (${field.unit})`} type="number" min={field.min} step={1} value={facts[key] || ''} onChange={event => setFacts(current => ({ ...current, [key]: event.target.value }))} />
        })}</FieldGrid>
        <p role="status">{eligibility === 'eligible' ? 'Eligible' : eligibility === 'not-eligible' ? 'Not eligible' : 'Cannot determine eligibility — complete the rule and provide the required values.'}</p>
      </DenseSectionPanel>
    </form> : value.length ? <ul className={styles.libraryList} aria-label="School discounts">{value.map(discount => <li key={discount.id} className={styles.libraryRow}>
      <div className={styles.materialEditorHeader}><strong>{discount.name}</strong><div className={styles.headerActions}><ControlButton type="button" kind="icon" aria-label={`Edit discount ${discount.name}`} disabled={policyEditing} onClick={() => edit(discount)}><Pencil size={16} aria-hidden="true" /></ControlButton><ControlButton type="button" kind="icon" aria-label={`Delete discount ${discount.name}`} disabled={policyEditing} onClick={() => { if (window.confirm(`Delete ${discount.name}?`)) onSave(value.filter(item => item.id !== discount.id)) }}><Trash2 size={16} aria-hidden="true" /></ControlButton></div></div>
      <p>{discount.unit === '%' ? `${discount.amount}%` : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(discount.amount))} off</p>
      {(discount.startsOn || discount.endsOn) && <p>{discount.startsOn ? `From ${discount.startsOn}` : 'Available now'}{discount.endsOn ? ` · Through ${discount.endsOn}` : ' · No end date'}</p>}
      {discount.tuitionScope && <p>{tuitionLabels[discount.tuitionScope]}</p>}
      <p>{discount.match === 'all' ? 'All conditions must match' : 'Any condition may match'}</p>
      <ul>{discount.conditions.map(condition => <li key={condition.id}>{discountConditionLabel(condition)}</li>)}</ul>
    </li>)}</ul> : <EmptyState variant="embedded" density="compact" icon={<BadgePercent size={28} aria-hidden="true" />} title="No discounts yet" description="Add a discount and set the conditions for who qualifies." />}
  </DenseSectionPanel></>
}
