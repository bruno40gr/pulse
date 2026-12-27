'use client'

import { Briefcase, Ban, CalendarDays, DoorOpen, Music, Sparkles, Users } from 'lucide-react'
import { EntryPathCard } from '@/components/ui/EntryPathCard'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/Modal'
import { spacing } from '@/lib/tokens'
import styles from './BookingTypeChoices.module.css'

export const bookingPaths = [
  { id: 'lesson', label: 'Lesson', icon: Music },
  { id: 'single', label: 'Single lesson / Free trial', icon: Sparkles },
  { id: 'service', label: 'Service', icon: Briefcase },
  { id: 'studio', label: 'Studio booking', icon: DoorOpen },
  { id: 'rehearsal', label: 'Band rehearsal', icon: Users },
  { id: 'event', label: 'Event', icon: CalendarDays },
  { id: 'duty', label: 'Staff duty', icon: Users },
  { id: 'block', label: 'Block / unavailable', icon: Ban },
] as const
export type BookingPath = typeof bookingPaths[number]['id']
export type CalendarOnlyBookingPath = Exclude<BookingPath, 'lesson' | 'single'>

export function BookingTypeChoices({ paths = bookingPaths, onChoose }: { paths?: readonly typeof bookingPaths[number][]; onChoose: (path: BookingPath) => void }) {
  return <div className={styles.choices} style={{ gap: spacing.lg }} aria-label="Booking type">
    {paths.map(path => <EntryPathCard key={path.id} title={path.label} action="Choose" onChoose={() => onChoose(path.id)}><path.icon size={28} aria-hidden="true" /></EntryPathCard>)}
  </div>
}

export const bookingModalSize = { height: 'min(82dvh, 760px)', maxHeight: '90dvh' } as const

export function AddBookingChooser({ onClose, onChoose }: { onClose: () => void; onChoose: (path: BookingPath) => void }) {
  return <Modal isOpen size="lg" layout="fixed" ariaLabel="Add booking" style={bookingModalSize} onClose={onClose}>
    <ModalHeader title="Add booking" onClose={onClose} />
    <ModalBody><BookingTypeChoices onChoose={onChoose} /></ModalBody>
  </Modal>
}
