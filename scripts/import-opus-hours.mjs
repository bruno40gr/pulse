#!/usr/bin/env node
/**
 * Read an Opus1 teacher-availability CSV and say exactly what it maps to in Pulse.
 *
 *   node scripts/import-opus-hours.mjs ~/Downloads/Teacher-Availability.csv
 *
 * Read-only: it prints a summary and writes JSON to /tmp/opus-hours.json. It never touches Pulse.
 *
 * Reading rules, from the school's own explanation:
 *   Available              -> availability (the canvas they can be booked in)
 *   Unavailable + "Admin"  -> paid admin work; becomes a duty block
 *   Unavailable + "Break"  -> a break the office calculated by hand; NOT imported, breaks are computed
 *   Unavailable + R/O etc. -> off; not work
 *   In a Band / Block for Band / Save for Band -> band work, reported separately for a decision
 */
import { readFileSync, writeFileSync } from 'node:fs'

const path = process.argv[2]
if (!path) { console.error('usage: node scripts/import-opus-hours.mjs <csv>'); process.exit(2) }

/** Minimal CSV reader: quoted fields, embedded commas and doubled quotes. */
function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1 }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(field); field = '' }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (char !== '\r') field += char
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const [header, ...body] = rows.filter(item => item.some(cell => cell.trim() !== ''))
  return body.map(cells => Object.fromEntries(header.map((name, index) => [name.trim(), (cells[index] || '').trim()])))
}

const toMinutes = clock => {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(clock.trim())
  if (!match) return null
  let hour = Number(match[1]) % 12
  if (match[3].toUpperCase() === 'PM') hour += 12
  return hour * 60 + Number(match[2])
}
const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const expandDays = value => {
  const range = /^(\w{3})\s*-\s*(\w{3})$/.exec(value.trim())
  if (range) return Array.from({ length: (weekday[range[2]] - weekday[range[1]] + 7) % 7 + 1 }, (_, index) => (weekday[range[1]] + index) % 7)
  return value.split(',').map(item => weekday[item.trim()]).filter(day => day !== undefined)
}

const rows = parseCsv(readFileSync(path, 'utf8')).filter(row => row['Staff member'] && row['Staff member'] !== 'Bridget Pique')
const people = new Map()
for (const row of rows) {
  const name = row['Staff member']
  if (!people.has(name)) people.set(name, { name, role: row['Opus1 role'], available: [], admin: [], service: [], breaks: [], off: [], band: [], personal: [], blocked: [], undecided: [] })
  const person = people.get(name)
  const note = (row['Schedule note (minimized)'] || '').trim()
  const allDay = row['All day'] === 'Yes'
  const entry = {
    weekly: row['Block type'] === 'Weekly listing',
    days: expandDays(row['Days'] || ''),
    date: row['Date'] || '',
    from: allDay ? null : toMinutes(row['Start time (Pacific)']),
    to: allDay ? null : toMinutes(row['End time (Pacific)']),
    note,
  }
  if (row['Availability'] === 'Available') { person.available.push(entry); continue }
  if (allDay) { person.off.push(entry); continue }
  if (/^admin\b/i.test(note)) { person.admin.push(entry); continue }
  if (/break/i.test(note)) { person.breaks.push(entry); continue }
  // A service the school sells: Noah's Studio Recording. Paid work.
  if (/recording/i.test(note)) { person.service.push(entry); continue }
  // Band rehearsal and performance. Paid work.
  if (/in a band|block for band|save for band/i.test(note)) { person.band.push(entry); continue }
  // Vitto is a student at that hour. Personal, unpaid.
  if (/taking a .*lesson/i.test(note)) { person.personal.push(entry); continue }
  // Blocked from the calendar view with a reason. Unpaid until the slot is honoured.
  if (/save for|reserved for student|makeups only|no students|no new students/i.test(note)) { person.blocked.push(entry); continue }
  if (/R\/O|unavailable|no longer available|last day/i.test(note)) { person.off.push(entry); continue }
  person.undecided.push(entry)
}

const hours = list => Math.round(list.reduce((total, item) => total + ((item.to ?? 0) - (item.from ?? 0)), 0) / 6) / 10
/** The same block is listed several times in Opus; merging overlaps gives the real weekly hours. */
function merged(list) {
  const byKey = new Map()
  for (const item of list) {
    if (item.from === null || item.to === null) continue
    const keys = item.weekly ? item.days.map(day => `weekly:${day}`) : [`date:${item.date}`]
    for (const key of keys) {
      if (!byKey.has(key)) byKey.set(key, [])
      byKey.get(key).push({ from: item.from, to: item.to })
    }
  }
  const out = []
  for (const [key, intervals] of byKey) {
    const sorted = [...intervals].sort((a, b) => a.from - b.from)
    let current = null
    for (const item of sorted) {
      if (!current || item.from > current.to) { if (current) out.push(current); current = { ...item } }
      else current.to = Math.max(current.to, item.to)
    }
    if (current) out.push(current)
  }
  return out
}
const mergedHours = list => Math.round(merged(list).reduce((total, item) => total + (item.to - item.from), 0) / 6) / 10
const report = [...people.values()].map(person => ({
  ...person,
  weeklyAvailable: person.available.filter(item => item.weekly).length,
  // Weekly hours only: dated exceptions are one-off and counted separately.
  availableHours: mergedHours(person.available.filter(item => item.weekly)),
  adminHours: mergedHours(person.admin.filter(item => item.weekly)),
  adminDated: person.admin.filter(item => !item.weekly).length,
  serviceHours: mergedHours(person.service.filter(item => item.weekly)),
  bandHours: mergedHours(person.band.filter(item => item.weekly)),
  breaksRecorded: person.breaks.length,
}))
writeFileSync('/tmp/opus-hours.json', JSON.stringify(report, null, 1))

console.log('person'.padEnd(22), 'avl h/wk'.padEnd(9), 'admin'.padEnd(6), 'serv'.padEnd(5), 'band'.padEnd(5), 'dated'.padEnd(6), 'breaks'.padEnd(7), 'blocked'.padEnd(8), 'personal'.padEnd(9), 'off')
for (const person of report.sort((a, b) => a.name.localeCompare(b.name))) {
  console.log(
    person.name.padEnd(22), String(person.availableHours).padEnd(9), String(person.adminHours).padEnd(6),
    String(person.serviceHours).padEnd(5), String(person.bandHours).padEnd(5), String(person.adminDated).padEnd(6),
    String(person.breaksRecorded).padEnd(7), String(person.blocked.length).padEnd(8), String(person.personal.length).padEnd(9), String(person.off.length),
  )
}
const conflicts = report.filter(person => {
  const weekly = person.available.filter(item => item.weekly)
  return weekly.some((item, index) => weekly.some((other, position) => position !== index && item.days.some(day => other.days.includes(day)) && item.from !== other.from))
})
console.log('\nweekly availability that conflicts on the same day:', conflicts.map(person => person.name).join(', ') || 'none')
console.log('\nnotes I could not classify (need your word):')
for (const person of report) {
  if (!person.undecided.length) continue
  const notes = [...new Set(person.undecided.map(item => item.note))]
  console.log(`  ${person.name}: ${notes.join(' | ')}`)
}
console.log('\nJSON written to /tmp/opus-hours.json')
