# Odeon housekeeping — November 26, 2026 local

## Operating decision

Use `/Users/brunowong/pulse-main` as the only active integration checkout, on
`release/odeon-consolidation-20261126`. `main` remains at the released baseline
until reviewed work is ready to merge and push together. No deployment is part
of this housekeeping pass. Local implementation is not release completion.

The chronological workflow documents remain evidence, with current-status
corrections and pointers to `docs/odeon-delivery-control.md`. Do not delete valid
SQL migration sources or remove truthful blockers merely to improve appearances.

## Recovery gate — PASS

- Primary: `/Users/brunowong/pulse-backups/odeon-housekeeping-20261127T004341Z/`
- Second copy: `/Users/brunowong/odeon-private/odeon-housekeeping-backup-20261127T004341Z/`
- `recovery-drill.json` records all 1,257 refs recovered from the Git bundle,
  staged/unstaged patches replayed, and untracked/ignored source/config restored.
- All three existing worktrees' file hashes, permissions and Git status matched.
- Generated output/dependencies were excluded. Private config stays in private
  archives, not Git. Both copies are local, not offsite or production data backups.

## Branch/worktree disposition

| Line | Evidence | Disposition |
| --- | --- | --- |
| `main` | `78004b9`; 0/0 against cached origin/main, not fresh remote check | Released baseline, no direct housekeeping commit |
| `release/odeon-consolidation-20261126` | Starts from released main with existing pending integration preserved | Only active development line; first commit is documentation/control only |
| `backup/beta-ui-teacher-day-20261115` | `3f3d34a` is an ancestor of main; zero unique commits; saved in verified bundle | Delete redundant local branch with `git branch -d`; no remote deletion |
| `release/integrated-staff-subscriptions-20261123` | 6 commits outside main by ancestry; patch comparison finds one equivalent and five non-equivalent commits; dirty worktree | Frozen recovery/source line, not merged or removed; reconcile unique work before retirement |
| `explore/events-and-booking` | 25 commits outside main; dirty worktree | Frozen exploration source, not merged or removed; reconcile only genuinely needed work |
| `integration/odeon-release-20261030` | Protected by repository policy | Preserve unchanged |
| `backup/odeon-before-integration-20261030-105257` | Protected by repository policy | Preserve unchanged |
| Detached `/private/tmp/odeon-reuse-1794503728` | Git reports path missing/prunable; HEAD saved in bundle | Not active; leave metadata untouched in this pass |
| Existing two stashes | Saved in bundle; not examined for redundancy | Preserve; not a source for automatic application |

“Frozen” is an operating disposition, not deletion or physical isolation of
uncommitted changes. The older `/Users/brunowong/pulse` directory still supplies
`node_modules` via symlinks to the active and exploration checkouts. It must not
be removed until dependencies and needed source have been deliberately reconciled.

## What is and is not cleaned up

- Corrected present-tense migration-installation claims in current workflow docs.
- Preserved historical validation, installed-version ledger and real release gates.
- Replaced the transient pending-path JSON with the verified private backup's
  exact status, patches and file manifests; it otherwise becomes stale immediately.
- Housekeeping commit does not include application, SQL or environment changes.
- Existing integration files remain uncommitted for dependency/scope reconciliation;
  this is deliberately NOT a declaration of a clean or release-ready repository.
- No broad branch merge: both frozen lines contain non-equivalent work and could
  restore older interfaces/settings over newer main behavior.

## Next bounded work

1. Finish catalogue export source fidelity and the existing onboarding save boundary
   per `docs/odeon-delivery-control.md`.
2. Compare frozen-line unique commits and dirty paths with this integration, record
   each retained/obsolete decision, and move only reviewed requirements onto the
   consolidation line. No new experiments or features during reconciliation.
3. Commit coherent tested integration units; resolve flags and optional workflows
   without pretending deferred work has shipped.
4. Repeat recovery checks before retiring any additional branch/worktree. Merge
   reviewed release into main and push together only when ready; no force pushes.

## Completed consolidation (supersedes the initial dispositions above)

- `cb946bb` commits the existing gated enrollment/onboarding/calendar integration,
  tests and migration sources. It is a development checkpoint, not a release.
- Fresh recovery gate passed at
  `/Users/brunowong/pulse-backups/odeon-housekeeping-20261127T005049Z/`, mirrored at
  `/Users/brunowong/odeon-private/odeon-housekeeping-backup-20261127T005049Z/`.
  All 1,257 refs and all three dirty worktrees were restored and verified. Before
  retirement, both old trees were rechecked against saved hashes and Git status.
- `/Users/brunowong/pulse` is now clean on `main` at `78004b9`. Git metadata,
  ignored configuration and the shared dependency directory remain in place.
- `/Users/brunowong/pulse-main` is the only active development checkout, on
  `release/odeon-consolidation-20261126`. No additional active release branches.
- `/Users/brunowong/pulse-odeon-integration` was removed after the recovery gate.
  The already-missing detached temporary worktree registration was pruned.
- The old staff/subscriptions and exploration local branches were retired, not
  merged. Their tips remain as annotated recovery tags:
  `archive/retired-staff-subscriptions-20261126` (`b1542a4`) and
  `archive/retired-events-booking-20261126` (`ddcefa1`). Protected refs and stashes
  remain unchanged. No remote branch was deleted.
- Stopped only the identified old primary-checkout Next preview, PID 59971 on
  port 3250, before switching its source. Other previews were not broadly killed.
- No main merge, push, hosted deployment, live settings change or DB write.

### Comparison and retention decisions

Exact per-path/commit comparisons are preserved privately in both original backup
roots at `odeon-housekeeping[-backup]-20261127T004341Z/comparison/`.
The JSON includes source/active hashes, branch deltas, dirty paths and dispositions.

| Source line | Compared paths | Identical to active | Unique/divergent, archived |
| --- | --- | --- | --- |
| Staff/subscriptions | 277 | 73 | 204 |
| Exploration | 430 | 44 | 386 |

These are file comparisons, not counts of missing features or proof that every
different line is needed. Neither line was safe for blanket merge.

- Retained current main's newer Contacts, notes, shared email templates, follow-ups,
  family/subscription readers and UI rather than restoring earlier source versions.
  The older notes expansion commit is patch-equivalent to main.
- Retained the current shared enrollment promotion, native writer, operational
  policy/calendar, subscription bridge, provisioning, onboarding connection,
  sample compatibility adapters and tests as one dependency-coherent checkpoint.
- Retained invitation and Band-removal implementations as gated source, with their
  uninstalled migrations explicit. Their existing shared flags are coupled: native
  enrollment enablement also exposes invitation paths; calendar corrections expose
  Band-removal paths. Do not enable those flags until those dependencies are
  installed/reviewed or explicitly separated. They are not independently released.
- Deferred older native Staff/Admin protected-break work, source-calendar import/
  reconciliation tooling, and exploratory group/event/portal/opportunity workflows.
  No automatic historical schedule import or sample-to-live promotion was retained.
  Deferred work has exact recoverable source; it is not called obsolete or finished.

### Validation for the retained checkpoint

- Security suite: 1,292 passed, zero failed/skipped.
- Academy suite: 208 passed, zero failed/skipped.
- TypeScript `--noEmit --incremental false`: passed.
- Focused ESLint: zero errors, one existing `optionsFor` unused-variable warning
  in Contacts; whitespace checks passed.
- Nine browser rehearsals passed at 1440/390px: connected onboarding, native
  enrollment, operational onboarding, contact schedules, Band removal, existing
  provisioning, shared editor promotion, sample capacities and correction calendar.
- Three isolated PostgreSQL rehearsals passed: native enrollment, invitations,
  operational calendar (including provisioning/Band cancellation policy and races).
- Browser transport is synthetic; PostgreSQL is disposable/isolated. These are not
  hosted acceptance or proof of production configuration.
- Evidence copied to the final private housekeeping archive under `evidence/`.

### Current next task

Repository housekeeping is closed when final status and archive checks pass.
The next product task is still catalogue export source fidelity, then the existing
onboarding save boundary. Booking and connected-source switching remain off.