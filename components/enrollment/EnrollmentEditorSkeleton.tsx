import { EnrollmentLayout } from '@/components/ui/EnrollmentLayout'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { enrollmentSteps } from '@/lib/enrollment/academy-staff-enrollment'
import styles from './enrollment.module.css'

export function EnrollmentEditorSkeleton({ single = false }: { single?: boolean } = {}) {
  return <LoadingSkeleton label="Loading enrollment draft">
    <EnrollmentLayout title={single ? 'Single lesson / trial' : 'Enroll a student'} width="expanded" steps={enrollmentSteps} currentStep={0} actions={<SkeletonBlock width={128} height={38} />}>
      <div className={styles.card}>
        <SkeletonBlock width={160} height={24} />
        <div style={{ marginTop: 16 }}><FieldGrid>
          <SkeletonBlock height={42} />
          <SkeletonBlock height={42} />
        </FieldGrid></div>
      </div>
      <div className={styles.formFooter}><SkeletonBlock width={108} height={38} /></div>
    </EnrollmentLayout>
  </LoadingSkeleton>
}