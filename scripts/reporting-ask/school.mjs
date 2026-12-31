export function fictionalSchool() {
  const TENANT='demo'; const term = (rateCents, startsOn = '2026-01-01') => ({ rateCents, startsOn, cadence: 'Monthly' })
  const sub = (id, extra) => ({
    tenantId: TENANT, enrollmentId: id, studentId: id, accountId: 'family', accountName: 'Family',
    studentName: 'Student', holders: [], programName: 'Piano', instructorName: 'Alex',
    startsOn: '2026-01-01', terms: [term(10000)], historyComplete: true, ...extra,
  })
  const tuitionSubscriptions = [
    sub('new', { startsOn: '2026-12-01', terms: [term(18000, '2026-12-01')] }),
    sub('left', { endsOn: '2026-11-30' }),
    sub('pause', { freezes: [{ startsOn: '2026-12-03', returnsOn: '2027-01-04' }] }),
    sub('return', { freezes: [{ startsOn: '2026-11-10', returnsOn: '2026-12-04' }] }),
    sub('price', { terms: [term(10000), term(12000, '2026-12-01')] }),
    sub('gap', { terms: [{ ...term(50000), endsBefore: '2026-12-01' }] }),
    sub('future', { startsOn: '2027-01-04' }),
    sub('other', { tenantId: 'another', startsOn: '2026-12-01' }),
  ]
  const account = { tenantId: TENANT, accountId: 'family', accountName: 'Family', holders: [], students: [], charges: [], transactions: [] }
  const enrollmentLinks = []
  function payment(id, date, cents, category = 'tuition') {
    account.charges.push({ id, cents, paid: cents, due: date, issuedAt: date, credit: 0, draft: false,
      allocations: [{ id: 'claim-' + id, category, offeringName: category === 'retail' ? 'Books' : 'Piano', instructorName: category === 'tuition' ? 'Alex' : null, cents }] })
    account.transactions.push({ id: 'tx:' + id, charge: id, date, cents, method: 'Cash', recordedPayment: true, sourceStatus: 'Successful', receiptEligible: true })
    enrollmentLinks.push({ tenantId: TENANT, accountId: 'family', invoiceId: id, claimId: 'claim-' + id, enrollmentId: id })
  }
  payment('new', '2026-12-08', 9000)
  payment('left', '2026-11-05', 10000)
  payment('retail', '2026-12-09', 2000, 'retail')

  const lesson = {
    tenantId: TENANT, accountId: 'family', accountName: 'Family', holders: [],
    occurrenceId: 'piano', enrollmentId: 'new', studentId: 'new', studentName: 'Student',
    programName: 'Piano', instructorName: 'Alex', lessonDate: '2026-12-09', occurrenceStatus: /** @type {const} */ ('confirmed'),
  }
  const payments = {
    ...account, transactions: [], charges: [
      { id: 'past', student: null, cents: 12500, credit: 0, paid: 0, due: '2026-12-08', description: 'Tuition', draft: false },
    ],
  }
  return {
    incomeAccounts: [account], tuitionSubscriptions, enrollmentLinks, paymentsAccounts: [payments],
    makeupOccurrences: [{ ...lesson, attendanceStatus: /** @type {const} */ ('Excused absence'), credit: { id: 'm', status: 'available' } }],
    payrollOccurrences: [{ ...lesson, durationMinutes: 30, assignedTeacherId: 'alex', assignedTeacherName: 'Alex',
      actualTeacherId: 'alex', actualTeacherName: 'Alex' }],
  }
}
