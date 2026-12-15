import { PersonName } from '@/components/ui/PersonName'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import { DetailPoster, DetailPosterFact, DetailPosterFacts, DetailPosterLabel } from '@/components/ui/DetailPoster'
import { colors, spacing, typography } from '@/lib/tokens'

export type BandPosterMember = { id: string; name: string; instrument?: string; instructor?: boolean }

/**
 * Read-only band presentation, shared by the Details page and any embed.
 * Logo, picture, members, then the facts — no cards, no metadata tags.
 */
export function BandPoster({ name, logo, image, description, members, instructor, schedule, status, onOpenMember, label = 'Band details' }: {
  name: string; logo?: string; image?: string; description?: string; members: BandPosterMember[]
  instructor?: string | null; schedule?: string | null; status?: string; onOpenMember?: (id: string) => void; label?: string
}) {
  return <DetailPoster label={label} name={name} logo={logo} image={image} imageFit="cover" description={description}>
    <section aria-label="Band members" style={{ display: 'grid', gap: spacing.md, minWidth: 0 }}>
      <DetailPosterLabel>Band members</DetailPosterLabel>
      {members.length ? <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: spacing.sm }}>
        {members.map(member => <li key={member.id} style={{ display: 'flex', alignItems: 'baseline', gap: spacing.md, flexWrap: 'wrap' }}>
          {onOpenMember ? <PersonName as="button" onClick={() => onOpenMember(member.id)}>{member.name}</PersonName> : <PersonName>{member.name}</PersonName>}
          {member.instructor && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>Instructor</span>}
          {member.instrument && <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{member.instrument}</span>}
        </li>)}
      </ul> : <span style={emptyTextStyle}>No members yet.</span>}
    </section>
    <DetailPosterFacts>
      <DetailPosterFact label="Instructor">{instructor || 'Unassigned'}</DetailPosterFact>
      <DetailPosterFact label="Rehearsal">{schedule || 'Not scheduled'}</DetailPosterFact>
      <DetailPosterFact label="Status">{status || 'Active'}</DetailPosterFact>
      <DetailPosterFact label="Members">{members.length}</DetailPosterFact>
    </DetailPosterFacts>
  </DetailPoster>
}
