<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Branch and worktree rules

- Follow `docs/branch-and-worktree-rules.md`. One worktree per active line, no
  micro branches, merge and delete together, and `main` stays pushed.
- Never delete a branch or worktree before the backup + recovery drill in that
  document has passed. Never run `git gc --prune=now`.
- `integration/odeon-release-20261030` and its backup branch hold the Odeon vision
  work and are never deleted, renamed or rewritten.

## Linear and roadmap language

- Write every issue, project, milestone and roadmap around a job to be done:
  "When [situation], I want to [make progress], so I can [benefit]."
- Use short, plain-language outcome titles that an owner, staff member, teacher
  or family can understand without developer vocabulary. Do not merely prepend
  a user story to a jargon-heavy implementation task.
- Put recognizable success checks and remaining limits before technical evidence.
  Updates explain what changed for the person, what was checked, what still
  prevents use and the next relevant step. File paths, commits, test counts and
  database details belong under supporting evidence, not in place of the job.
- Preserve scope, status, dependencies, permissions and release approvals when
  rewriting. Historical comments remain an audit trail; new updates use this rule.
- Keep descriptive UI copy plain and purpose-led. If future behavior is undecided,
  describe the job generically instead of promising it or declaring it will not
  exist. Keep current release limitations in acceptance/status notes where needed.

## UI conventions

- Data-driven screens, drawers, tabs and composers are skeleton-first. Use the
  shared `LoadingSkeleton` until all required initial requests settle; never
  flash empty results, setup prompts or partially hydrated forms while loading.
  Follow the skeleton-first rule and delayed-request checks in
  `docs/ui-layout-rules.md`.

- Follow `docs/Odeon-AI-vision.md` for the agreed human/agent operating direction.
  Explicitly flag over-polishing before cosmetic iteration or unnecessary new
  surfaces: explain the limited benefit, opportunity cost and recommended deferral.
  Preserve correctness, accessibility and proven usability work; the user decides.

- Follow `docs/ui-interaction-colors.md` for selected/on/progress/focus colors. Use the `interaction` roles and canonical `components/ui` controls; no page-level accent colors or new parallel Beta primitives.

- For Beta/prototype reconciliation, follow `docs/integration-principles.md` and
  the current status in `docs/beta-integration-progress.md`. Improve shared UI
  deliberately; never overwrite newer behavior or import a second sample-contact
  directory merely because it accompanied a prototype.

- Table toolbar controls follow `docs/ui-toolbar-rules.md`; use the shared toolbar Button/Select sizing and keep the example in `/dashboard/design` current.

- Follow `docs/ui-layout-rules.md` for flat panels, form density, heading hierarchy and repeatable entity cards. Reuse `FieldGrid`, `DenseSectionPanel`, `SurfacePanel`, `Input`, `Select` and `Textarea`; do not introduce parallel card/field components.

- Reuse existing UI components and design tokens. Place card-level action buttons in the card header's top-right actions slot (for example, `DenseSectionPanel.actions`), not below scrolling content.
- Keep conversation channel toggles in the conversation surface header's top-right corner using `ControlButton` with `kind="toggle"` and `aria-pressed`, consistently across list and contact views.
