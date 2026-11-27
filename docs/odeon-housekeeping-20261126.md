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