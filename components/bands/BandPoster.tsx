import Image from 'next/image'
import { PersonName } from '@/components/ui/PersonName'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { colors, radius, spacing, typography } from '@/lib/tokens'

export type BandPosterMember = { id: string; name: string; instrument?: string; instructor?: boolean }

/**
 * Read-only band presentation, shared by the Details page and any embed.
 * Logo, picture, members, then the facts — no cards, no metadata tags.
 */
export function BandPoster({ name, logo, image, description, members, instructor, schedule, status, onOpenMember, label = 'Band details' }: {
  name: string; logo?: string; image?: string; description?: string; members: BandPosterMember[]
  instructor?: string | null; schedule?: string | null; status?: string; onOpenMember?: (id: string) => void; label?: string
}) {
  const nameNode = (member: BandPosterMember) => member.name
  return <article aria-label={label} style={{ display: 'grid', gap: spacing['3xl'], minWidth: 0 }}>
    {logo && <Image src={logo} alt={`${name} logo`} width={320} height={320} unoptimized style={{ display: 'block', width: 96, height: 96, objectFit: 'contain' }} />}
    <header style={{ display: 'grid', gap: spacing.md, minWidth: 0 }}>
      <h2 style={{ ...typography.h1, margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{name}</h2>
      {description && <p style={{ ...typography.body, fontSize: typography.sizeLg, fontWeight: typography.weightMedium, margin: 0, whiteSpace: 'pre-wrap' }}>{description}</p>}
    </header>
    {image && <Image src={image} alt={name} width={960} height={720} unoptimized style={{ display: 'block', width: '100%', height: 'auto', aspectRatio: '4 / 3', objectFit: 'cover', background: colors.surfaceMuted, borderRadius: radius.lg }} />}
    <section aria-label="Band members" style={{ display: 'grid', gap: spacing.md, minWidth: 0 }}>
      <strong style={{ ...typography.label, color: colors.textSecondary }}>Band members</strong>
      {members.length ? <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: spacing.sm }}>
        {members.map(member => <li key={member.id} style={{ display: 'flex', alignItems: 'baseline', gap: spacing.md, flexWrap: 'wrap' }}>
          {onOpenMember ? <PersonName as="button" onClick={() => onOpenMember(member.id)}>{nameNode(member)}</PersonName> : <PersonName>{nameNode(member)}</PersonName>}
          {member.instructor && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>Instructor</span>}
          {member.instrument && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{member.instrument}</span>}
        </li>)}
      </ul> : <span style={{ ...typography.body, color: colors.textSecondary }}>No members yet.</span>}
    </section>
    <div style={{ ...typography.body, fontSize: typography.size15 }}>
      <FieldGrid>
        <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Instructor</strong> {instructor || 'Unassigned'}</p>
        <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Rehearsal</strong> {schedule || 'Not scheduled'}</p>
        <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Status</strong> {status || 'Active'}</p>
        <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Members</strong> {members.length}</p>
      </FieldGrid>
    </div>
  </article>
}
