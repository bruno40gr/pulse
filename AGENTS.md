<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Communicating with the owner

The owner is a product designer specializing in UX and UI who cares deeply about craft. Write every response, handoff and prompt for another LLM with that audience in mind.

- Lead with what people will see, what they can do, and what still feels unresolved. Use plain product language and assume design expertise without assuming backend development experience.
- When asking for a design decision, show the relevant state or interaction, explain the tradeoff and recommend a direction. Pay attention to hierarchy, spacing, typography, motion, accessibility and consistency with existing components.
- Distinguish a prototype, a review branch and a live change. Keep technical evidence brief and secondary unless the owner asks for implementation details. Explain technical risks through their impact on people and their data.

## Ownership: brand colour, typography and palettes

Three owners, in this order of authority. A change belongs to exactly one of them.

1. **Headliner Design System** owns the canonical brand colours, typography and
   program palettes. It decides what the values are.
2. **Pulse Brand Portal** owns brand configuration, storage and management: the
   fields a school edits, how they are validated, and where they persist.
3. **Studio** consumes that configuration and extends it with video-specific
   styling, motion and templates. It never redefines a canonical value or a
   stored brand record.

**Studio stays brand-agnostic at the engine level.** Headliner is a brand
configuration, not a compiled-in dependency. Its name, colours, fonts, palettes,
copy and asset paths reach Studio only through the brand configuration for the
active school. The engine, compositing and template layers must behave the same
for any school's configuration. This is what lets Odeon offer Studio to other
music schools later: one engine, many brand configurations.

Working rules:

- A new or changed canonical colour, font or program palette is a design-system
  change. Do not introduce it in the portal or in Studio first.
- Only the brand portal reads and writes brand configuration storage:
  `lib/brand-portal.ts`, `components/settings/BrandPortalPanels.tsx`,
  `components/settings/BrandWebsiteImport.tsx`, `app/api/brand/**`, and the
  brand tables and migrations.
- Studio may keep its own presentation state (motion, video templates,
  per-project overrides). It must not write brand records, fork the colour or
  font lists, or add a second store for a brand-wide value.
- No Headliner-specific constant in Studio code: no school name, colour, font
  stack, palette, logo path or brand copy. Those are read from the active
  school's brand configuration. A hardcoded Headliner value in the engine is a
  defect even when it currently renders correctly.
- Test Studio against a second, deliberately different brand configuration
  (colours, fonts, name). Anything that only works for Headliner is a
  dependency that has leaked into the engine.
- If a value is needed but the portal does not store it, raise it. Adding a
  parallel list in the consuming surface is the defect, not the fix.
- Before editing files outside your area, hand off instead of overlapping. When
  two sessions must touch the same file, the owning session makes the change.

<!-- Owner declaration, 13 December 2026. -->

## Product principles

- Use Odeon records for current and future operations. Opus supplies historical evidence and reconciliation references only. See the billing rules in `docs/product-principles/product-intent.md`.

- Read `docs/product-principles/README.md` and
  `docs/product-principles/product-intent.md` before planning product work.
  Keep durable owner decisions there; current delivery status and release
  evidence remain in their existing documents.

## Owner-reported defects: family and messaging scope

Durable owner rules for families, phone attribution and messaging. They come from
the repeated ODE-80 reports (Jacobson, Tallman, Aguilar, Reese, Quant) and are not
optional or superseded by an implementation detail.

- **R1 — One text per family.** Send once per household destination. Send a second
  message only when a second account holder has their own verified number. Never
  fan out one message per family member row.
- **R2 — Only the family row shows the phone.** Member rows show that person's own
  number or none. A member must never display the household number, and selection
  must not imply a member has a number they do not own.
- **R3 — Manual edits win.** A saved manual change is authoritative. Imports,
  repairs, backfills, fallbacks, re-resolution and display rules must never
  overwrite it or quietly re-derive a different value. Show what is stored.
- **R4 — Use data already on file.** Do not ask the owner again for facts already
  recorded in the issue, its comments, the evidence files or the database. Read
  them first and say what the record shows.
- **R5 — Report the system, not the examples.** When the owner names families as
  examples, they are evidence of a pattern, never its scope. Quantify the pattern
  across the whole database (counts, not anecdotes), find the systemic cause and
  fix that. A report that only explains the named families is incomplete.
- **Family messaging is intricate; do not flatten it.** ODE-80 and its comments
  hold decisions that a refactor must preserve:
  - **Identity is not destination.** A phone is a delivery address, not a family
    key. Two unrelated families may share one number and must stay separate; one
    family may hold several numbers.
  - **Routing is per student**, not per household: a student routed to an account
    holder never becomes its own destination, and a minor never falls back to
    their own number.
  - **Two account holders with their own verified numbers mean two texts.** One
    household destination means one text. Never one per member row.
  - **Only the family row shows the household number.** Member rows show their own
    number or none, stay visible, and are unselectable without one. Searching a
    linked person returns the whole household, including co-holders.
  - **Never infer** a destination from a surname, a payer, a shared account or
    another member's number; correct wrong attributions from source evidence only.
  - **Co-holders are holders**, not students and not dependents; a co-holder
    without a verified number is a real state, not an error to paper over.
  - Cleanup passes must never split a family or drop an adult: run the standing
    checks in ODE-80 before and after touching accounts.
- **Prove it before claiming it.** Every statement about behaviour ships with the
  query or code path that shows it. Never conclude "this works" from a sample, a
  recent window or a passing check. Missing, split or intermittent message history
  is a defect to explain, not a data quirk.

## Implementation guardrails

These rules come from repeated failures recorded in
`docs/odeon-delivery-control.md` ("Implementation issues and standing corrections"). They are
not optional and not superseded by speed.

- **Prove the failure first.** Get the actual error (message, stack, failing request) before
  changing code. Two speculative "fixes" cost a release; one real error message ended it.
- **No recurring background polling by default.** Live screens load on entry and
  refresh on focus, visibility or an explicit action. Use realtime/event
  invalidation for live updates and database counts for badges. A timer is an
  explicit, reviewed exception with a measured cost; it is never the default.
- **A push to `main` is a deployment, and deployments are the bill.** On 7 December 2026 the
  Vercel cycle was $15.29: **$13.99 of it build CPU minutes**, $0.41 observability, and **$0.05
  for 87,300 function invocations**. Requests are cheap; builds are not. Commit as often as the
  work needs - commits are local and free - but **batch the pushes**: one push per verified batch,
  typically once a working day, and say in one line what went out. Do not ask permission per commit
  or per push; do push immediately when a broken production needs the fix. Never press Redeploy for
  convenience; it is a full build. A docs-or-tests-only commit rides along with the next real push. Set
  Settings -> Git -> Ignored Build Step to `git diff --quiet HEAD^ HEAD -- . ':(exclude)docs'
  ':(exclude)*.md' ':(exclude)scripts'` so those commits cost nothing at all.
- **Never use a non-null assertion (`value!`).** It silences the compiler instead of handling the
  case, so a missing value becomes a runtime crash in production rather than a compile error. Write
  the guard, throw with a message, or restructure. The rule is `error` in `eslint.config.mjs`; the
  116 files that predate it are listed there as a ledger that may only shrink - delete the line when
  you remove the last `!` from a file. New code has no allowance at all.
- **Know which checkout you are in, and prove it.** Run `bash scripts/session-check.sh` before you
  claim anything, and again with the commit hash before you close a ticket. It fetches first, then tells
  you whether the commit exists and whether origin has it.
- **The credentials are here. "I cannot verify" is a claim, not a caveat.** `.env.local` in this
  checkout holds the Supabase URL, service-role key and tenant id, and Docker is installed, so the
  database and a rehearsal are both reachable. Saying otherwise is a false statement about your own
  environment - it happened four times on 7 December 2026, including a route shipped against a table
  the application role cannot read (`42501`), found only after the credentials were used. Check the
  environment, then test: a read-only query, or `scripts/security/rehearse-migrations.sh` for schema
  work. Never invent a limitation you have not tried.
- **Write plainly. No contrast framing, no self-directed apology.** Do not write "it's not X, it's Y",
  "this, not that", "and I won't pretend otherwise", "that was sloppy of me", or any variant that
  argues against a position nobody took. State the fact and move on: "the table is closed to the app
  role; reads go through a function". Contrast framing reads as defensiveness and wastes the owner's
  attention, and self-criticism in the middle of an update is noise, not accountability. Accountability
  is the commit, the test, and the corrected behaviour.
- **Do not ask before doing what you were told to do.** When the owner says write it in, fix it, or
  proceed, do it and report. Reserve questions for genuine forks with different outcomes, never for
  permission to carry out an instruction already given.
- **Never close a ticket on a commit that is not on origin.** Unpushed work is invisible to every other
  session, so a Done based on it is a false record. Push first, then verify.
- **Fetch before you conclude a commit is missing.** On 7 December 2026 this session reported another
  session's work as nonexistent because its remote-tracking refs were stale; origin had the commit all
  along. `git cat-file` answers for your clone, not for the repository. Fetch, then answer.
- **Run the whole suite, not the files you think are relevant.** `node --test scripts/security/*.test.cjs`
  takes seconds and is the only honest signal that a change is safe. On 6 December 2026 a suite had
  been red for longer than a day - twelve failures, ten of them in one rescheduling file - and nobody
  knew, because each change was checked against the handful of tests that looked related. A refactor
  on top of a red suite cannot tell new breakage from old.
- **Validate the committed tree, not the working tree.** Type-check a clean checkout of the exact
  commit (`git worktree add --detach <sha>`, symlinked `node_modules`) before pushing. Local checks
  against uncommitted files have produced failed production builds.
- **Commit before you report.** Work that exists only in the working tree is not done. Run
  `git status` before summarising, and stage explicit paths — never `git add -A` in a checkout
  another session may be using, which silently commits their half-finished changes under your
  message. Both failures happened on 5 December 2026: work reported as done while uncommitted, and
  another session's seven files swept into an unrelated commit.
- **Hooks stay above conditional returns.** A hook added below a loading `return` is a guaranteed
  React #310 crash; also exercise every loading → loaded render path.
- **Preview flags must not change branding or account copy.** Sandbox/demo state and the school's
  own identity are separate concerns; one boolean must never swap both.
- **Do not nest a shell that owns its sidebar.** Compositions with their own navigation and
  workspace switcher render as their own page, not inside the dashboard layout.
- **Gate in the caller; never fork the component.** Hide a section a context doesn't need through an
  explicit prop defaulting to existing behaviour. Do not copy or locally restyle a shared component.
- **Layout fixes use tokens and shared primitives.** No literals, no page-specific overrides, no
  parallel cards or fields.
- **Local credentials are production.** `.env.local` resolves to the Odeon production project
  (`jbrntsxmibfldocsuslt`); Odeon staging (`xpnygavujqmzkdmcktdm`) - the seeded demo academies
  behind the portfolio showcases - now lives in `.env.local.staging-backup`. Anything run locally
  that writes is a production write, and a local probe is never evidence about any other environment.
- **Schema experiments belong in Docker.** Migration rehearsals and restore drills run against a
  Postgres container, never against `.env.local`. See the environments table in
  `docs/repository-map.md` and the Docker execution path in `docs/admin-workflow-rollout.md`.
- **Narrow scope by excluding unfinished work, never the approved experience.** If the owner's
  current composition exists, it ships; unfinished adjacent work is what waits.



- `/Users/brunowong/pulse` is the owner's canonical repository and working
  location, not a frozen checkout. Read `docs/repository-map.md` first.
  `/Users/brunowong/pulse-main` is a legacy worktree: do not start work there. It
  is still present, its uncommitted contents are archived and drill-verified, its
  branches are on origin, and its removal is pending a separate decision.
- Current delivery status: `docs/odeon-delivery-control.md`. Release policy:
  `docs/staging-and-release-workflow.md`. Persistent staging is optional, not a
  release gate. Historical proposals and release-worktree WIP are not approval
  to replace the original editor or merge unfinished work.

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

## UI conventions

- Read `docs/component-reuse-directives.md` before UI or prototype work. It owns
  complete-experience reuse, prototype copy restrictions, plain-language labels,
  concise communication and separate visual/behavioral verification. Reuse our
  actual components and compositions; do not add explanatory text or jargon to
  compensate for unclear interactions. Do not make the user think.

- Owner approval is required for UI changes. Preserve branding, styling, layout,
  navigation, controls and established editing/save behavior. Backend/persistence
  work does not authorize new buttons, banners, screens, confirmation steps or
  alternative workflows. If a visible change is necessary, explain it and obtain
  explicit approval first. Fix/restore means the original implementation, not a
  newly invented replacement. See `docs/ui-layout-rules.md`.

- Apply the visual and interaction review in `docs/ui-layout-rules.md` to every UI
  change, scaled to its scope. Every UI change needs visual consideration; only the
  interaction states and surfaces it affects need verification. Inspect rendered
  desktop and mobile screenshots before declaring UI work complete, correct obvious
  usability and visual shortcomings within scope, and run the redundancy check:
  does each heading, helper paragraph, card, divider, icon, button and confirmation
  step help complete the task?

- Inside an already-approved surface these corrections need no further approval:
  routine copy improvements, removal of redundant explanatory text, token/colour
  misuse, alignment, spacing, contrast, focus visibility, missing affected states
  and minor layout or control positioning. New capabilities, materially different
  workflows, navigation architecture, new destinations and consequential product
  decisions still require explicit owner approval.

- Keep Odeon's product interface separate from each school's creative identity.
  Administrative surfaces follow Odeon's design system; generated creative assets
  and branded customer-facing materials follow the school's signature, palette,
  typography and official logo. Never apply one as the other.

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
  the current status in `docs/odeon-delivery-control.md`. Improve shared UI
  deliberately; never overwrite newer behavior or import a second sample-contact
  directory merely because it accompanied a prototype.

- Table toolbar controls follow `docs/ui-toolbar-rules.md`; use the shared toolbar Button/Select sizing and keep the example in `/dashboard/design` current.

- Follow `docs/ui-layout-rules.md` for flat panels, form density, heading hierarchy and repeatable entity cards. Reuse `FieldGrid`, `DenseSectionPanel`, `SurfacePanel`, `Input`, `Select` and `Textarea`; do not introduce parallel card/field components.

- Reuse existing UI components and design tokens. Place card-level action buttons in the card header's top-right actions slot (for example, `DenseSectionPanel.actions`), not below scrolling content.
- Keep conversation channel toggles in the conversation surface header's top-right corner using `ControlButton` with `kind="toggle"` and `aria-pressed`, consistently across list and contact views.

## Deployment checks

- Check a Vercel deployment at most once per task unless the owner explicitly
  asks for monitoring. Use the exact deployment ID or commit SHA.
- If Vercel returns `BUILDING` or `QUEUED`, report that it is pending and
  continue independent work. Do not sleep-and-retry.
- Only say a commit is live after confirming the production domain points to
  that deployment.
- If live verification is the only remaining step, end the turn and say what
  remains.

## Delivery communication

- Describe jobs and recognizable outcomes before technical implementation details.
  Separate local implementation, passing tests, recorded deployment and owner
  acceptance. None implies the next. Keep Linear aligned with the current index.

- Separate visual evidence from acceptance. Say what was reviewed, at which widths
  and states, and what remains unverified; screenshots inspected and passing tests do
  not mean the owner accepted the UI. Keep the evidence concise.

- Linear work is organised by block, not by outcome name. Read
  `docs/linear-blocks.md` before creating, retitling or re-homing an issue:
  titles start with `[Block]`, every mention reads `Contacts › ODE-39`, and the
  prefix must match the issue's project.
- Continue safe local work independently; ask only for genuine decisions, missing
  access or separately bounded production/write approval. Do not ask the owner to
  recreate settings, repeat rejected checklists or debug fictional staging data.
- Do not investigate browser profiles/storage or perform configuration recovery
  unless specifically relevant and authorized. The current priority is the
  original editor and reliable persistence, not a replacement migration workflow.
