import Image from 'next/image'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { PersonName } from '@/components/ui/PersonName'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { getStaffAvatarUrl } from '@/lib/staff-avatars'
import { colors, radius, spacing, typography } from '@/lib/tokens'

/** Read-only presentation shared by saved details and editor review. */
export function EventPoster({ name, typeName, image, description, where, when, instructors, capacity, ageRange, tenant, label = 'Event details' }: {
  name: string; typeName?: string; image?: string; description?: string; where: string; when: string;
  instructors: { id: string; name: string }[]; capacity: string; ageRange: string; tenant?: string; label?: string
}) {
  return <article aria-label={label} style={{ display: 'grid', gap: spacing['3xl'], minWidth: 0 }}>
    <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.lg }}>
      <h2 style={{ ...typography.h1, margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{name}</h2>
      {typeName && <Badge style={{ marginLeft: 'auto', whiteSpace: 'normal' }}>{typeName}</Badge>}
    </header>
    {image && <Image src={image} alt={name} width={960} height={540} unoptimized style={{ display: 'block', width: '100%', height: 'auto', maxHeight: '24rem', objectFit: 'contain', background: colors.surfaceMuted, borderRadius: radius.lg }} />}
    {description && <p style={{ ...typography.body, fontSize: typography.sizeLg, fontWeight: typography.weightMedium, margin: 0, whiteSpace: 'pre-wrap' }}>{description}</p>}
    <div style={{ ...typography.body, fontSize: typography.sizeLg }} data-event-facts="">
      <FieldGrid>
      <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>When</strong> {when}</p>
      <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Where</strong> {where}</p>
      <div style={{ display: 'grid', gap: spacing.md }}>
        <strong>Instructor</strong>
        {instructors.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.xl }}>
          {instructors.map(person => <div key={person.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
            <Avatar firstName={person.name.split(' ')[0]} lastName={person.name.split(' ').slice(1).join(' ')} src={tenant ? getStaffAvatarUrl(tenant, person.name) : undefined} />
            <PersonName roleVariant="instructor" size="large">{person.name}</PersonName>
          </div>)}
        </div> : <span>To be assigned</span>}
      </div>
      <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Capacity</strong> {capacity}</p>
      <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>Age range</strong> {ageRange}</p>
      </FieldGrid>
    </div>
  </article>
}