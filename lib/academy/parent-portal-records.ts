import type { FamilyPreviewData, PreviewAccount, PreviewContact, PreviewInvoice } from './academy-family-preview'
import type { PreviewNote, PreviewStudent } from './academy-student-preview'
import { formatScheduleDate } from './academy-enrollment-schedule'

type Contact = { id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null; birthday: string | null }
type Lesson = {
  timezone: string; options?: { version: string; cancel: boolean; move: boolean; timely: boolean; notice: number; credit: boolean } | null
  id: string; studentId: string; enrollmentId: string; program: string | null; date: string; time: string
  duration: number; teacher: string; room: string | null; makeup: boolean
}
export type FamilyRecords = {
  emailSession?: boolean; familyOnly: boolean; holderName: string; accountId: string | null; today: string; holder: Contact
  students: (Contact & { self: boolean; notes: PreviewNote[] })[]
  subscriptions: { id: string; studentId: string; program: string; starts: string; ends: string | null; cadence: string; rate: number; perLesson: boolean }[]
  lessons: Lesson[]
  credits: { id: string; studentId: string; date: string; program: string; duration: number; expires: string | null }[]
  billingComplete: boolean
  invoices: { id: string; accountId: string; date: string; due: string; description: string; total: number; paid: number }[]
}
function contact(row: Contact): PreviewContact {
  return { id: row.id, firstName: row.firstName || '', lastName: row.lastName || '',
    email: row.email || '', phone: row.phone || '', birthday: row.birthday || undefined }
}

// Only the server resolves the holder, children and invoice recipients. Never
// generate a recurring agreement from an occurrence or load demo defaults.
export function portalRecords(record: FamilyRecords) {
  if (!record.holder?.id || !record.today || !Array.isArray(record.credits) ||
      !Array.isArray(record.invoices) || typeof record.billingComplete !== 'boolean') throw Error('Incomplete portal response')
  const holder = contact(record.holder)
  const students: PreviewStudent[] = record.students.map(row => ({
    ...contact(row), notes: row.notes.filter(note => note.audience === 'family'),
    messages: [], family: [], communicationContactId: holder.id, enrollments: [],
  }))
  const account: PreviewAccount = { id: record.accountId ?? "", name: record.holderName, holderId: holder.id,
    holderName: record.holderName, email: holder.email, studentIds: students.map(student => student.id) }
  const lessons = record.lessons.flatMap(row => {
    const student = students.find(item => item.id === row.studentId)
    if (!student) return []
    return [{ ...row, occurrenceId: row.id, student, id: row.id + ':' + student.id, room: row.room || '', status: 'Scheduled',
      program: row.program || 'Lesson', enrollment: { duration: row.duration } }]
  })
  const children = students.map(student => {
    const seen = new Set<string>()
    const programs = lessons.flatMap(item => {
      if (item.student.id !== student.id || seen.has(item.enrollmentId)) return []
      seen.add(item.enrollmentId)
      return [{ ...item, day: formatScheduleDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' }) }]
    })
    const subscriptions = record.subscriptions.filter(plan => plan.studentId === student.id)
    return { ...student, subscriptions, name: [student.firstName, student.lastName].filter(Boolean).join(' '), programs }
  })
  const invoices: PreviewInvoice[] = record.invoices.map(item => ({
    id: item.id, date: item.date, due: item.due, accountId: item.accountId, payerId: holder.id, payerName: account.holderName,
    status: item.paid >= item.total ? 'Paid' : 'Open', paidMinor: item.paid, asOf: record.today,
    lines: [{ enrollmentId: '', studentId: '', studentName: '', program: item.description, quantity: 1, unitMinor: item.total }],
  }))
  const data: FamilyPreviewData = { accounts: [account], students, contacts: [holder], invoices, cards: [], lessons: [] }
  const credits = record.credits.filter(item => account.studentIds.includes(item.studentId))
  return { account, data, children, lessons, credits, today: record.today, billingComplete: record.billingComplete,
    dependents: students.filter(student => !record.students.some(row => row.id === student.id && row.self)) }
}
export type PortalRecords = ReturnType<typeof portalRecords>
