'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { calendarSlotRange } from '@/beta-source/lib/calendar-slot-selection'

type Selection = { column: string; start: number; end: number }
/** Mouse drawing shared by calendar and staff availability. Touch keeps scrolling;
 * keyboard and touch activation use the ordinary click/editor path instead.
 */
export function useCalendarSlotSelection() {
  const selection = useRef<Selection | null>(null)
  const [preview, setPreview] = useState<Selection | null>(null)
  const clear = () => { selection.current = null; setPreview(null) }
  useEffect(() => {
    const cancel = () => { selection.current = null; setPreview(null) }
    window.addEventListener('pointerup', cancel)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    return () => { window.removeEventListener('pointerup', cancel); window.removeEventListener('pointercancel', cancel); window.removeEventListener('blur', cancel) }
  }, [])
  return {
    clear,
    begin(event: PointerEvent, column: string, minute: number, enabled = true) {
      if (!enabled || event.pointerType === 'touch' || event.button !== 0) return false
      selection.current = { column, start: minute, end: minute }; setPreview(selection.current); return true
    },
    extend(column: string, minute: number) {
      if (selection.current?.column !== column) return
      selection.current = { ...selection.current, end: minute }; setPreview(selection.current)
    },
    finish(column: string, minute: number) {
      const current = selection.current
      if (!current || current.column !== column) return null
      clear(); return calendarSlotRange(current.start, minute)
    },
    includes(column: string, minute: number) {
      return Boolean(preview?.column === column && minute >= Math.min(preview.start, preview.end) && minute <= Math.max(preview.start, preview.end))
    },
    range(column: string) { return preview?.column === column ? calendarSlotRange(preview.start, preview.end) : null },
  }
}