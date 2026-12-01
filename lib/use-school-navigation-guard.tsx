'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { schoolNavigationEvent } from './school-navigation'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'

type NavigationEvent = Event & { canIntercept: boolean; hashChange: boolean; destination: { url: string }; navigationType: string }
type NavigationHost = Window & { navigation?: EventTarget }
type NavigationPrompt = { message: string; onLeave: () => void }

/** Guard document/SPA links and browser traversal without replacing router history methods.
 * Set styled to render the in-app confirmation instead of window.confirm; the caller must
 * render the returned node. */
export function useSchoolNavigationGuard(dirty: boolean, allowSectionNavigation = false, message = 'Leave without saving changes to this school account?', styled = false): ReactNode {
  const state = useRef({ dirty, allowSectionNavigation, message, styled })
  state.current = { dirty, allowSectionNavigation, message, styled }
  const [prompt, setPrompt] = useState<NavigationPrompt | null>(null)
  const bypass = useRef(false)
  const leaving = useRef(false)
  useEffect(() => {
    const isSection = (destination: string) => {
      const from = new URL(window.location.href), to = new URL(destination, from)
      from.searchParams.delete('section'); to.searchParams.delete('section')
      from.hash = ''; to.hash = ''
      return from.href === to.href
    }
    const nativeConfirm = () => !state.current.dirty || window.confirm(state.current.message)
    const openPrompt = (onLeave: () => void) => setPrompt({ message: state.current.message, onLeave })
    const beforeUnload = (event: BeforeUnloadEvent) => { if (state.current.dirty && !leaving.current) { event.preventDefault(); event.returnValue = '' } }
    const requestNavigation = (event: Event) => { if (!nativeConfirm()) event.preventDefault() }
    const click = (event: MouseEvent) => {
      if (bypass.current) { bypass.current = false; return }
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null
      if (!link || link.download || link.target && link.target !== '_self' || link.getAttribute('href')?.startsWith('#')) return
      if (state.current.allowSectionNavigation && isSection(link.href)) return
      if (!state.current.dirty) return
      if (!state.current.styled) {
        if (!window.confirm(state.current.message)) { event.preventDefault(); event.stopImmediatePropagation() }
        return
      }
      event.preventDefault(); event.stopImmediatePropagation()
      openPrompt(() => { leaving.current = true; window.location.assign(link.href) })
    }
    const traverse = (event: Event) => {
      const next = event as NavigationEvent
      if (bypass.current) { bypass.current = false; return }
      if (next.navigationType !== 'traverse' || !next.cancelable || next.hashChange) return
      if (state.current.allowSectionNavigation && isSection(next.destination.url)) return
      if (!state.current.dirty) return
      if (!state.current.styled) {
        if (!window.confirm(state.current.message)) event.preventDefault()
        return
      }
      event.preventDefault()
      openPrompt(() => { leaving.current = true; bypass.current = true; window.history.back() })
    }
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener(schoolNavigationEvent, requestNavigation)
    document.addEventListener('click', click, true)
    const navigation = (window as NavigationHost).navigation
    navigation?.addEventListener('navigate', traverse)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener(schoolNavigationEvent, requestNavigation)
      document.removeEventListener('click', click, true)
      navigation?.removeEventListener('navigate', traverse)
    }
  }, [])
  if (!prompt) return null
  const cancel = () => setPrompt(null)
  const leave = () => { const action = prompt.onLeave; setPrompt(null); action() }
  return <Modal isOpen ariaLabel="Leave without saving" size="sm" layout="content" onClose={cancel} closeOnEscape closeOnBackdrop>
    <ModalHeader title="Leave without saving?" onClose={cancel} />
    <ModalBody><p style={{ margin: 0 }}>{prompt.message}</p></ModalBody>
    <ModalFooter>
      <Button variant="secondary" onClick={cancel}>Keep editing</Button>
      <Button variant="destructive" onClick={leave}>Leave without saving</Button>
    </ModalFooter>
  </Modal>
}
