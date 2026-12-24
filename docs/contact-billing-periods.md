# Billing › ODE-14 · Verified tuition periods

Prepared database change only. Run `bash scripts/security/check-contact-periods.sh`
for a disposable PostgreSQL check. It uses the two contact billing migrations
and synthetic identity tables. It cannot establish production compatibility.

A term belongs to one native enrollment and one student on one account.
Copy the selected School Onboarding plan, revision, resolved rate, basis,
cadence and first-period rule at verification. Preserve those values when
the catalogue changes. Record the reviewer and a reference to the evidence.
The original cycle anchor determines calendar boundaries. The issue date
requires independent evidence for each period. Never derive it from a due
date, payment, enrollment start or class schedule.

A change links the successor enrollment to its predecessor. The old end
is exclusive and equals the new start. A March 15 change during a recorded
March period blocks the change pending invoice and period reconciliation.
No automatic split, credit, cancellation or release is implemented here.

The private review function returns no row for missing periods. It reports
uncovered dates within the period and invoices covering dates from the
proposed change onward, including future periods for that enrollment.
A gap in these records cannot prove there was no historical invoice.
Verify legacy coverage before enabling issuance.

For future integration, issue and claim each tuition interval in the same
transaction. Use a stable claim ID per interval. A false result means an
identical claim already exists. Roll back the entire issue on any exception.
The existing invoice command does not yet require claims. Keep operational
writes disabled until all issuance paths participate, legacy periods are
reconciled and audited replacement and void handling is in place.
