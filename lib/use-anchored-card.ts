'use client'

import { useLayoutEffect, useState } from 'react'

/**
 * Keeps a card beside the element it belongs to. Scrolling is caught in the capture phase, so it works
 * for the window and for the board's own horizontal scroll: this calendar is wider than the screen, and
 * its scroll never moves the window.
 *
 * `initial` is where the card starts before there is anything to measure — a list handing over to a card
 * keeps its place instead of jumping. An element that has left the document measures 0×0, and is ignored
 * rather than dragging the card to the top-left corner.
 */
export function useAnchoredCard(element: HTMLElement | null, width: number, height: number, initial: { top: number; left: number } | null = null) {
  const [position, setPosition] = useState(initial)
  const startTop = initial?.top ?? null
  const startLeft = initial?.left ?? null
  useLayoutEffect(() => {
    if (!element) { setPosition(startTop === null || startLeft === null ? null : { top: startTop, left: startLeft }); return }
    let frame = 0
    let offset: { top: number; left: number } | null = null
    const place = () => {
      frame = 0
      const bounds = element.getBoundingClientRect()
      if (!bounds.width && !bounds.height) return
      const maxTop = Math.max(12, window.innerHeight - height)
      const maxLeft = Math.max(12, window.innerWidth - width - 12)
      const anchorTop = window.scrollY + bounds.top
      const anchorLeft = window.scrollX + bounds.right + 8
      // Keep the chooser's coordinates at handoff. Track the new block's movement from that point.
      offset ??= startTop === null || startLeft === null ? { top: 0, left: 0 }
        : { top: startTop - anchorTop, left: startLeft - anchorLeft }
      setPosition({
        top: window.scrollY + Math.max(12, Math.min(bounds.top + offset.top, maxTop)),
        left: window.scrollX + Math.max(12, Math.min(bounds.right + 8 + offset.left, maxLeft)),
      })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place) }
    place()
    document.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      document.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
    }
  }, [element, width, height, startTop, startLeft])
  return position
}
