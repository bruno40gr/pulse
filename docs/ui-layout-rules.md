# Shared UI layout rules

Control selection/focus colors and primitive ownership follow `docs/ui-interaction-colors.md`.

## Skeleton-first loading

- Every data-driven screen, drawer, tab and composer defaults to the shared
  `LoadingSkeleton` while its required initial data is pending. Keep stable
  framing where useful, but do not render a partially hydrated editor.
- Empty arrays and missing values during loading are not verified empty/setup
  states. Never flash “No records”, zero metrics, or “Set up organisation email”
  before the requests that establish that state have settled.
- Gate the ready surface on every required dependency (for email: recipients
  AND authorised senders). Show genuine empty/setup/error states only after
  loading finishes. Failed requests must not masquerade as an empty success.
- Route `loading.tsx` is a fallback, not a replacement for client-fetch loading
  states. Give route-aware boundaries the destination's skeleton; an unknown
  destination uses only loading status. Use an accessible label and `aria-busy`
  on shaped skeletons.
- Regression tests must delay requests independently and verify no empty/setup
  content flashes, then check success, confirmed empty, and failure transitions.
- A skeleton must mimic the layout that is arriving. Match its columns, its regions and its
  proportions: a sidebar skeleton where a sidebar loads, card blocks where cards load, a bar where a
  chart loads. A generic stack of bars in the corner is not a skeleton, it is noise, and it makes the
  real content jump when it replaces it. When a screen has a distinctive shape, give it its own
  skeleton rather than reusing the default.

## Empty states

The full rule, the eight patterns (E1–E8), the do/don't pairs and the live catalogue are in
`docs/empty-states.md`. The catalogue renders the real components at `/dashboard/design` →
**Empty states**.

- One component owns the treatment: `components/ui/EmptyState.tsx` (`EmptyState`, plus
  `emptyTextStyle` for a one-line note inside a populated panel). One muted icon names the missing
  record; the component sizes it (28px, or 24px compact) and hides it from screen readers.
- Tables take a plain-text title (rendered as the shared `EmptyState` inside `role="status"`) or
  an `EmptyState` node when the region needs a description or an action.
- Titles are labels with no trailing full stop; descriptions are one plain sentence; the action is
  the next step that actually exists.
- Never render an empty state before its request settles, and never use one to report a failure.

## Flat surfaces

- Use `spacing.lg` for peer-card gutters in the lead detail surface: summary cards, vertical card stacks, column separation and the content inset below the toolbar. Align Notes and summary-card top edges; do not add a Notes-only inset or extra column-side padding. Internal field spacing is independent of card gutters.

- Use `DenseSectionPanel` for titled groups with header actions. It defaults to flat, an 8px radius, 18px padding and no shadow. Use its `actions` slot for card-level actions.
- Use `SurfacePanel appearance="flat" tone="muted"` for quiet contact/lesson summaries. Muted flat surfaces have no border or shadow.
- `SurfacePanel` retains its raised default for existing unrelated screens; use `appearance="raised"` explicitly when elevation is meaningful. Do not add shadow overrides to profile cards.
- Lead and contact detail cards use the shared default border (`colors.border`); do not override contact cards with `colors.borderLight`. Keep the light token for structural dividers. Both communication rows use `SlidePanelActionBar`: white background, light bottom divider, matching responsive padding and wrapping. Preserve per-view routing, permission, account-holder fallback and disabled-state rules; unavailable actions may legitimately look different.
- Ordinary form sections use a heading and spacing, not another box. Box a repeatable entity (student, family member, lesson) or independently actionable content. Do not box a dropdown alone or nest cards for each field.
- Add-lead students are an explicit exception to entity boxing: keep the outer Students section, but render Student 1, Student 2, etc. as borderless fieldsets with legends and spacing. Do not put a box around each student.

## Fields and dropdowns

- Communication actions use shared `Button` variants: primary Call, secondary SMS/email, ghost copy. Enabled, disabled, and loading presentation belongs to the shared library, never per-panel inline styles or CSS. Data and routing determine availability only; the same action in the same state must look identical in lead and contact panels.

- Maximum **two editable controls per row**, including dropdowns. Three or more dropdowns are never a form row.
- Use `FieldGrid`: one column by default, two only when the grid's actual container is at least 540px wide. With an 18px gap this leaves at least 261px per control. This is container-based: a narrow rail on a desktop stays one column.
- Pair only short, related fields (first/last name, email/phone, date/interval). Long options, multi-selects, conditional controls, descriptions and address/search fields get a full-width row (`FieldGrid columns={1}` or a separate grid). Do not pair unrelated controls merely to fill a gap.
- A repeatable person's header contains their name/number and removal action. Controls go below, not in the header beside trash. Do not squeeze name, age, program and trash into one row.
- Shared `Input`/`Select` have 42px minimum height. `Select` reserves space for a decorative caret inset 12px from the right, retaining native interaction and native arrows in forced colors. Compact table/status controls may explicitly opt into smaller dimensions; normal form fields may not.
- Associate every editable label with its control. Shared controls generate an ID if needed and link helper/error text. Keep keyboard focus visible. Read-only `FieldLabel`/`DetailField` are not editable form labels.
- Required fields start neutral. In Add lead, use neutral gray helper text while filling out the form; reserve red errors and invalid semantics for an attempted save. Focusing or leaving fields must not trigger missing-value warnings. Clear errors when corrected and reset submitted state for a fresh form. Required indicators and neutral hints are allowed before interaction. Keep submission available to explain missing values, guard requests with validation, and disable only while saving. Add lead requires a contact name and a valid email address. Phone does not substitute for email; phone remains optional.

## Heading hierarchy

- Contextual contact-panel openers use `ContactProfileLink`: the person's name
  followed by the shared small arrow icon, inheriting the surrounding typography.
  Communications uses this inside its existing page heading, without a separate
  View contact link. Family and instructor panels, Calendar and Teacher views use
  the same control. Table names retain `TablePersonName` without an icon; explicit
  new-tab destinations such as Open in Contacts retain their navigation behavior.

- Inside-card titles use `SectionTitle variant="card"`: 18px (`sizeLg`), bold (`weightBold`), with header spacing owned by the card. `DenseSectionPanel` applies this automatically to string titles; custom title nodes must use the same variant. Apply consistently across enrollment, lead and contact surfaces, including Notes and Follow-up. Keep semantic h2/h3/h4 levels unchanged; do not globally restyle h3 or add per-screen size/weight overrides.

- Blocked Add-lead saves focus and scroll to the top error summary, retain inline field errors, and repeat the failure message beside the bottom save action. Require email and validate its basic format even when phone is supplied. Enforce this for manual intake on the server without changing public website phone-only capture. This is syntax checking, not address verification.

- **h1:** page title, once per page.
- **h2:** page's main sections, or a drawer/dialog title (`SlidePanelHeader`). A drawer does not get another h1 just because it overlays the page.
- **h3:** sections beneath that h2, e.g. Contact details, Request details, Follow-up, Student 1 in an enrollment step.
- **h4:** a nested entity beneath an h3, e.g. Family member 1 inside Family members. If a lower heading is needed, use it rather than skipping levels to obtain a smaller font.
- `SectionTitle as="h3"` chooses semantics explicitly. `DenseSectionPanel` string titles default to h3 and accept `headingLevel`. Custom title nodes must select their own heading level. Visual scale is separate from hierarchy.
- A label, field value, metric, name chip or action is not a heading just because it is bold.
- Add lead is a form surface with peer **h2** sections: Contact details, Students, and Attribution (or Request details for service inquiries). Do not mechanically demote all drawer sections to h3 because the drawer title is h2. The form's information architecture determines these peer sections; student fieldsets remain subordinate. Attribution uses the shared Disclosure and defaults closed.
- Add lead's surface title is **h1**, configured through `SlidePanelHeader headingLevel="h1"`; existing detail panels retain h2 by default. Header sizing belongs to the shared header: 64px minimum on desktop and 56px on mobile, with 8px/4px vertical padding. Preserve close-control hit targets and let long titles/subtitles grow naturally.

## Adoption and scope

Applied to enrollment student/review surfaces and responsive field grids; lead detail/family editors; contact profile/edit cards; and add/edit-lead section grouping. Existing scheduling/lesson-specific controls retain domain behavior and their selected-state styling. Notes retain bounded scrolling, and communication controls remain in their surface header.

These are presentation changes, not identity, consent, booking, payment or messaging-contract changes. Shared form accessibility and caret improvements intentionally apply to other consumers of those primitives. Browser review at narrow and wide panel widths is required before calling the visual pass complete.

## Add-lead information architecture

Do not replace the Students section with a family-count stepper or a single generic request form. Lesson/tour inquiries use a Students section with an Add student header action and numbered student fieldsets. Contact details owns contact name and birthday. When Classes are for myself is checked, hide the student name and birthday controls and use the current contact values; do not show read-only duplicates. Unchecking reveals the separate student's name/birthday and preserves previously entered draft values. Lesson-interest controls (service, program, experience, available days and preferred times) remain visible in both states. Service and program belong to each student, not to the contact. The screenshot's grouping is preserved while field rows still cap at two. Concrete cards determine the interested-student count.

Component/style migrations must preserve conditional visibility, default state, draft retention and submitted values. Record those behaviors in regression tests before replacing form structure. A rendering test alone is not evidence of behavioral parity. Do not invent missing historical conditions when they cannot be recovered; identify that gap explicitly.

Student details are saved as inquiry payload (`student_requests`), not canonical identities or enrollment. First-student summary fields and existing family/sibling projections remain populated for current lead readers. The current legacy edit/detail forms do not yet provide a complete per-student birthday/service editor; do not claim that migration is complete.
## Page and enrollment layout ownership

- Use the shared `PageContainer` and `PageHeader` for dashboard page geometry; do not reproduce their inset or heading spacing in individual pages. A nested `PageContainer` inherits its parent's inset (it does not add padding). The Beta export delegates to the same component.
- Use `EnrollmentLayout` for lesson/trial, band enrollment and workflow editors. The enrollment and bookings list uses the standard full-width dashboard with navigation. Opening a lesson or trial draft enters a separate, sidebar-free, centered workspace in both Beta and the live app. Student, Lessons, Times and Pricing share one 1100px maximum width for the header, stepper, card and footer, inside the standard responsive inset. Keep the weekly grid within those edges; move the lesson picker above it when there is not enough room for both side by side, and confine horizontal scrolling to the grid on small screens. Other editors retain their own width mode.
- Add booking uses the same booking type cards in Calendar and the enrollments and bookings list. Lesson and Single lesson / Free trial open the focused enrollment wizard; the remaining types use their existing Calendar forms.
- Wizard headers use shared `PageHeader` compact density; title/actions, stepper and content share the task column. Preserve normal field/button sizing while reducing framing and whitespace. On mobile, show the compact step summary, progress bar and accessible numbered navigation instead of squeezing desktop labels. Workflow summaries stack below the form instead of consuming a sidebar in the focused column.
- Step transitions announce the current step without focusing static headings. Keep keyboard focus indicators on interactive controls and preserve existing validation/draft behavior. Do not resize, animate or vertically center the enrollment workspace when steps change.
- Enrollment titles have no back chevron. Keep explicit Close / Save & close and step-level Back / Continue controls. The focused lesson wizard uses **Save and close** to return to the bookings list after saving. Calendar stays inside `DashboardShell`, rather than using a viewport-fixed root.
- Main enrollment contact selection uses the shared vertical radio group: Existing contact (default, collapsed search dropdown below) / New contact (detail fields below). Student cards do not repeat the radio group; they use detail fields with an optional Find existing student action. Search results open only on click, typing or arrow keys, and close on Escape, the close button, outside click or selection. Preserve entered values between modes. The contact step starts with Add a contact, followed by the vertical choices without a visible group legend. Separate search/details with spacing tokens; use the shared label role for Search for a contact and subordinate heading role for Contact details. Classes are for this person uses the shared inline Switch beside its text, only after an existing contact is selected or manual name/contact details are valid; student cards and Add another student appear only when off. Existing family/account selections retain their inferred students. Toggling back to separate students restores their draft details. Do not apply generic field-label layout rules to checkbox/radio/switch labels.

## Dialogs keep one height

A dialog must not change size as its own content changes. Revealing a field, a list or an error must
never make the dialog jump: the reader loses their place and the page behind it appears to move.

- Any dialog whose content can appear or grow uses the shared `Modal` with `layout="fixed"` (it pins
  the dialog to `min(80dvh, 640px)`); `ModalBody` already scrolls, so extra content scrolls inside.
- Reserve the space up front when a control toggles a section: the section is either always present
  and disabled, or the dialog is fixed height. Never let a switch resize the dialog around it.
- `layout="content"` remains correct for short confirmations that cannot change while open.
- The same applies to width: a dialog that changes width as content arrives is the same defect.
- Prefer controls that are always visible over controls that reveal a section. A list you can edit
  directly is steadier than a switch that opens a panel, and it removes a concept: with everything
  shown, nothing has to ask "should this apply?". When a bulk edit shows current values and writes
  only what changed, a switch has no job left to do.

## Breadcrumbs

One component owns every trail: `components/ui/Breadcrumbs.tsx`. `PageHeader`
renders it with the page title as the current page; `WorkspaceBreadcrumbs`
renders the same component with the last crumb as the current page.

The default `variant="page"` (`PageHeader.breadcrumbVariant="page"`) shows one parent as
a text-only `Back to …` destination, or multiple parents as a slash-separated trail,
above a 1.8rem Baloo 2 h1 with 1.05 line height and a 0px row gap, with no title-adjacent
chevron or repeated current crumb. It uses the same type family, controls and
tokens. Explicit `inline` remains available for legacy consumers. Root pages retain
their title alone. PageHeader's root titles use the same `typography.pageTitle`
role; other heading roles and modal/drawer typography remain unchanged.
Full-page headers reserve the shared 44px ancestor row even on root pages, without
rendering empty navigation. Titles therefore start at the same height with or
without a breadcrumb; long trails may grow naturally rather than overlap the title.
All showcase examples exercise the defaults without font or variant overrides.
Ancestor destinations use the
standard body role (DM Sans, 15px, regular weight) and normal text color.

- **Depth: three ancestors at most** — Section / Record / Sub-view (for example
  `BandOS / SunKast / Compose message`). A longer trail keeps the section and the
  nearest ancestors and marks the gap with `…`; a page must never grow a chain of
  crumbs. Do not model a fourth level in breadcrumbs; use tabs or a section
  inside the page instead.
- **Every ancestor is reachable.** Pass `onClick` for in-page state and `href` for
  navigation, so middle-click and open-in-new-tab keep working. An ancestor with
  neither renders muted and is only acceptable when the page it names cannot be
  opened.
- **The current page is never a link.** It is the page heading (`h1`) with
  `aria-current="page"`. Never render the current page as a crumb and again as a
  title, and never allow a crumb to link to itself.
- **No root crumb.** Do not add Dashboard, Home or the app name; start at the
  section the page belongs to.
- **Labels are the destination's own name** — `Events`, `BandOS`, the band or
  event name, `Compose message`. The current label is the heading, not a repeat of
  its parent.
- **Single-level pages have no breadcrumbs.** If a page has no parent, keep the
  title alone rather than inventing a trail.
- **Separators** are a `/` marked `aria-hidden`; the trail wraps on narrow
  screens and the current page is never truncated.

## Visual and interaction review

Every UI change gets visual consideration; the review scales with the change. A
spacing correction needs the affected surface at both widths. A new panel or
workflow needs the state set it introduces. Smallness is not a reason to skip
looking at the result.

### What to judge

- **Hierarchy** — the eye lands in the order the task needs.
- **Restraint** — nothing was added that the task did not require.
- **Proportions** — column split, control density and spacing rhythm match the
  surrounding surface.
- **Consistency** — the result matches the nearest approved surface, component
  and tokens.
- **Interaction states** — verify only the states the change affects, plus keyboard
  traversal where focus moves.

### Redundancy check

Question every heading, helper paragraph, card, divider, icon, button and
confirmation step: does it help complete the task? Remove what repeats the
heading, restates the obvious, or explains the implementation. Fewer clear
elements beat more elements that need explaining.

### Tests

- **Squint test** — blurred, the hierarchy still reads and nothing shouts.
- **Swap test** — swap the typeface or layout for a generic default. If nothing
  changes, the design defaulted rather than expressing this school.
- **Diff-scoped cleanup** — review only the changed files for repeated literals,
  raw spacing/radius/color values that should be tokens, long one-off styles that
  should be a shared component, and orphaned styles.

### Precedent

Name the nearest approved component or workflow and compare against it. Differences
must be deliberate and stated. Do not build a parallel control where the precedent
serves the job.

### Odeon and school identity

Administrative surfaces — dashboards, tables, drawers, settings and Studio chrome —
follow Odeon's design system. Generated creative assets and branded customer-facing
materials (flyers, artwork, emails, published pages) must follow the school's
signature: official logo asset and clear space, palette roles and percentages,
typography roles, and no invented colors, fonts, imagery or copy. Never apply a
school's brand to Odeon's interface chrome, and never pass Odeon's identity off as a
school's creative output.

### Evidence and completion

Inspect rendered desktop (1280px and wider) and mobile (390–430px) screenshots
before declaring UI work complete, including the states the change affects. Correct
obvious usability and visual shortcomings within scope without waiting for approval.
Report concisely what was corrected and what remains; do not attach screenshot
galleries by default. If a state can only be produced with a fixture, say so.

### Approval boundary

Corrections that bring an implementation in line with the approved surface need no
further approval: token or color misuse, alignment, spacing, contrast, focus
visibility, missing affected states, empty-state inconsistency, routine copy
improvements, removal of redundant explanatory text, and minor layout or
control-position adjustments inside an already-approved workflow.

Owner approval remains required for new capabilities, materially different
workflows, navigation architecture, new destinations, and consequential product
decisions such as data, consent, payments, messaging contracts and irreversible
actions.
