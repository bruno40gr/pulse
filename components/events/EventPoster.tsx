import { Avatar } from '@/components/ui/Avatar'
import { DetailPoster, DetailPosterFact, DetailPosterFacts, DetailPosterLabel } from '@/components/ui/DetailPoster'
import { PersonName } from '@/components/ui/PersonName'
import { getStaffAvatarUrl } from '@/lib/staff-avatars'
import { spacing } from '@/lib/tokens'

/** Read-only presentation shared by saved details and editor review. */
export function EventPoster({ name, typeName, image, description, where, when, instructors, capacity, ageRange, tenant, label = 'Event details' }: {
  name: string; typeName?: string; image?: string; description?: string; where: string; when: string;
  instructors: { id: string; name: string }[]; capacity: string; ageRange: string; tenant?: string; label?: string
}) {
  return <DetailPoster label={label} name={name} kind={typeName} image={image} description={description}>
    <DetailPosterFacts data-event-facts="">
      <DetailPosterFact label="When">{when}</DetailPosterFact>
      <DetailPosterFact label="Where">{where}</DetailPosterFact>
      <div style={{ display: 'grid', gap: spacing.md }}>
        <DetailPosterLabel>Instructor</DetailPosterLabel>
        {instructors.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.xl }}>
          {instructors.map(person => <div key={person.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
            <Avatar firstName={person.name.split(' ')[0]} lastName={person.name.split(' ').slice(1).join(' ')} src={tenant ? getStaffAvatarUrl(tenant, person.name) : undefined} />
            <PersonName roleVariant="instructor">{person.name}</PersonName>
          </div>)}
        </div> : <span>To be assigned</span>}
      </div>
      <DetailPosterFact label="Capacity">{capacity}</DetailPosterFact>
      <DetailPosterFact label="Age range">{ageRange}</DetailPosterFact>
    </DetailPosterFacts>
  </DetailPoster>
}
