import { spacing } from '@/lib/tokens'
import { LoadingSkeleton, SkeletonBlock } from './LoadingSkeleton'
import { PageContainer } from './PageContainer'
import { PageHeader } from './PageHeader'
import { SurfacePanel } from './SurfacePanel'
import { FieldGrid } from './FieldGrid'

function ToolbarPlaceholder({ widths }: { widths: number[] }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
    {widths.map((width, index) => <SkeletonBlock key={index} width={width} height={36} />)}
  </div>
}

export function CalendarWorkspaceSkeleton() {
  return <PageContainer>
    <PageHeader title="Academy calendar" density="compact" />
    <LoadingSkeleton label="Loading school calendar">
      <ToolbarPlaceholder widths={[90, 92, 144, 112]} />
      <SurfacePanel padding="0" appearance="flat" style={{ overflow: 'hidden' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(32px, 75px) repeat(7, minmax(0, 1fr))', gap: 1 }}>
          {Array.from({ length: 8 }, (_, index) => <SkeletonBlock key={index} height={48} />)}
          {Array.from({ length: 56 }, (_, index) => <SkeletonBlock key={index} height={44} />)}
        </div>
      </SurfacePanel>
    </LoadingSkeleton>
  </PageContainer>
}

export function TeachingDaySkeleton() {
  return <PageContainer>
    <PageHeader title="My teaching day" subtitle="Your schedule, students and follow-through in one place." />
    <LoadingSkeleton label="Loading teaching day">
      <ToolbarPlaceholder widths={[152, 112, 64, 158]} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: spacing.md, marginBottom: spacing.xl }}>
        {Array.from({ length: 4 }, (_, index) => <SurfacePanel key={index} appearance="flat"><SkeletonBlock width={84} height={38} /></SurfacePanel>)}
      </div>
      <SurfacePanel appearance="flat"><SkeletonBlock width={180} /><SkeletonBlock height={48} /></SurfacePanel>
    </LoadingSkeleton>
  </PageContainer>
}

export function StaffProfileSkeleton() {
  return <PageContainer><LoadingSkeleton label="Loading staff profile">
    <div style={{ marginBottom: spacing['3xl'] }}><SkeletonBlock width={210} height={34} /></div>
    <ToolbarPlaceholder widths={[66, 108, 92]} />
    <SurfacePanel appearance="flat"><FieldGrid>
      {Array.from({ length: 4 }, (_, index) => <SkeletonBlock key={index} height={42} />)}
    </FieldGrid></SurfacePanel>
  </LoadingSkeleton></PageContainer>
}

export function BulkComposerSkeleton({ framed = true }: { framed?: boolean }) {
  const panel = <LoadingSkeleton label="Loading selected contacts">
    <SurfacePanel appearance="flat" style={{ height: 'max(440px, calc(100dvh - 160px))', boxSizing: 'border-box' }}>
      <ToolbarPlaceholder widths={[136, 90]} />
      <SkeletonBlock height={40} />
      <div style={{ marginBlock: spacing.md }}><SkeletonBlock height={200} /></div>
      <SkeletonBlock width={100} height={36} />
    </SurfacePanel>
  </LoadingSkeleton>
  return framed ? <PageContainer><div style={{ marginBottom: spacing['3xl'] }}><SkeletonBlock width={210} height={34} /></div>{panel}</PageContainer> : panel
}