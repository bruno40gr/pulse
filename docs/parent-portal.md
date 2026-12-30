# Contacts › ODE-120 · Family access

The signed-in entry point is `/parent-portal?tenant=<school UUID>`. It reuses the Beta header, dashboard, child filter and lesson rows. The Beta workspace remains fictional. The signed-in view displays the next confirmed lesson on each child card and upcoming calendar occurrences in their school’s local time. It does not infer future lessons from an enrollment plan.

The existing login must have an active personal membership directly bound to an account holder. Matching names, email addresses, staff privileges, secondary staff login links and the shared password do not grant family access. One holder may see children across their own linked accounts. No family, child or payer identifier is accepted as authorization. For shared lessons, the participant dates apply to the original class date even after a move.

## Release boundary

The portal defaults to off. The pending `supabase/pending/parent-portal.sql` function requires the operational calendar, roster, account holders and makeup ledger. Rehearse with `bash scripts/security/check-contact-periods.sh`. Verify a personal family login and denial after revocation in the target environment before activation. A production install and setting `ENABLE_PARENT_PORTAL=true` are separate release steps. Disable that flag to withdraw access.

Makeup controls depend on the existing `ENABLE_PRIVATE_MAKEUPS` and `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS` settings. The portal does not turn them on. The existing family booking flow checks access and policy again on confirmation. No new calendar or billing write path is included. Login provisioning, recurring lesson changes, invoices, payments and enrollment are outside this first release.
