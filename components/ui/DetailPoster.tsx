import Image from 'next/image'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/Badge'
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

/** The facts grid shared by both posters: label above value, two columns. */
export function DetailPosterFacts({ children }: { children: ReactNode }) {
  return <div style={{ ...typography.body, fontSize: typography.size15 }}>
    <FieldGridShell>{children}</FieldGridShell>
  </div>
}

function FieldGridShell({ children }: { children: ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: spacing.lg }}>{children}</div>
}

/** One fact: bold label, then its value. */
export function DetailPosterFact({ label, children }: { label: string; children: ReactNode }) {
  return <p style={{ margin: 0 }}><strong style={{ display: 'block', marginBottom: spacing.sm }}>{label}</strong> {children}</p>
}
