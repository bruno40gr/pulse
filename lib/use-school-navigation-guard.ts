'use client'

import { useEffect, useRef } from 'react'
import { schoolNavigationEvent } from './school-navigation'

type NavigationEvent = Event & { canIntercept: boolean; hashChange: boolean; destination: { url: string }; navigationType: string }
type NavigationHost = Window & { navigation?: EventTarget }

/** Guard document/SPA links and browser traversal without replacing router history methods. */
export function useSchoolNavigationGuard(dirty: boolean, allowSectionNavigation = false, message = 'Leave without saving changes to this school account?') {
  const state = useRef({ dirty, allowSectionNavigation, message })
  state.current = { dirty, allowSectionNavigation, message }
  useEffect(() => {
    const isSection = (destination: string) => {
      const from = new URL(window.location.href), to = new URL(destination, from)
      from.searchParams.delete('section'); to.searchParams.delete('section')
      from.hash = ''; to.hash = ''
      return from.href === to.href
    }
    const confirm = () => !state.current.dirty || window.confirm(state.current.message)
    const beforeUnload = (event: BeforeUnloadEvent) => { if (state.current.dirty) { event.preventDefault(); event.returnValue = '' } }
    const requestNavigation = (event: Event) => { if (!confirm()) event.preventDefault() }
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null
      if (!link || link.download || link.target && link.target !== '_self' || link.getAttribute('href')?.startsWith('#')) return
      if (state.current.allowSectionNavigation && isSection(link.href)) return
      if (!confirm()) { event.preventDefault(); event.stopImmediatePropagation() }
    }
    const traverse = (event: Event) => {
      const next = event as NavigationEvent
      if (next.navigationType !== 'traverse' || !next.cancelable || next.hashChange) return
      if (state.current.allowSectionNavigation && isSection(next.destination.url)) return
      if (!confirm()) event.preventDefault()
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
}