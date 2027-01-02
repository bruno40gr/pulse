'use client'

import { useCallback, useEffect, useState } from 'react'
import { recentConversationDates } from './conversation-email-range'

export function useConversationDates() {
  const [fields, setFields] = useState(() => recentConversationDates())
  const [range, setRange] = useState(fields)
  const [manual, setManual] = useState(false)
  const resetDates = useCallback(() => {
    const today = recentConversationDates()
    setFields(today)
    setRange(today)
    setManual(false)
  }, [])

  useEffect(() => {
    if (manual) {
      // Native date inputs emit intermediate years while the user types.
      if ([fields.from, fields.to].some(value => value && !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value))) return
      if (fields.from && fields.to && fields.from > fields.to) return
      const timer = setTimeout(() => setRange(fields), 350)
      return () => clearTimeout(timer)
    }
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    const timer = setTimeout(resetDates, Math.max(1, midnight.getTime() - Date.now()))
    return () => clearTimeout(timer)
  }, [manual, fields, resetDates])

  function changeDate(key: 'from' | 'to', value: string) {
    setManual(true)
    setFields(current => ({ ...current, [key]: value }))
  }
  return { fields, dateFrom: range.from, dateTo: range.to, changeDate, resetDates }
}
