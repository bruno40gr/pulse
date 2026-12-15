'use client'

import { useState, type CSSProperties } from 'react'
import { PageHeader } from '@/components/ui/PageHeader'
import { Button } from '@/components/ui/Button'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { spacing } from '@/lib/tokens'

export function BreadcrumbShowcase() {
  const [destination, setDestination] = useState('')
  return <section id="breadcrumbs" style={{ '--breadcrumb-heading-font': 'var(--font-asap)', display: 'grid', gap: spacing.xl, marginBottom: spacing['3xl'], minWidth: 0 } as CSSProperties}>
    <SectionLabel>Breadcrumbs</SectionLabel>
    <section aria-label="Inline breadcrumb header">
      <PageHeader title="Workshop" breadcrumbs={[{ label: 'Events', onClick: () => setDestination('Events') }]} right={<Button variant="secondary">Edit event</Button>} />
    </section>
    <section aria-label="Two-layer breadcrumb header">
      <PageHeader title="Compose message" breadcrumbs={[{ label: 'BandOS', onClick: () => setDestination('BandOS') }, { label: 'SunKast', onClick: () => setDestination('SunKast') }]} />
    </section>
    <section aria-label="Full-page breadcrumb header">
      <PageHeader title="Image Editor" breadcrumbVariant="page" breadcrumbs={[{ label: 'Studio', onClick: () => setDestination('Studio') }]} right={<Button>Save as draft</Button>} />
    </section>
    <section aria-label="Two-layer full-page breadcrumb header">
      <PageHeader title="Compose message" breadcrumbVariant="page" breadcrumbs={[{ label: 'BandOS', onClick: () => setDestination('BandOS') }, { label: 'SunKast', onClick: () => setDestination('SunKast') }]} />
    </section>
    <section aria-label="Long full-page breadcrumb header">
      <PageHeader title="Summer showcase — concert artwork and social images" breadcrumbVariant="page" breadcrumbs={[{ label: 'Studio', onClick: () => setDestination('Studio') }]} right={<Button variant="secondary">Export</Button>} />
    </section>
    <section aria-label="Linked full-page breadcrumb header">
      <PageHeader title="Create template" breadcrumbVariant="page" breadcrumbs={[{ label: 'New Image', href: '#breadcrumbs' }]} />
    </section>
    {destination && <p role="status">{destination}</p>}
  </section>
}