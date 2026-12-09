'use client'

import { useEffect } from 'react'

/**
 * Holds the page still while a card is open. The duty card and its list are anchored to the block they
 * belong to, so a board that scrolls underneath them would leave them pointing at nothing.
 *
 * The lock is counted, not boolean: the list closes as the card opens, and two independent owners must
 * never leave the page locked. Only the first lock saves the page's state and only the last restores it.
 */
let locks = 0
let saved = { overflow: '', paddingRight: '' }

function lock() {
  if (locks++ > 0) return
  const { body } = document
  saved = { overflow: body.style.overflow, paddingRight: body.style.paddingRight }
  // The scrollbar disappears with the overflow; hold its width so the board does not jump sideways.
  const scrollbar = window.innerWidth - document.documentElement.clientWidth
  body.style.overflow = 'hidden'
  if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`
}

function unlock() {
  if (locks === 0 || --locks > 0) return
  const { body } = document
  body.style.overflow = saved.overflow
  body.style.paddingRight = saved.paddingRight
}

export function useLockPageScroll(active: boolean) {
  useEffect(() => {
    if (!active) return
    lock()
    return unlock
  }, [active])
}
