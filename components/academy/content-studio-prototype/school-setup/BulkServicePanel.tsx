'use client'

import { useState } from 'react'
import { Button } from '@/components/academy/ui/Button'
import { Checkbox } from '@/components/academy/ui/Checkbox'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/academy/ui/Modal'
import { SectionTitle } from '@/components/academy/ui/SectionTitle'
import { bulkLevelStates, bulkPlanStates, editedChecks, defaultLevelNames, lessonFormats, planLabelFor, schedulingChoices, selection, type SetupRecord, type ServiceBulkChanges } from './setup-content'
import styles from './school-setup.module.css'

/**
 * Bulk edit shows every field and every choice, with the current values already ticked. Edit any of
 * them and only what differs from the starting state is written - there is no "should this apply?"
 * switch, because a switch that reveals content makes the dialog resize under the reader's hand.
 */
export default function BulkServicePanel({ services, plans, levelNames, enabledLevels, onClose, onApply }: {
  services: SetupRecord[]
  plans: SetupRecord[]
  levelNames: Record<string, string>
  enabledLevels: string[]
  onClose: () => void
  onApply: (changes: ServiceBulkChanges) => Promise<boolean>
}) {
  const seed = services[0]?.values || {}
  const [formats, setFormats] = useState<string[]>(selection(seed.formats))
  const [scheduling, setScheduling] = useState<string[]>(selection(seed.scheduling))
  const [initialLevels] = useState(() => bulkLevelStates(services, enabledLevels))
  const [levels, setLevels] = useState(initialLevels)
  const [initialPlans] = useState(() => bulkPlanStates(services, plans))
  const [plansChosen, setPlansChosen] = useState(initialPlans)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const pick = (current: string[], set: (value: string[]) => void, id: string, checked: boolean) =>
    set(checked ? [...new Set([...current, id])] : current.filter(value => value !== id))
  const same = (a: string[], b: string[]) => a.length === b.length && a.every(value => b.includes(value))

  const changes: ServiceBulkChanges = {}
  if (!same(formats, selection(seed.formats))) changes.formats = formats
  if (!same(scheduling, selection(seed.scheduling))) changes.scheduling = scheduling
  const levelEdits = editedChecks(initialLevels, levels)
  if (levelEdits.removed.length || levelEdits.added.length) {
    changes.initialLevelIds = levelEdits.removed
    changes.levelIds = levelEdits.added
  }
  const planEdits = editedChecks(initialPlans, plansChosen)
  if (planEdits.removed.length || planEdits.added.length) {
    changes.initialPlanIds = planEdits.removed
    changes.planIds = planEdits.added
  }
  const anyChange = Object.keys(changes).length > 0
  const apply = async () => {
    if (saving || !anyChange) return
    setSaving(true)
    setFailed(false)
    try {
      if (!await onApply(changes)) setFailed(true)
    } catch {
      setFailed(true)
    } finally { setSaving(false) }
  }
  const close = () => { if (!saving) onClose() }

  const group = (title: string, children: React.ReactNode) => <section inert={saving || undefined} className={styles.formStack}>
    <SectionTitle as="h3" style={{ marginBottom: 0 }}>{title}</SectionTitle>
    <div className={styles.stackedChoices}>{children}</div>
  </section>

  return <Modal isOpen onClose={close} size="md" layout="fixed">
    <ModalHeader title={`Edit ${services.length} ${services.length === 1 ? 'service' : 'services'}`} onClose={close} />
    <ModalBody style={{ display: 'grid', gap: 24, alignContent: 'start' }}>
      {group('Lesson formats', lessonFormats.map(format => <Checkbox key={format.id} label={format.label} checked={formats.includes(format.id)} onChange={event => pick(formats, setFormats, format.id, event.target.checked)} />))}
      {group('Scheduling', schedulingChoices.map(option => <Checkbox key={option.value} label={option.label} checked={scheduling.includes(option.value)} onChange={event => pick(scheduling, setScheduling, option.value, event.target.checked)} />))}
      {group('Levels', enabledLevels.map(id => <Checkbox key={id} label={levelNames[id] || defaultLevelNames[id]}
        checked={levels[id] === true} indeterminate={levels[id] === 'mixed'}
        onChange={event => setLevels({ ...levels, [id]: event.target.checked })} />))}
      {group('Pricing models', plans.map(plan => <Checkbox key={plan.id} label={planLabelFor(plan, services.length === 1 ? seed : {})}
        checked={plansChosen[plan.id] === true} indeterminate={plansChosen[plan.id] === 'mixed'}
        onChange={event => setPlansChosen({ ...plansChosen, [plan.id]: event.target.checked })} />))}
    </ModalBody>
    <ModalFooter leading={failed && <span className={styles.error} role="alert">Not saved</span>}>
      <Button variant="secondary" disabled={saving} onClick={close}>Cancel</Button>
      <Button variant="primary" disabled={saving || !anyChange} onClick={apply}>Apply to {services.length}</Button>
    </ModalFooter>
  </Modal>
}
