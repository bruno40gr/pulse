'use client'

import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Switch } from '@/components/ui/Switch'
import { Textarea } from '@/components/ui/Textarea'
import styles from './school-setup.module.css'

export default function EventTypeEditor({ values, onValue }: {
  values: Record<string, string>
  onValue: (key: string, value: string) => void
}) {
  return <div className={styles.serviceSettings}>
    <FieldGrid columns={1}>
      <Input label="Name" required value={values.name || ''} onChange={event => onValue('name', event.target.value)} />
      <Textarea label="What it is" value={values.description || ''} onChange={event => onValue('description', event.target.value)} />
    </FieldGrid>
    <div>
      <div className={styles.settingSwitch}><Switch label="Available" checked={values.enabled === 'Yes'} onChange={event => onValue('enabled', event.target.checked ? 'Yes' : 'No')} /></div>
      <div className={styles.settingSwitch}><Switch label="Requires staff?" checked={values.requiresStaff === 'Yes'} onChange={event => onValue('requiresStaff', event.target.checked ? 'Yes' : 'No')} /></div>
      <div className={styles.settingSwitch}><Switch label="Automatically fill open seats from the waitlist" checked={values.autoPromoteWaitlist === 'Yes'} onChange={event => onValue('autoPromoteWaitlist', event.target.checked ? 'Yes' : 'No')} /></div>
      {values.requiresStaff === 'Yes' && <FieldGrid columns={1}>
        <Input label="Minimum staff" type="number" min={1} max={999} step={1} required value={values.minimumStaff || ''} onChange={event => onValue('minimumStaff', event.target.value)} />
      </FieldGrid>}
    </div>
  </div>
}