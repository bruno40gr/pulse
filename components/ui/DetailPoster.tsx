import Image from 'next/image'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/Badge'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { colors, radius, spacing, typography } from '@/lib/tokens'

/**
 * One read-only detail layout for every record poster (events, bands, and whatever
 * comes next). Identity first: logo, name, kind, picture, description, then the
 * family-specific block. No cards, no metadata tags — safe to embed as-is.
 */
export function DetailPoster({ label, name, kind, logo, image, imageFit = 'contain', description, children }: {
  label: string; name: string; kind?: string; logo?: string; image?: string
  imageFit?: 'contain' | 'cover'; description?: string; children?: ReactNode
}) {
  return <article aria-label={label} style={{ display: 'grid', gap: spacing['3xl'], minWidth: 0 }}>
    {logo && <Image src={logo} alt={`${name} logo`} width={320} height={320} unoptimized style={{ display: 'block', width: 96, height: 96, objectFit: 'contain' }} />}
    <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.lg, minWidth: 0 }}>
      <h2 style={{ ...typography.h1, margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{name}</h2>
      {kind && <Badge style={{ marginLeft: 'auto', whiteSpace: 'normal' }}>{kind}</Badge>}
    </header>
    {image && (imageFit === 'cover'
      ? <Image src={image} alt={name} width={960} height={720} unoptimized style={{ display: 'block', width: '100%', height: 'auto', aspectRatio: '4 / 3', objectFit: 'cover', background: colors.surfaceMuted, borderRadius: radius.lg }} />
      : <Image src={image} alt={name} width={960} height={540} unoptimized style={{ display: 'block', width: '100%', height: 'auto', maxHeight: '24rem', objectFit: 'contain', background: colors.surfaceMuted, borderRadius: radius.lg }} />)}
    {description && <p style={{ ...typography.body, fontSize: typography.sizeLg, fontWeight: typography.weightMedium, margin: 0, whiteSpace: 'pre-wrap' }}>{description}</p>}
    {children}
  </article>
}

/** The shared facts grid: label above value, one column until the panel is wide enough for two. */
export function DetailPosterFacts({ children, ...attrs }: { children: ReactNode } & { 'data-event-facts'?: string }) {
  return <div style={{ ...typography.body, fontSize: typography.size15 }} {...attrs}>
    <FieldGrid>{children}</FieldGrid>
  </div>
}

/** One metadata label above its value. Labels stay small and quiet so values read as content. */
export function DetailPosterLabel({ children }: { children: ReactNode }) {
  return <span style={{ ...typography.label, color: colors.textSecondary }}>{children}</span>
}

/** One fact: a metadata label, then its value as content. */
export function DetailPosterFact({ label, children }: { label: string; children: ReactNode }) {
  return <p style={{ margin: 0, display: 'grid', gap: spacing.sm }}>
    <DetailPosterLabel>{label}</DetailPosterLabel>
    <span style={{ ...typography.body, color: colors.text, minWidth: 0 }}>{children}</span>
  </p>
}
