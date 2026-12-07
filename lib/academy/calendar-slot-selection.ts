/** Shared half-hour drawing semantics; visual grid rows may remain 15 minutes. */
export function calendarSlotRange(start: number, end: number, increment = 30) {
  return { from: Math.min(start, end), to: Math.max(start, end) + increment, duration: Math.abs(end - start) + increment }
}

/** Pointer coordinates select cells, not boundaries: include the last cell. */
export function calendarPointerMinute(y: number, top: number, height: number, from = 360, through = 1320, increment = 30) {
  return Math.max(from, Math.min(through - increment, from + Math.floor((y - top) / height * (through - from) / increment) * increment))
}