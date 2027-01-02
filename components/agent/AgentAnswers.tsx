import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { DetailField } from '@/components/ui/DetailField'
import { FieldValue } from '@/components/ui/FieldValue'
import { LessonSummary } from '@/components/ui/LessonSummary'
import { colors, spacing, typography } from '@/lib/tokens'
import type { ReportingAskAnswer } from '@/lib/reporting-ask'

const stack = { display: 'grid', gap: spacing.sm, maxWidth: 420, minWidth: 0, fontVariantNumeric: 'tabular-nums' }
const secondary = { color: colors.textSecondary, fontSize: typography.sizeBase }

export function AvailabilityAnswer({ openings, latest }: {
  openings: NonNullable<ReportingAskAnswer['openings']>
  latest: boolean
}) {
  const { instrument, duration, date, notice, slots } = openings
  const title = openings.teacher || openings.student + ' · Makeup'
  if (!slots.length) return null
  const sharedRoom = slots.every(slot => slot.room === slots[0].room) ? slots[0].room : null
  const table = <ResponsiveDataTable
    ariaLabel={title + ' openings on ' + date}
    minDesktopWidth={0} stickyHeader={false} density="compact" style={{ border: 0 }}
    rows={slots} getRowKey={slot => slot.start} emptyContent={null}
    columns={[
      { id: 'start', header: 'Start', width: '1fr', render: slot => <strong>{slot.start}</strong> },
      { id: 'end', header: 'End', width: '1fr', render: slot => slot.end },
      ...(sharedRoom === null ? [{ id: 'room', header: 'Room', width: '1.5fr', render: (slot: typeof slots[number]) => slot.room }] : []),
    ]}
  />
  if (!latest) return <details style={stack}>
    <summary style={{ cursor: 'pointer', ...secondary }}>
      {title} · {date} · {duration} min
    </summary>
    <div><LessonSummary instrument={instrument} duration={duration} /></div>
    {notice && <div>{notice}</div>}
    {table}
    {sharedRoom && <div style={secondary}>{sharedRoom}</div>}
  </details>

  return <div style={stack}>
    {notice && <div>{notice}</div>}
    <div>
      <FieldValue><strong>{title}</strong> · {date}</FieldValue>
      <div style={secondary}><LessonSummary instrument={instrument} duration={duration} />{sharedRoom && ' · ' + sharedRoom}</div>
    </div>
    {table}
  </div>
}

export function EvidenceAnswer({ blocks }: { blocks: NonNullable<ReportingAskAnswer['blocks']> }) {
  return <div style={stack}>
    {blocks.map((block, index) => <div key={index} style={stack}>
      {block.items.length ? <ResponsiveDataTable
        ariaLabel={block.title + ' by ' + block.label}
        minDesktopWidth={0} stickyHeader={false} density="compact" style={{ border: 0 }}
        rows={block.items} getRowKey={row => String(block.items.indexOf(row))} emptyContent={null}
        columns={[
          { id: 'label', header: block.title, width: '2fr', render: row => row.label },
          { id: 'value', header: block.label, align: 'right', width: '1fr', render: row => <strong>{row.value}</strong> },
        ]}
      /> : block.prose ? <FieldValue>
        {block.prose.map((part, i) => part.bold ? <strong key={i}>{part.text}</strong> : part.text)}
      </FieldValue> : <FieldValue>
        {block.subject && <><strong>{block.subject}</strong>{block.phrase || ' · '}</>}
        <strong>{block.summary}</strong>{block.phrase && ').'}
      </FieldValue>}
      <div style={secondary}>{block.caption}</div>
      {block.notes.map(note => <div key={note}>{note}</div>)}
    </div>)}
  </div>
}

export function FinancialAnswer({ result }: { result: ReportingAskAnswer }) {
  const { financial, metrics } = result
  if (!financial || !metrics?.[financial.primary] || metrics[financial.primary].value === 'Unavailable') return <div style={{ whiteSpace: 'pre-line' }}>{result.answer}</div>
  const main = metrics[financial.primary]
  const label = main.label === 'Accounts with failed payments' && main.value === '1'
    ? 'account with failed payments' : main.label.toLowerCase()
  return <div style={stack}>
    <div>
      <FieldValue><strong style={{ fontSize: typography.sizeXl }}>{main.value}</strong> {label}</FieldValue>
      <div style={secondary}>{financial.caption}</div>
    </div>
    <dl style={{ margin: 0 }}>
      {metrics.map((metric, index) => index === financial.primary ? null :
        <div key={metric.label} style={{ display: 'flex', justifyContent: 'space-between', gap: spacing.md, paddingBlock: spacing.xs }}>
          <dt style={secondary}>{metric.label}</dt>
          <dd style={{ margin: 0 }}><FieldValue>{metric.value}</FieldValue></dd>
        </div>)}
    </dl>
  </div>
}

type Comparison = { label: string; current: string; proposed: string }

export function LessonComparison({ rows }: { rows: Comparison[] }) {
  const changes = rows.filter(row => row.current !== row.proposed)
  const shared = rows.filter(row => row.current === row.proposed && row.current)
  return <div style={stack}>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.md }}>
      {(['current', 'proposed'] as const).map(side =>
        <DetailField key={side} label={side === 'current' ? 'Current' : 'Proposed'}>
          {changes.map(row => <FieldValue key={row.label}>
            {side === 'proposed' ? <strong>{row[side]}</strong> : row[side]}
          </FieldValue>)}
        </DetailField>)}
    </div>
    {shared.length > 0 && <div style={secondary}>{shared.map(row => row.current).join(' · ')}</div>}
  </div>
}
