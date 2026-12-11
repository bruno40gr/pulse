'use client'

import { useState } from 'react'
import { ControlButton } from '@/components/ui/ControlButton'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/Modal'
import { ParticipationPolicies } from '@/components/ui/ParticipationPolicies'

/** Read the saved agreement without editing it or recording acceptance. */
export function EventPolicyLink({ id, content }: { id: string; content: string }) {
  const [open, setOpen] = useState(false)
  if (!content.trim()) return <>None added</>
  return <>
    <ControlButton kind="link" aria-haspopup="dialog" onClick={() => setOpen(true)}>Read participation agreement</ControlButton>
    {open && <Modal isOpen onClose={() => setOpen(false)} ariaLabel="Participation agreement" layout="fixed" size="lg">
      <ModalHeader title="Participation agreement" onClose={() => setOpen(false)} />
      <ModalBody><ParticipationPolicies agreements={[{ id, title: 'Participation agreement', content }]} /></ModalBody>
    </Modal>}
  </>
}