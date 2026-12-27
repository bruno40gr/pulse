'use client'

import { FieldGrid } from '@/components/academy/ui/FieldGrid'
import { Input } from '@/components/academy/ui/Input'
import { SectionTitle } from '@/components/academy/ui/SectionTitle'
import { editFormatPrices, draftPairs, formatRows, lessonFormats, serviceDurationRates, selection, type DurationRate } from './setup-content'
import styles from './school-setup.module.css'

/** One price per lesson length. A plan and a service that has its own price store the same shape,
 *  so both share this control; only the lengths differ, because a service offers the ones it teaches. */
function DurationPricing({ title, rates, lengths = [30, 45, 60], columns = 1, onChange }: { title: string; rates: DurationRate[]; lengths?: number[]; columns?: 1 | 2; onChange: (value: string) => void }) {
  return <section className={styles.formStack} aria-label={title}>
    <SectionTitle as="h3">{title}</SectionTitle>
    <div className={styles.priceFields}><FieldGrid columns={columns}>{lengths.map(minutes => <Input key={minutes} label={`${minutes} minutes (USD)`} aria-label={`${title} price for ${minutes} minutes (USD)`} type="number" min={0} step="0.01" value={rates.find(rate => rate.minutes === minutes)?.price || ''} onChange={event => {
      const next = rates.filter(rate => rate.minutes !== minutes)
      if (event.target.value !== '') next.push({ minutes, price: event.target.value })
      onChange(JSON.stringify(next.sort((a, b) => a.minutes - b.minutes)))
    }} />)}</FieldGrid></div>
  </section>
}
type Values = Record<string, string>
export default function LessonPricing({ values, lengths = [30, 45, 60], service = false, onChange }: {
  values: Values; lengths?: number[]; service?: boolean; onChange: (values: Values) => void
}) {
  const restricted = service && values.offeredPairs !== undefined
  const pairs = restricted ? draftPairs(values) : null
  const standard = serviceDurationRates(values)
  const rows = formatRows(values, true)
  const offered = service ? selection(values.formats) : lessonFormats.map(item => item.id)
  const explicitPrivate = rows.some(row => row.format === 'private')
  const single = service && offered.length === 1 && values.formatDurationPrices === undefined
  const title = single ? lessonFormats.find(item => item.id === offered[0])?.label : 'Standard / private'
  const options = (rates: DurationRate[]) => [...new Set([...lengths, ...rates.map(row => row.minutes)])].sort((a, b) => a - b)
  const columns = service ? 2 : 1
  return <div className={styles.formStack}>
    {!restricted && (!explicitPrivate || standard.length > 0) && <DurationPricing title={explicitPrivate ? 'Standard' : title || 'Standard'} rates={standard} lengths={options(standard)} columns={columns}
      onChange={value => onChange({ ...values, durationPrices: value === '[]' ? '' : value })} />}
    {(!single || restricted) && lessonFormats.map(({ id, label }) => {
      const rates = rows.filter(row => row.format === id).map(({ minutes, price }) => ({ minutes, price }))
      if (!rates.length && ((!restricted && id === 'private') || !offered.includes(id))) return null
      const visible = restricted ? lengths.filter(n => pairs?.some(row => row.format === id && row.minutes === n)) : options(rates)
      if (!visible.length) return null
      return <DurationPricing key={id} title={label} rates={rates} lengths={visible} columns={columns}
        onChange={value => onChange(editFormatPrices(values, id, value))} />
    })}
  </div>
}
