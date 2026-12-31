'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarDays, CalendarX, Mail, Phone, UserRound } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { EmptyState } from '@/components/ui/EmptyState'
import { Select } from '@/components/ui/Select'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import { formatInterval, windowShortlist, type CoverageStaff, type Interval, type ShortlistEntry } from '@/lib/admin-duty-coverage'
import type { EventShortlist, FreedSlotNotice, OpeningClosingSummary, StaffDay } from '@/lib/admin-duty-day'
import type { CalendarDuty } from './AdminDutyCalendar'

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

const formatClock12 = (minutes: number) => {
  const hours24 = Math.floor(minutes / 60) % 24
  const mins = minutes % 60
  const period = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 || 12
  return `${hours12}:${String(mins).padStart(2, '0')} ${period}`
}

const formatWindow12 = (interval: Interval) => `${formatClock12(interval.from)}–${formatClock12(interval.to)}`

function ContactLinks({ entry }: { entry: { staffId: string; name: string; phone: string | null; email: string | null } }) {
  const hasProfile = UUID_RE.test(entry.staffId)
  const linkStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    fontSize: typography.sizeSm,
    fontWeight: typography.weightMedium,
    color: colors.teal,
    textDecoration: 'none',
    padding: '3px 8px',
    borderRadius: radius.sm,
    border: `1px solid ${colors.border}`,
    background: colors.surface,
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
      {entry.phone && (
        <a href={`tel:${entry.phone}`} style={linkStyle} aria-label={`Call ${entry.name}`}>
          <Phone size={12} aria-hidden /> Call
        </a>
      )}
      {entry.email && (
        <a href={`mailto:${entry.email}`} style={linkStyle} aria-label={`Email ${entry.name}`}>
          <Mail size={12} aria-hidden /> Email
        </a>
      )}
      {hasProfile && (
        <Link href={`/dashboard/contacts?contact=${encodeURIComponent(entry.staffId)}`} style={linkStyle}>
          <UserRound size={12} aria-hidden /> Contact
        </Link>
      )}
      {!entry.phone && !entry.email && !hasProfile && (
        <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>No contact on file</span>
      )}
    </div>
  )
}

function ShortlistRows({
  verdicts,
  emptyMessage,
  actionLabel,
  onAction,
  busy,
}: {
  verdicts: readonly ShortlistEntry[]
  emptyMessage: string
  actionLabel?: string
  onAction?: (entry: ShortlistEntry) => void
  busy?: boolean
}) {
  const [showUnavailable, setShowUnavailable] = useState(false)
  const free = verdicts.filter(item => item.free)
  const unavailable = verdicts.filter(item => !item.free)

  return (
    <div style={{ display: 'grid', gap: spacing.sm }}>
      {free.length === 0 ? (
        <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textMuted }}>{emptyMessage}</p>
      ) : (
        <div style={{ display: 'grid', gap: spacing.xs }}>
          {free.map(entry => (
            <div
              key={entry.staffId}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.md,
                flexWrap: 'wrap',
                padding: `${spacing.sm} ${spacing.md}`,
                borderRadius: radius.md,
                border: `1px solid ${colors.border}`,
                background: colors.surface,
              }}
            >
              <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: typography.sizeBase, fontWeight: typography.weightSemibold, color: colors.text }}>
                    {entry.name}
                  </span>
                  <Badge variant="success" size="sm">Free</Badge>
                  {entry.freedReason && (
                    <Badge variant={entry.freedLate ? 'warning' : 'info'} size="sm">
                      {entry.freedLate ? 'Late cancellation' : 'Cancelled lesson'}
                    </Badge>
                  )}
                </div>
                <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{entry.reason}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                <ContactLinks entry={entry} />
                {actionLabel && onAction && (
                  <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => onAction(entry)}>
                    {actionLabel}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {unavailable.length > 0 && (
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowUnavailable(open => !open)}>
            {showUnavailable ? `Hide unavailable (${unavailable.length})` : `Show unavailable (${unavailable.length})`}
          </Button>
          {showUnavailable && (
            <div style={{ display: 'grid', gap: spacing.xs, marginTop: spacing.xs }}>
              {unavailable.map(entry => (
                <div
                  key={entry.staffId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                    flexWrap: 'wrap',
                    padding: `${spacing.xs} ${spacing.md}`,
                    borderRadius: radius.md,
                    background: colors.backgroundSecondary,
                  }}
                >
                  <span style={{ fontSize: typography.sizeSm, fontWeight: typography.weightMedium, color: colors.textSecondary }}>
                    {entry.name}
                  </span>
                  <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>{entry.reason}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function OpeningClosingCard({
  title,
  summary,
  duty,
  onStage,
  busy,
}: {
  title: string
  summary: OpeningClosingSummary
  duty: CalendarDuty | null
  onStage: (duty: CalendarDuty, staffId: string, window: Interval) => void
  busy?: boolean
}) {
  const coverWindow = summary.window
  const freeCount = summary.verdicts.filter(item => item.free).length
  const badgeVariant = summary.coveredBy.length > 0 ? 'success' : freeCount > 0 ? 'warning' : 'error'
  const badgeLabel = summary.coveredBy.length > 0
    ? `Covered by ${summary.coveredBy.join(', ')}`
    : freeCount > 0
      ? `${freeCount} free to cover`
      : 'No cover free'

  return (
    <DenseSectionPanel
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
          <span style={{ fontSize: typography.sizeMd, fontWeight: typography.weightSemibold, color: colors.text }}>{title}</span>
          {summary.window && (
            <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>{formatWindow12(summary.window)}</span>
          )}
        </div>
      }
      actions={<Badge variant={badgeVariant} size="sm">{badgeLabel}</Badge>}
    >
      {!summary.window ? (
        <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textMuted }}>Academy is closed on this date.</p>
      ) : (
        <ShortlistRows
          verdicts={summary.verdicts}
          emptyMessage={`Nobody is free and qualified for ${title.toLowerCase()} (${formatInterval(summary.window)}).`}
          actionLabel={duty ? `Stage ${duty.name.toLowerCase()}` : undefined}
          onAction={duty && coverWindow ? entry => onStage(duty, entry.staffId, coverWindow) : undefined}
          busy={busy}
        />
      )}
    </DenseSectionPanel>
  )
}

export default function AdminDutyCoverView({
  hours,
  staff,
  duties,
  opening,
  closing,
  cancellations,
  events,
  onStageCover,
  busy,
}: {
  hours: Interval | null
  staff: readonly StaffDay[]
  duties: readonly CalendarDuty[]
  opening: OpeningClosingSummary
  closing: OpeningClosingSummary
  cancellations: readonly FreedSlotNotice[]
  events: readonly EventShortlist[]
  onStageCover: (duty: CalendarDuty, staffId: string, window: Interval, note?: string) => void
  busy?: boolean
}) {
  const scheduledStaff = useMemo(
    () => [...staff].filter(person => person.windows.length > 0 || person.blocks.length > 0).sort((a, b) => b.blocks.length - a.blocks.length || a.name.localeCompare(b.name)),
    [staff],
  )
  const [sickStaffId, setSickStaffId] = useState<string>(() => scheduledStaff[0]?.id ?? staff[0]?.id ?? '')
  const [stagedFeedback, setStagedFeedback] = useState<string>('')
  const selectedSick = useMemo(
    () => staff.find(person => person.id === sickStaffId) ?? scheduledStaff[0] ?? staff[0] ?? null,
    [staff, scheduledStaff, sickStaffId],
  )

  const coverageStaff: CoverageStaff[] = useMemo(
    () => staff.map(person => ({
      id: person.id,
      name: person.name,
      dutyIds: person.dutyIds ?? [],
      locationIds: person.locationIds,
      windows: person.windows,
      busy: person.blocks
        .filter(block => block.kind === 'lesson' || block.kind === 'break' || (block.kind === 'duty' && block.priority === 'hold'))
        .map(block => ({ interval: { from: block.from, to: block.to }, why: block.label })),
      phone: person.phone ?? null,
      email: person.email ?? null,
      freedSlots: person.freedSlots ?? [],
    })),
    [staff],
  )

  const openDuty = useMemo(() => duties.find(item => item.id === opening.dutyId) ?? duties.find(item => /\bopen/i.test(item.name)) ?? null, [duties, opening.dutyId])
  const closeDuty = useMemo(() => duties.find(item => item.id === closing.dutyId) ?? duties.find(item => /\bclos/i.test(item.name)) ?? null, [duties, closing.dutyId])
  const defaultDuty = duties[0] ?? null

  const stageWithNotice = (duty: CalendarDuty, staffId: string, window: Interval, note?: string) => {
    const person = staff.find(item => item.id === staffId)
    onStageCover(duty, staffId, window, note)
    setStagedFeedback(`Staged ${duty.name} for ${person?.name ?? 'staff'} (${formatWindow12(window)}). Click Save changes above to apply.`)
  }

  // Blocks belonging to the staff member who called in sick (duties first, then lessons)
  const sickBlocks = useMemo(() => {
    if (!selectedSick) return []
    return selectedSick.blocks.filter(block => block.kind === 'duty' || block.kind === 'lesson')
  }, [selectedSick])

  return (
    <div style={{ display: 'grid', gap: spacing.xl }}>
      {stagedFeedback && (
        <div
          role="status"
          style={{
            padding: `${spacing.sm} ${spacing.md}`,
            borderRadius: radius.md,
            background: colors.surfaceMuted,
            color: colors.teal,
            fontSize: typography.sizeBase,
            fontWeight: typography.weightMedium,
          }}
        >
          {stagedFeedback}
        </div>
      )}

      {/* 1. Opening & Closing cover */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: spacing.lg }}>
        <OpeningClosingCard title="Opening" summary={opening} duty={openDuty} onStage={(duty, staffId, win) => stageWithNotice(duty, staffId, win)} busy={busy} />
        <OpeningClosingCard title="Closing" summary={closing} duty={closeDuty} onStage={(duty, staffId, win) => stageWithNotice(duty, staffId, win)} busy={busy} />
      </div>

      {/* 2. Slots freed by cancellations */}
      <DenseSectionPanel
        title="Slots freed by cancellations"
        actions={<Badge variant={cancellations.some(item => item.late) ? 'warning' : 'neutral'} size="sm">{cancellations.length} {cancellations.length === 1 ? 'slot' : 'slots'}</Badge>}
      >
        {cancellations.length === 0 ? (
          <EmptyState variant="embedded" density="compact" icon={<CalendarX />} title="No lessons were cancelled on this date" />
        ) : (
          <div style={{ display: 'grid', gap: spacing.sm }}>
            {cancellations.map(item => {
              const targetDuty = defaultDuty
              return (
                <div
                  key={item.occurrenceId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                    flexWrap: 'wrap',
                    padding: `${spacing.sm} ${spacing.md}`,
                    borderRadius: radius.md,
                    border: `1px solid ${colors.border}`,
                    background: colors.surface,
                  }}
                >
                  <div style={{ display: 'grid', gap: 2 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: typography.sizeBase, fontWeight: typography.weightSemibold, color: colors.text }}>
                        {item.staffName}
                      </span>
                      <span style={{ fontSize: typography.sizeBase, color: colors.textSecondary }}>
                        {formatWindow12({ from: item.from, to: item.to })}
                      </span>
                      <Badge variant={item.late ? 'warning' : 'neutral'} size="sm">
                        {item.late ? 'Late cancellation' : 'Cancelled lesson'}
                      </Badge>
                    </div>
                    <span style={{ fontSize: typography.sizeSm, color: colors.textMuted }}>{item.reason}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                    <ContactLinks entry={{ staffId: item.staffId, name: item.staffName, phone: item.phone, email: item.email }} />
                    {targetDuty && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => stageWithNotice(targetDuty, item.staffId, { from: item.from, to: item.to }, item.reason)}
                      >
                        Stage duty
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </DenseSectionPanel>

      {/* 3. Same-day sick cover */}
      <DenseSectionPanel
        title="Same-day sick cover"
        actions={
          staff.length > 0 ? (
            <div style={{ minWidth: 220 }}>
              <Select
                aria-label="Staff member needing cover"
                value={selectedSick?.id ?? ''}
                onChange={event => setSickStaffId(event.target.value)}
              >
                {staff.map(person => (
                  <option key={person.id} value={person.id}>
                    {person.name} ({person.blocks.filter(b => b.kind === 'lesson' || b.kind === 'duty').length} scheduled)
                  </option>
                ))}
              </Select>
            </div>
          ) : undefined
        }
      >
        {!selectedSick ? (
          <EmptyState variant="embedded" density="compact" icon={<UserRound />} title="No staff are scheduled on this date" />
        ) : sickBlocks.length === 0 ? (
          selectedSick.windows.length > 0 ? (
            <div style={{ display: 'grid', gap: spacing.md }}>
              <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textSecondary }}>
                {selectedSick.name} has no individual blocks booked today ({selectedSick.windows.map(formatWindow12).join(', ')}). Qualified staff free during that window:
              </p>
              <ShortlistRows
                verdicts={windowShortlist(selectedSick.windows[0], coverageStaff, { excludeStaffId: selectedSick.id })}
                emptyMessage="No other staff are free across that full shift window."
              />
            </div>
          ) : (
            <EmptyState variant="embedded" density="compact" icon={<UserRound />} title={`${selectedSick.name} has no shift or bookings on this date`} />
          )
        ) : (
          <div style={{ display: 'grid', gap: spacing.lg }}>
            {sickBlocks.map((block, index) => {
              const blockWindow: Interval = { from: block.from, to: block.to }
              const matchingDuty = block.kind === 'duty' && block.dutyId
                ? duties.find(item => item.id === block.dutyId) ?? null
                : null
              const verdicts = windowShortlist(blockWindow, coverageStaff, {
                dutyId: matchingDuty?.id ?? null,
                excludeStaffId: selectedSick.id,
              })
              const freeCount = verdicts.filter(item => item.free).length
              return (
                <div
                  key={`${block.kind}-${block.from}-${index}`}
                  style={{
                    display: 'grid',
                    gap: spacing.sm,
                    padding: spacing.md,
                    borderRadius: radius.md,
                    border: `1px solid ${colors.border}`,
                    background: colors.backgroundSecondary,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: typography.sizeBase, color: colors.text }}>{block.label}</strong>
                      <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{formatWindow12(blockWindow)}</span>
                      <Badge variant="neutral" size="sm">{block.kind === 'duty' ? 'Admin duty' : 'Lesson'}</Badge>
                    </div>
                    <Badge variant={freeCount > 0 ? 'success' : 'error'} size="sm">
                      {freeCount > 0 ? `${freeCount} qualified & free` : 'No cover free'}
                    </Badge>
                  </div>
                  <ShortlistRows
                    verdicts={verdicts}
                    emptyMessage={`No qualified staff are free ${formatWindow12(blockWindow)}.`}
                    actionLabel={matchingDuty ? 'Stage cover' : undefined}
                    onAction={matchingDuty ? entry => stageWithNotice(matchingDuty, entry.staffId, blockWindow, `Sick cover for ${selectedSick.name}`) : undefined}
                    busy={busy}
                  />
                </div>
              )
            })}
          </div>
        )}
      </DenseSectionPanel>

      {/* 4. Event staffing shortlists */}
      <DenseSectionPanel
        title="Event staffing shortlists"
        actions={<Badge variant="neutral" size="sm">{events.length} {events.length === 1 ? 'event' : 'events'}</Badge>}
      >
        {events.length === 0 ? (
          <EmptyState variant="embedded" density="compact" icon={<CalendarDays />} title={hours ? 'No events are scheduled on this date' : 'Academy is closed and no events are scheduled'} />
        ) : (
          <div style={{ display: 'grid', gap: spacing.lg }}>
            {events.map(event => {
              const freeCount = event.verdicts.filter(item => item.free).length
              return (
                <div
                  key={event.id}
                  style={{
                    display: 'grid',
                    gap: spacing.sm,
                    padding: spacing.md,
                    borderRadius: radius.md,
                    border: `1px solid ${colors.border}`,
                    background: colors.backgroundSecondary,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: typography.sizeBase, color: colors.text }}>{event.name}</strong>
                      <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{formatWindow12(event.window)}</span>
                      <Badge variant="info" size="sm">{event.eventTypeName}</Badge>
                      <Badge variant={freeCount >= event.minimumStaff ? 'success' : 'warning'} size="sm">
                        {freeCount} free · needs {event.minimumStaff}
                      </Badge>
                    </div>
                    <Link
                      href={`/dashboard/events/${encodeURIComponent(event.id)}`}
                      style={{ fontSize: typography.sizeSm, fontWeight: typography.weightMedium, color: colors.teal, textDecoration: 'none' }}
                    >
                      Open event →
                    </Link>
                  </div>
                  <ShortlistRows
                    verdicts={event.verdicts}
                    emptyMessage={`No qualified staff are free during ${formatWindow12(event.window)}.`}
                  />
                </div>
              )
            })}
          </div>
        )}
      </DenseSectionPanel>
    </div>
  )
}
