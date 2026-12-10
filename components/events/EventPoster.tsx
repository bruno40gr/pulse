import Image from 'next/image'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { PersonName } from '@/components/ui/PersonName'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { getStaffAvatarUrl } from '@/lib/staff-avatars'
import { radius, spacing, typography } from '@/lib/tokens'

/** Read-only presentation shared by saved details and editor review. */
export function EventPoster({ name, typeName, image, description, where, when, instructors, tenant, label = 'Event details' }: {
  name: string; typeName?: string; image?: string; description?: string; where: string; when: string;
  instructors: { id: string; name: string }[]; tenant?: string; label?: string
}) {
  return <article aria-label={label} style={{ display: 'grid', gap: spacing['3xl'], minWidth: 0 }}>
    <header style={{ display: 'grid', justifyItems: 'start', gap: spacing.md }}>
      <SectionTitle as="h2" style={{ margin: 0 }}>Title: {name}</SectionTitle>
      {typeName && <Badge>{typeName}</Badge>}
    </header>
    {image && <Image src={image} alt={name} width={960} height={540} unoptimized style={{ display: 'block', width: '100%', height: 'auto', borderRadius: radius.lg }} />}
    {description && <p style={{ ...typography.body, fontSize: typography.sizeLg, fontWeight: typography.weightMedium, margin: 0, whiteSpace: 'pre-wrap' }}>{description}</p>}
    <div style={{ display: 'grid', gap: spacing.xl, ...typography.body }}>
      <p style={{ margin: 0 }}><strong>Where</strong> {where}</p>
      <p style={{ margin: 0 }}><strong>When</strong> {when}</p>
      <div style={{ display: 'grid', gap: spacing.md }}>
        <strong>Taught by</strong>
        {instructors.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.xl }}>
          {instructors.map(person => <div key={person.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
            <Avatar firstName={person.name.split(' ')[0]} lastName={person.name.split(' ').slice(1).join(' ')} src={tenant ? getStaffAvatarUrl(tenant, person.name) : undefined} />
            <PersonName roleVariant="instructor">{person.name}</PersonName>
          </div>)}
        </div> : <span>To be assigned</span>}
      </div>
    </div>
  </article>
}