'use client'

import { FieldGrid } from '@/beta-source/components/ui/FieldGrid'
import { Input } from '@/beta-source/components/ui/Input'
import { SectionTitle } from '@/beta-source/components/ui/SectionTitle'
import type { DurationRate } from './setup-content'
import styles from './school-setup.module.css'

/** One price per lesson length. A plan and a service that has its own price store the same shape,
 *  so both share this control; only the lengths differ, because a service offers the ones it teaches. */
export default function DurationPricing({ rates, lengths = [30, 45, 60], columns = 1, onChange }: { rates: DurationRate[]; lengths?: number[]; columns?: 1 | 2; onChange: (value: string) => void }) {
  return <section className={styles.formStack} aria-label="Prices by lesson length">
    <SectionTitle>Lesson prices (USD)</SectionTitle>
    <FieldGrid columns={columns}>{lengths.map(minutes => <Input key={minutes} label={`${minutes} minutes (USD)`} aria-label={`Price for ${minutes} minutes (USD)`} type="number" min={0} step="0.01" value={rates.find(rate => rate.minutes === minutes)?.price || ''} onChange={event => {
      const next = rates.filter(rate => rate.minutes !== minutes)
      if (event.target.value !== '') next.push({ minutes, price: event.target.value })
      onChange(JSON.stringify(next.sort((a, b) => a.minutes - b.minutes)))
    }} />)}</FieldGrid>
  </section>
}