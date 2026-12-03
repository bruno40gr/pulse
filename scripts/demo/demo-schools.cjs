/* Demo schools are fictional. This module builds a complete academy workspace
 * for the two demo tenants from the existing sample generator, with each school's
 * own catalogue. It never reads or writes a database. */
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')

/** Minimal TypeScript loader so this script can reuse the academy model helpers. */
function createLoader(base = root) {
  const cache = new Map()
  function load(file) {
    const resolved = path.resolve(base, file.endsWith('.ts') ? file : `${file}.ts`)
    if (cache.has(resolved)) return cache.get(resolved).exports
    const module = { exports: {} }
    cache.set(resolved, module)
    const source = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText
    const localRequire = id => {
      if (id.startsWith('@/')) return load(id.slice(2))
      if (id.startsWith('.')) return load(path.join(path.dirname(resolved), id))
      throw new Error(`Unexpected import ${id} in ${file}`)
    }
    new Function('exports', 'require', 'module', source)(module.exports, localRequire, module)
    return module.exports
  }
  return load
}

const load = createLoader()
const { createDemoWorkspace } = load('beta-source/lib/odeon-demo-workspace')
const { createDemoSetup } = load('beta-source/lib/odeon-demo-setup')
const { offeringCatalog } = load('beta-source/lib/academy-explorer')
const { withCatalogueSettings } = load('beta-source/lib/academy-catalogue-settings')

const MUSIC_SERVICES = ['Piano', 'Guitar', 'Voice & Vocals', 'Drums', 'Bass', 'Tiny Keys', 'Little Rockers', 'Band']

const SCHOOLS = {
  martial: {
    tenantId: '00000000-0000-0000-0000-000000000002',
    schoolName: 'Cobra Kai Martial Arts',
    location: { name: 'Cobra Kai Dojo', address: '1180 Dojo Way', city: 'Rocklin', state: 'CA', postal: '95765' },
    services: ['Little Ninjas', 'Kids Karate', 'Junior Karate', 'Teen Karate', 'Adult Kickboxing', 'Weapons', 'Sparring', 'Demo team'],
    teachers: ['Sensei Dana Cole', 'Sensei Marcus Reed', 'Sensei Priya Bhatt', 'Sensei Owen Park', 'Sensei Lena Ortiz', 'Sensei Theo Grant', 'Sensei Aiko Tanaka', 'Sensei Miles Brooks'],
    plans: { private: 'Monthly training', group: 'Family training plan' },
    levels: { level1: 'White belt', level2: 'Yellow belt', level3: 'Green belt' },
    bookingServices: { 'demo-studio-hire': 'Dojo hire', 'demo-rehearsal-space': 'Private coaching room', 'demo-event-space': 'Grading hall' },
    firstNames: ['Ryder', 'Mateo', 'Aria', 'Kai', 'Nyla', 'Diego', 'Sana', 'Ezra', 'Freya', 'Malik', 'Iris', 'Tobias'],
    lastNames: ['Castillo', 'Nakamura', 'Okafor', 'Delgado', 'Brennan', 'Haddad', 'Kowalski', 'Ferreira', 'Lindqvist', 'Mbeki', 'Rossi', 'Tan'],
    rooms: ['Main mat', 'Second mat', 'Weights room', 'Front studio', 'Grading hall'],
    practiceNote: 'Practise your kata at home and bring your questions to the next class.',
    internalNote: 'Family asked about the next grading date and belt review.'
  },
  tutoring: {
    tenantId: '00000000-0000-0000-0000-000000000003',
    schoolName: 'Kumon Academy',
    location: { name: 'Kumon Study Centre', address: '44 Learning Lane', city: 'Roseville', state: 'CA', postal: '95661' },
    services: ['Math', 'Reading', 'Writing', 'Math booster', 'Reading booster', 'Writing booster', 'Study skills', 'Homework club'],
    teachers: ['Ms. Hana Ito', 'Mr. Daniel Osei', 'Ms. Clara Nguyen', 'Mr. Victor Ramos', 'Ms. Elif Demir', 'Mr. Sam Whitfield', 'Ms. Rosa Bianchi', 'Mr. Kenji Mori'],
    plans: { private: 'Monthly subject plan', group: 'Two-subject plan' },
    levels: { level1: 'Level A', level2: 'Level B', level3: 'Level C' },
    bookingServices: { 'demo-studio-hire': 'Study room booking', 'demo-rehearsal-space': 'Quiet study room', 'demo-event-space': 'Workshop room' },
    firstNames: ['Ayaan', 'Mei', 'Noah', 'Sofia', 'Ravi', 'Leila', 'Tomas', 'Anaya', 'Elias', 'Yuki', 'Clara', 'Idris'],
    lastNames: ['Sato', 'Ibrahim', 'Petrov', 'Osei', 'Chen', 'Alvarez', 'Novak', 'Mensah', 'Huang', 'Silva', 'Andersen', 'Farah'],
    rooms: ['Study room 1', 'Study room 2', 'Reading room', 'Group room', 'Workshop room'],
    practiceNote: 'Complete today’s worksheet and note anything that felt tricky.',
    internalNote: 'Family asked how the next level assessment works.'
  },
}


function personRegistry(school) {
  let index = 0
  const map = new Map()
  const email = full => `${full.toLowerCase().replace(/[^a-z]+/g, '.')}@example.invalid`
  return {
    rename(fullName) {
      if (typeof fullName !== 'string' || !fullName.trim()) return fullName
      if (!map.has(fullName)) {
        const first = school.firstNames[index % school.firstNames.length]
        const last = school.lastNames[Math.floor(index / school.firstNames.length) % school.lastNames.length]
        index += 1
        map.set(fullName, { first, last, full: `${first} ${last}` })
      }
      return map.get(fullName).full
    },
    renameEmail(fullName) { return email(this.rename(fullName) || '') },
    firstName(fullName) { return map.get(fullName)?.first || String(fullName).split(' ')[0] },
    lastName(fullName) { return map.get(fullName)?.last || String(fullName).split(' ').slice(1).join(' ') },
  }
}

const serviceNameMap = services => {
  const map = new Map(MUSIC_SERVICES.map((name, index) => [name, services[index]]))
  return value => (typeof value === 'string' && map.get(value)) || value
}

function teacherNameMap(teachers) {
  const map = new Map()
  return function rename(value) {
    if (typeof value !== 'string') return value
    if (!map.has(value)) map.set(value, teachers[map.size % teachers.length])
    return map.get(value) || value
  }
}

const FIXED_RECORDED_AT = '2026-09-01T12:00:00.000Z'

/** The sample model stamps history with the current time; a demo seed must not. */
function freezeTimestamps(value) {
  if (Array.isArray(value)) return value.map(freezeTimestamps)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = key === 'recordedAt' ? FIXED_RECORDED_AT : freezeTimestamps(item)
    return out
  }
  return value
}

function roomNameMap(names) {
  const map = new Map()
  return value => {
    if (typeof value !== 'string' || !value) return value
    if (!map.has(value)) map.set(value, names[map.size % names.length])
    return map.get(value)
  }
}

function buildDemoSchool(kind) {
  const school = SCHOOLS[kind]
  if (!school) throw new Error('Unknown demo school')
  const renameService = serviceNameMap(school.services)
  const renameTeacher = teacherNameMap(school.teachers)
  const people = personRegistry(school)

  const { data, makeups } = createDemoWorkspace()
  const setup = createDemoSetup()

  // Catalogue settings stay valid: only the school, level names and offerings change.
  const catalogued = withCatalogueSettings(setup, { version: 1, enabledLevels: ['level1', 'level2', 'level3'], materials: [], discounts: [], discountPolicy: { combination: 'best', order: 'percentage-first' } }, school.levels)
  const catalogue = JSON.parse(catalogued.school[0].values.catalogueSettings)
  const offerings = offeringCatalog(kind)

  const nextSetup = {
    ...catalogued,
    school: catalogued.school.map(record => ({ ...record, values: { ...record.values, name: school.schoolName, catalogueSettings: JSON.stringify(catalogue) } })),
    locations: catalogued.locations.map(record => ({ ...record, values: { ...record.values, ...school.location } })),
    services: catalogued.services.map(record => ({
      ...record,
      values: { ...record.values, name: school.bookingServices[record.id] || renameService(record.values.name) },
    })),
    plans: catalogued.plans.map(record => ({
      ...record,
      values: { ...record.values, name: record.id === 'demo-private' ? school.plans.private : record.id === 'demo-group' ? school.plans.group : record.values.name },
    })),
    teachers: catalogued.teachers.map(record => {
      const name = renameTeacher(record.values.name)
      return { ...record, values: { ...record.values, name, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.invalid` } }
    }),
    groupTypes: offerings.groupTypes.map(type => ({ id: type.id, values: { name: type.name, description: type.description, enabled: 'Yes' } })),
    eventTypes: offerings.eventTypes.map(type => ({ id: type.id, values: { name: type.name, description: type.description, enabled: 'Yes' } })),
  }

  const nextData = {
    ...data,
    demoSchool: true,
    students: data.students.map(student => {
      const full = `${student.firstName} ${student.lastName}`
      people.rename(full)
      return {
        ...student,
        firstName: people.firstName(full),
        lastName: people.lastName(full),
        email: '',
        phone: '',
        family: (student.family || []).map(member => ({ ...member, name: people.rename(member.name), email: people.renameEmail(member.name) })),
        enrollments: student.enrollments.map(enrollment => ({
          ...enrollment,
          program: renameService(enrollment.program),
          teacher: renameTeacher(enrollment.teacher),
          history: (enrollment.history || []).map(entry => entry.terms
            ? { ...entry, terms: { ...entry.terms, program: renameService(entry.terms.program), teacher: renameTeacher(entry.terms.teacher) } }
            : entry),
        })),
        notes: (student.notes || []).map(note => note.audience === 'internal'
          ? { ...note, text: school.internalNote }
          : note.mentions?.length
            ? { ...note, text: `@${renameTeacher(note.mentions[0])} please review the plan before the next class.`, mentions: note.mentions.map(renameTeacher) }
            : { ...note, text: school.practiceNote }),
      }
    }),
    accounts: data.accounts.map(account => {
      const holder = people.rename(account.holderName)
      return { ...account, holderName: holder, name: `${people.lastName(account.holderName)} family` }
    }),
    contacts: (data.contacts || []).map(contact => {
      const full = `${contact.firstName} ${contact.lastName}`
      return { ...contact, firstName: people.firstName(full), lastName: people.lastName(full), email: people.renameEmail(full) }
    }),
    invoices: data.invoices.map(invoice => {
      const lines = invoice.lines.map(line => ({ ...line, program: renameService(line.program), studentName: people.rename(line.studentName) }))
      return {
        ...invoice,
        payerName: people.rename(invoice.payerName),
        paidByName: people.rename(invoice.paidByName),
        lines,
        notes: lines.map(line => `${line.studentName} · ${line.program}: ${line.quantity} classes at $${(line.unitMinor / 100).toFixed(2)}`).join('\n'),
      }
    }),
  }

  const renameRoom = roomNameMap(school.rooms)
  const withRooms = {
    setup: {
      ...nextSetup,
      locations: nextSetup.locations.map(location => ({ ...location, rooms: (location.rooms || []).map(room => ({ ...room, id: renameRoom(room.name), name: renameRoom(room.name) })) })),
    },
    snapshot: {
      data: { ...nextData, lessons: nextData.lessons.map(lesson => ({ ...lesson, room: renameRoom(lesson.room) })) },
      makeups: { ...makeups, items: makeups.items.map(item => ({ ...item, program: renameService(item.program), teacher: renameTeacher(item.teacher) })) },
    },
  }

  return { tenantId: school.tenantId, state: freezeTimestamps(withRooms) }
}

module.exports = { SCHOOLS, buildDemoSchool, createLoader }
