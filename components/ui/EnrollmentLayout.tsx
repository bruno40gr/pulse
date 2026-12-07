'use client'

import type { ReactNode } from 'react'
import { PageContainer } from './PageContainer'
import { PageHeader } from './PageHeader'
import { ModalStepper } from './ModalStepper'
import styles from './EnrollmentLayout.module.css'

/** Shared geometry for embedded editors and dashboard-width enrollment. */
export function EnrollmentLayout({ title, actions, steps, currentStep, onStepChange, completedSteps, width = 'focused', fullWidth = false, align = 'center', children }: {
  title: string
  actions?: ReactNode
  steps?: readonly string[]
  currentStep: number
  onStepChange?: (step: number) => void
  completedSteps?: readonly number[]
  width?: 'focused' | 'balanced' | 'expanded'
  fullWidth?: boolean
  /** Native enrolment reads like the rest of the dashboard; the embedded editor stays centred. */
  align?: 'start' | 'center'
  children: ReactNode
}) {
  return <PageContainer><div className={styles.frame} data-wizard-layout="" data-width={fullWidth ? 'full' : width}>
    <div className={styles.content} data-align={align}>
      <PageHeader title={title} right={actions} density="compact" singleLine />
      {steps && <nav aria-label="Enrollment steps" className={styles.steps}>
        <div className={styles.desktopSteps}><ModalStepper steps={steps} currentStep={currentStep} onStepChange={onStepChange} completedSteps={completedSteps} /></div>
        <div className={styles.mobileSteps}><ModalStepper compact steps={steps} currentStep={currentStep} onStepChange={onStepChange} completedSteps={completedSteps} /></div>
      </nav>}
      {steps && <span className="sr-only" role="status">Step {currentStep + 1} of {steps.length}: {steps[currentStep]}</span>}
      {children}
    </div>
  </div></PageContainer>
}