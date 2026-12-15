'use client'

import { GraduationCap, Landmark, Plus, Receipt, Search } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ResponsiveDataTable, type DataTableColumn } from '@/components/ui/DataGridTable'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { EmptyState, emptyTextStyle } from '@/components/ui/EmptyState'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { colors, radius, spacing, typography } from '@/lib/tokens'

type ExampleRow = { id: string; name: string; status: string }

const columns: DataTableColumn<ExampleRow, never>[] = [
  { id: 'name', header: 'Contact', width: 'minmax(160px, 1fr)', render: row => row.name },
  { id: 'status', header: 'Status', width: '120px', render: row => <Badge size="sm">{row.status}</Badge> },
]

const frame = {
  display: 'grid',
  alignContent: 'start',
  gap: spacing.md,
  background: colors.surface,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.xl,
  padding: spacing.lg,
  minWidth: 0,
} as const

const caption = { ...typography.label, color: colors.text, margin: 0 } as const
const when = { ...typography.helper, color: colors.textMuted, margin: 0 } as const
const addSlot = {
  border: `1px dashed ${colors.border}`,
  borderRadius: radius.lg,
  padding: spacing.sm,
} as const

function Example({ code, name, use, children }: { code: string; name: string; use: string; children: React.ReactNode }) {
  return <div style={frame}>
    <div>
      <p style={caption}>{code} · {name}</p>
      <p style={when}>{use}</p>
    </div>
    {children}
  </div>
}

/** The empty-state pattern set, rendered with the production components and fictional data. */
export function EmptyStateShowcase() {
  return <section id="empty-states" aria-label="Empty states" style={{ marginBottom: spacing['3xl'], minWidth: 0 }}>
    <SectionLabel>Empty states</SectionLabel>
    <p style={{ ...typography.bodySmall, color: colors.textSecondary, margin: `${spacing.xs} 0 ${spacing.lg}` }}>
      The rule and its patterns. Each example is the shared component with fictional data; one
      icon names the missing record.
    </p>

    <div style={{ display: 'grid', alignItems: 'start', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: spacing.lg }}>
      <Example code="E1" name="Page empty" use="The page's whole content is the collection.">
        <EmptyState icon={<Landmark />} title="No funding programs yet"
          description="Add the funding organization you work with before assigning funded students."
          action={<Button><Plus size={16} />Add funding program</Button>} />
      </Example>

      <Example code="E2" name="Panel empty" use="A card or panel holds the collection.">
        <DenseSectionPanel title="Allocations">
          <EmptyState icon={<Receipt />} variant="embedded" density="compact" title="No allocations yet"
            description="A funded student's services appear here once the case is assigned." />
        </DenseSectionPanel>
      </Example>

      <Example code="E3" name="Table empty, title" use="A table is empty with nothing useful to add; the title alone, no icon.">
        <ResponsiveDataTable ariaLabel="Contacts" rows={[]} columns={columns} getRowKey={row => row.id}
          minDesktopWidth={0} emptyContent="No contacts found" />
      </Example>

      <Example code="E4" name="Table empty, next step" use="A table is empty and one action starts the work.">
        <ResponsiveDataTable ariaLabel="Enrolments" rows={[]} columns={columns} getRowKey={row => row.id}
          minDesktopWidth={0} emptyContent={<EmptyState icon={<GraduationCap />} title="No enrolments yet"
            description="Add a student to begin their enrolment."
            action={<Button variant="secondary">Add student</Button>} />} />
      </Example>

      <Example code="E5" name="Filtered result" use="Filters or search returned nothing.">
        <ResponsiveDataTable ariaLabel="Contacts" rows={[]} columns={columns} getRowKey={row => row.id}
          minDesktopWidth={0} emptyContent={<EmptyState icon={<Search />} title="No matching contacts"
            description="Try another name, or clear the filters to see everyone."
            action={<Button variant="secondary">Clear filters</Button>} />} />
      </Example>

      <Example code="E6" name="Inline line" use="A small sub-section of a populated panel is empty.">
        <DenseSectionPanel title="Follow-up">
          <p style={{ ...typography.bodySmall, margin: 0, color: colors.textSecondary }}>Open until Friday</p>
          <p style={emptyTextStyle}>No follow-up scheduled.</p>
        </DenseSectionPanel>
      </Example>

      <Example code="E7" name="Add slot" use="A repeatable slot is empty and is also the add target.">
        <DenseSectionPanel title="Siblings" actions={<Button size="sm" variant="secondary"><Plus size={14} />Add sibling</Button>}>
          <div style={{ ...addSlot, ...emptyTextStyle }}>No siblings added yet.</div>
        </DenseSectionPanel>
      </Example>

      <Example code="E8" name="Not an empty state" use="Loading shows a skeleton; a failure shows the error and its retry.">
        <div style={{ display: 'grid', gap: spacing.md }}>
          <LoadingSkeleton label="Loading templates" variant="cards" rows={1} />
          <Notice variant="error">Content could not be loaded. <Button size="sm" variant="ghost">Retry</Button></Notice>
        </div>
      </Example>
    </div>

    <div style={{ display: 'grid', alignItems: 'start', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: spacing.lg, marginTop: spacing.xl }}>
      <DenseSectionPanel title="Do">
        <ul style={{ margin: 0, paddingLeft: spacing.lg, ...typography.bodySmall, color: colors.text, display: 'grid', gap: spacing.xs }}>
          <li>“No events yet” for an unfiltered list.</li>
          <li>“No matching contacts” with Clear filters while a search is active.</li>
          <li>Title, one sentence, the next action.</li>
          <li>The skeleton until the request settles.</li>
          <li>The shared EmptyState and emptyTextStyle.</li>
        </ul>
      </DenseSectionPanel>
      <DenseSectionPanel title="Don't">
        <ul style={{ margin: 0, paddingLeft: spacing.lg, ...typography.bodySmall, color: colors.text, display: 'grid', gap: spacing.xs }}>
          <li>“No events found.” with a full stop.</li>
          <li>“No contacts yet” while a search is running.</li>
          <li>A paragraph explaining how templates or funding work.</li>
          <li>“No templates yet” during the first second of a visit.</li>
          <li>An empty state over a failed request.</li>
        </ul>
      </DenseSectionPanel>
    </div>
  </section>
}
