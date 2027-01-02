# Saved conversation experience — October 29, 2026

## Agreed scope

Opening Conversations must read saved lead emails rather than rebuild the selected range from Gmail. Current-month history is queued by the authenticated scheduled sync, without requiring a browser visit. New, previously unloaded date ranges import on demand and remain saved. This is not instantaneous Gmail push delivery.

## Implementation

- `lib/gmail/conversation-preload.ts` discovers connected mailboxes in pages, resolves each tenant's lead audience once, and queues the default calendar month. It shares the same deterministic import key as API reads, so recurring schedules preserve completed imports and unfinished checkpoints.
- `lib/gmail/conversation-store.ts` exposes the shared queue operation. Stored-mode reads do not call Gmail. Existing worker permission checks still guard provider access.
- An import is keyed by its date range, and every import for that range covers the addresses it was queued for, finished or not. Adding a lead or current member after a range is imported queues only their own address; a member leaving the audience queues nothing. Reopening an imported range therefore keeps reporting complete instead of restarting the whole range as still importing. December 2026 had re-queued the same range 22 times, once per audience change.
- `app/api/internal/gmail-sync/route.ts` queues preloads before processing conversation jobs, within the existing work budget and only with `CONVERSATION_EMAIL_STORE=1`. Preload failure does not prevent existing queued jobs or legacy note capture.
- `components/inbox/Conversations.tsx` publishes each completed saved-list read together instead of publishing individual pages with changing counts and attention indicators. Saved results remain visible during refreshes.

## Validation for this increment

- 77 focused tests passed: preload, stored API, store/worker, scheduler, refresh, Gmail conversations.
- TypeScript, targeted ESLint, and diff whitespace checks passed.
- Intercepted browser checks passed at 1440, 900, and 390 pixels: import updates open detail, delayed sync retains saved messages, deletions reconcile, unsent drafts remain intact. No real mailbox writes.
- Evidence: `/tmp/pulse-gmail-preload-tests.log`, `/tmp/pulse-gmail-preload-browser.log`.

## Release status and limits

Local candidate only. No production migrations, deployments, flag changes, or first import were performed. Existing migration/deployment requirements in `conversation-email-store-rollout.md` still apply; this increment does not resolve them or add another migration. The five-minute scheduler determines update cadence. The first import and previously unseen historical ranges are not promised to load instantly. Live mailbox completeness and actual load time remain unverified.

The installed Next.js package does not contain the requested `node_modules/next/dist/docs/` directory; this increment adds no new Next.js APIs or dependencies.

## Release continuation — October 29, 2026, 19:16 UTC

A fresh read-only Supabase backup-list check still returned `backups: []`, `physical_backup_data: {}`, and `pitr_enabled: false`. External backups remain unknown. Production activation is blocked on a verified recovery artifact; no migration, scheduler pause, feature flag change, or deployment was performed. Do not treat the local checkpoint as a deployed release or deploy it before its required migrations.

### Correction after checking local Docker and private artifacts

Actual external database archives do exist under `/Users/brunowong/odeon-private/backups/`. Their inventories were successfully read with PostgreSQL 17 `pg_restore --list` through Docker, without restoring or exposing records. The main archive was created October 5, 2026 at 15:39 UTC; the CRM archives were created October 5 at 15:26 and 18:48 UTC. Existing reports document local restore/transfer rehearsals that day, not a full managed-platform recovery.

These archives predate the current Gmail connection schema: none contains `public.gmail_connections`; the main archive also predates the consolidated lead tables. They establish that backups were previously taken, but are not a current pre-migration recovery point. A fresh backup is still needed for this release. The running `pulse-email-store-test` container holds small synthetic test databases, not the current production database. No existing container, volume, or backup was modified or removed.

### Fresh backup completed — October 29, 2026, 20:07 UTC

With explicit owner approval, a read-only PostgreSQL custom-format export of project `jbrntsxmibfldocsuslt` completed over TLS `verify-full`. Artifacts are outside Git at `/Users/brunowong/odeon-private/backups/gmail-release-20261029T200717Z`, owner-only on a FileVault-enabled Mac. The 1,079,315-byte archive checksum is `7fd1ae8ebe74576dc8f9bf1cbcc602d2086e31303171937aca1f752c7386d06c` (SHA-256).

At 20:09 UTC, actual `public` and `auth` schema/data restored successfully in a new network-isolated PostgreSQL 17 container. Verification queried restored Gmail connections, lead intakes, CRM contacts, and authentication users. The temporary container and its volume were removed; the previous test container and all old backups were retained. Archive inventory, private restore log, and manifest with counts/checksum/recovery scope remain alongside the archive.

Recovery scope: this is a single-database archive, not Storage object bytes or Supabase project configuration. The local restore used fixture roles/extensions and excluded original ownership/ACLs; it does not certify full managed-platform recovery. The backup prerequisite now has a fresh verified application/auth recovery artifact. This does not mean migrations have been applied, maintenance/drain has happened, or the candidate is deployed. Reassess backup age if rollout is delayed.

## Production rollout — October 29, 2026

Owner approved proceeding. Confirmed production was `cc53969`, paused cron job 1, revoked service-role legacy claims to prevent manual admission, and observed zero active legacy leases. Both migrations applied transactionally with 10-second lock and 60-second statement timeouts. Reloaded PostgREST schema. Deployed the candidate with stored mode disabled, then restored legacy claim permission and cron dispatch.

Enabled `CONVERSATION_EMAIL_STORE=1` for production and deployed. The first real dispatch exposed a bulk upsert default issue: the history row lacked `addresses`, resulting in a nullable bulk-insert value. Fixed by explicitly supplying an empty array and added a regression assertion. Final production deployment `dpl_DL2Sf4wkkhwievpoTKZxg7ibYgTH` is READY/aliased, release SHA `08672de22c59a8ab1e0eb993bb553b48636eed57`. The release branch is pushed; main was not deployed.

Observed the initial import resume from 35 to 50 saved messages following a retryable `provider_delayed` state. This proves background work and durable progress, not complete October history. Mailbox freshness was recorded, cron remains active every five minutes, and legacy claim permission is restored. Root returned 200 and the unauthenticated email API returned 401. Signed-in production UI performance and Gmail completeness have not been verified. Live lead-fix files match `cc53969` exactly.

The backup and all earlier Docker artifacts remain intact. No user email was sent. The first import remains in progress; do not describe historical coverage as complete until its job completes and the intended mailbox range is checked.

### Initial October import completed

Follow-up production queries found the October 1–November 1 exclusive import job `complete`, with 79 stored messages across 45 provider threads (19 inbound, 60 outbound). All 79 messages match current lead routing addresses; no invalid timestamp/participant/direction rows were found. The latest stored message is October 27 at 19:28:48 UTC. These are application import results, not an independent comparison against every message visible in authenticated Gmail.

The incremental history job is pending between normal runs, with no reported error or active lease. Mailbox freshness was approximately 150 seconds old at the final check. Three recent dispatches returned HTTP 200 without `conversationFailed`; cron remains active. Production still points to READY deployment `dpl_DL2Sf4wkkhwievpoTKZxg7ibYgTH`, SHA `08672de22c59a8ab1e0eb993bb553b48636eed57`. Root returned 200 and unauthenticated email API 401. Signed-in list latency and real mailbox completeness still require an authenticated app check; no browser session was impersonated or synthesized.

## Owner-requested sync control — January 1, 2027

The five-minute scheduler remains the only automatic cadence, so an open inbox can wait up to a full tick between saved batches. `POST /api/conversations/email/sync` starts the same worker the schedule runs, immediately, for the signed-in member's tenant: it authorizes with `communicationsRead`, is unavailable in the demo and with `CONVERSATION_EMAIL_STORE` off, and claims jobs until no job is waiting or 45 seconds of the 120-second request budget is spent. It adds no new provider access, permission, migration or queue rule; the worker's existing lease, mailbox-permission and retry checks still apply, and concurrent clicks cannot double-claim a mailbox.

`components/inbox/Conversations.tsx` places one `Sync now` button in the page header's top-right actions slot, beside the black Send new text message / Send new email actions, Email filter only. It is disabled while a request is in flight, then re-reads the saved list so imported mail and the importing status update together. A re-read requested while the previous read is still open now runs as soon as that read settles, rather than being dropped. Failures reuse the existing status line and its Retry control.

Background imports still advance one page per claim, shared across waiting jobs; this control shortens the wait for a read, it does not change the import design. A throttled provider batch (`provider_delayed`) ends the request instead of spending the whole budget on the same delay. Validation: `scripts/security/conversation-email-sync.test.cjs` (6 tests) with TypeScript and ESLint green.

## One inbox row per email address — January 1, 2027

Showing current members in email history also pulled in student rows routed to their account holder. `conversationContact()` gives such a row the account's name, email and phone, so a family appeared two or three times in the Email filter — the holder plus one row per student, all three carrying the same address and the same saved messages. A member's CRM lead record repeated the same thing again: the directory merges a lead into a contact only when email *and* phone agree, so a lead whose phone differs kept its own row with the member's address.

`inboxEmailPeople()` in `lib/conversation-email-range.ts` removes only rows that repeat another record's address. A person's own contact row is the record and is never replaced or merged away — two members who each keep their own phone number keep both rows even when they share an address, and two separate CRM leads sharing an address both stay. What goes is a CRM lead whose address is owned by a member contact row, and a student row routed to the account holder that borrows that account's address (one such row per address, as before). The directory itself is unchanged, so SMS routing, family rows, account holders and the contact profile are untouched; only the email list and the worker's address set use the audience.

Validation: `scripts/security/conversation-email-range.test.cjs` covers the family fixture, a routed-only account, a lead sharing a member address, and separate people sharing one address. Replaying the real `conversationDirectory()` and `inboxEmailPeople()` against the tenant takes the inbox audience from 543 rows over 159 repeated addresses to 346 rows: 205 member contact rows all kept, 227 routed student rows collapsed to one per household, and 3 lead rows folded into the member they duplicate (Annie Ma, Jenna Gulla Sheets, Jenn Warren). One address is left with two rows — Ewan Lor and Amy Lor, two separate CRM leads with no member record.