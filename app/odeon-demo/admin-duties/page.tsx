'use client'

import { useState } from 'react'
import AdminDutyBoard from '@/components/calendar/AdminDutyBoard'

/** Sample data for reviewing the board before the live read path is wired. */
const hours = { from: 12 * 60, to: 21 * 60 }
const duties = [
  { id: 'opening', name: 'Opening' },
  { id: 'closing', name: 'Closing' },
  { id: 'front-desk', name: 'Front desk' },
]
const staff = [
  { id: 'ana', name: 'Ana Ruiz', dutyIds: [], windows: [{ from: 12 * 60, to: 21 * 60 }], busy: [] },
  { id: 'ben', name: 'Ben Cole', dutyIds: [], windows: [{ from: 12 * 60, to: 21 * 60 }], busy: [{ interval: { from: 12 * 60, to: 14 * 60 }, why: 'lesson moved' }] },
  { id: 'cleo', name: 'Cleo Park', dutyIds: ['front-desk'], windows: [{ from: 15 * 60, to: 19 * 60 }], busy: [] },
  { id: 'dev', name: 'Dev Shah', dutyIds: [], windows: [], busy: [{ interval: { from: 12 * 60, to: 21 * 60 }, why: 'day off' }] },
  { id: 'eli', name: 'Eli Ward', dutyIds: ['opening', 'closing'], windows: [{ from: 19 * 60, to: 21 * 60 }], busy: [] },
]

export default function Page() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  return <main style={{ maxWidth: 1080, margin: '0 auto', padding: '32px 24px' }}>
    <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', color: '#6b7280' }}>Sandbox · sample staff, nothing saved</p>
    <h1 style={{ margin: '0 0 24px', fontSize: 28 }}>Administrative duties</h1>
    <AdminDutyBoard date={date} onDate={setDate} hours={hours} duties={duties} staff={staff} />
  </main>
}
