'use client'

import { useState } from 'react'
import { Button } from '@/beta-source/components/ui/Button'
import { Checkbox } from '@/beta-source/components/ui/Checkbox'
import { FieldGrid } from '@/beta-source/components/ui/FieldGrid'
import { Input } from '@/beta-source/components/ui/Input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/beta-source/components/ui/Modal'
import { Switch } from '@/beta-source/components/ui/Switch'
import { defaultLevelNames, levelIds, lessonFormats, planLabelFor, schedulingChoices, selection, serviceDurations, type SetupRecord, type DurationRate, type ServiceBulkChanges } from './setup-content'
import styles from './school-setup.module.css'

export default function BulkServicePanel({ services, plans, levelNames, onClose, onApply }: {
  services: SetupRecord[]
  plans: SetupRecord[]
  levelNames: Record<string, string>
  onClose: () => void
  onApply: (changes: ServiceBulkChanges) => void
}) {
  const [formats, setFormats] = useState<string[] | null>(null)
  const [scheduling, setScheduling] = useState<string[] | null>(null)
  const [levels, setLevels] = useState<string[] | null>(null)
  const [plansChosen, setPlansChosen] = useState<string[] | null>(null)
  const [prices, setPrices] = useState<Record<number, string> | null>(null)
  const lengths = [...new Set(services.flatMap(service => serviceDurations(service.values)))].sort((a, b) => a - b)
  const anyChange = Boolean(formats || scheduling || levels || plansChosen || prices)

  const pick = (current: string[] | null, set: (value: string[] | null) => void, id: string, checked: boolean) =>
    set(checked ? [...(current || []), id] : (current || []).filter(value => value !== id))

  const apply = () => {
    const changes: ServiceBulkChanges = {}
    if (formats) changes.formats = formats
    if (scheduling) changes.scheduling = scheduling
    if (levels) changes.levelIds = levels
    if (plansChosen) changes.planIds = plansChosen
    if (prices) {
      const rates: DurationRate[] = lengths.filter(minutes => prices[minutes]).map(minutes => ({ minutes, price: prices[minutes] }))
      if (rates.length) changes.rates = rates
    }
    onApply(changes)
  }

  return <Modal isOpen onClose={onClose} size="md">
    <ModalHeader title={`Edit ${services.length} ${services.length === 1 ? 'service' : 'services'}`} onClose={onClose} />
    <ModalBody style={{ display: 'grid', gap: 20 }}>
      <div className={styles.formStack}>
        <Switch label="Lesson formats" checked={formats !== null} onChange={event => setFormats(event.target.checked ? selection(services[0].values.formats) : null)} />
        {formats && <div className={styles.stackedChoices}>{lessonFormats.map(format => <Checkbox key={format.id} label={format.label} checked={formats.includes(format.id)} onChange={event => pick(formats, setFormats, format.id, event.target.checked)} />)}</div>}
      </div>
      <div className={styles.formStack}>
        <Switch label="Scheduling" checked={scheduling !== null} onChange={event => setScheduling(event.target.checked ? selection(services[0].values.scheduling) : null)} />
        {scheduling && <div className={styles.stackedChoices}>{schedulingChoices.map(option => <Checkbox key={option.value} label={option.label} checked={scheduling.includes(option.value)} onChange={event => pick(scheduling, setScheduling, option.value, event.target.checked)} />)}</div>}
      </div>
      <div className={styles.formStack}>
        <Switch label="Levels" checked={levels !== null} onChange={event => setLevels(event.target.checked ? selection(services[0].values.levelIds) : null)} />
        {levels && <div className={styles.stackedChoices}>{levelIds.map(id => <Checkbox key={id} label={levelNames[id] || defaultLevelNames[id]} checked={levels.includes(id)} onChange={event => pick(levels, setLevels, id, event.target.checked)} />)}</div>}
      </div>
      <div className={styles.formStack}>
        <Switch label="Pricing models" checked={plansChosen !== null} onChange={event => setPlansChosen(event.target.checked ? selection(services[0].values.planIds) : null)} />
        {plansChosen && <div className={styles.stackedChoices}>{plans.map(plan => <Checkbox key={plan.id} label={planLabelFor(plan, services[0].values)} checked={plansChosen.includes(plan.id)} onChange={event => pick(plansChosen, setPlansChosen, plan.id, event.target.checked)} />)}</div>}
      </div>
      <div className={styles.formStack}>
        <Switch label="Own prices" checked={prices !== null} onChange={event => setPrices(event.target.checked ? {} : null)} />
        {prices && <>
          <p className={styles.sectionDescription} role="note">Replaces the price of every selected class. A class keeps a price only for the lengths it teaches.</p>
          <div className={styles.priceFields}><FieldGrid columns={2}>{lengths.map(minutes => <Input key={minutes} label={`${minutes} minutes (USD)`} type="number" min={0} step="0.01" value={prices[minutes] || ''} onChange={event => setPrices({ ...prices, [minutes]: event.target.value })} />)}</FieldGrid></div>
        </>}
      </div>
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!anyChange} onClick={apply}>Apply to {services.length}</Button>
    </ModalFooter>
  </Modal>
}
