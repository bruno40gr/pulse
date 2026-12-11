## Events component craft pilot — December 11, 2026

Owner approved trying the reference's grouped session treatment and a quieter
operational header. This supersedes the header, attendance-card and email-mode
details below. Local implementation; owner visual acceptance remains pending.

- Events pilots the shared PageHeader breadcrumb option, retaining the event name
  as h1 with restrained sans-serif type. No global heading or palette rollout.
- A neutral canvas separates white content and header surfaces. Shared GroupedList
  supplies muted session/selection headers and consistent rows. Attendance no
  longer stretches LessonCard into a table. Warnings align beside the joined
  Present / No-show control on desktop; mobile puts name/warning above the control.
- Participants place seat counts alongside session names and add the shared plus
  icon to empty-seat actions. Numeric roster content uses tabular figures.
- Events removes the email delivery selector and always opens individual email.
  Shared CC/BCC composers remain available in other contexts. Recipient selection
  lives in the list header; bulk actions use the shared opt-in soft selection bar.
- Contextual email and SMS share sticky bottom action placement. Email's existing
  validation/send handler remains authoritative; unrelated composer placement is
  unchanged. The SMS counter shares the attachment/AI control row.

## Event heading, messaging actions and alignment — December 11, 2026

Follow-up supersedes the toggle/header details below: retain the event PageHeader
while composing, hide only tabs/audience filters, and expose both Send SMS and
Send email in selection actions without SMS/Email toggles. Email delivery choices
remain available. Attendance session names and times share one header line; row
identities align centrally with action controls, including seat/prospect tables.
The subsequent owner spacing review supersedes the separate reminder line:
attendance warnings stay inline beside the attendee. Dates are the stronger
grouping labels; session names/times are quieter metadata separated from the
roster by a rule and spacing. Narrow layouts wrap the attendance button pair
below the identity/warning group when needed. Shared layout options are opt-in;
other table, panel and lesson-card consumers retain their defaults.

## Owner craft review — December 10, 2026

Supersedes relationship badges and the audience controls retained above the composer
in the earlier refinement notes. Local work; no release or hosted writes.

- Removed relationship columns from participant and prospect rosters. Existing versus
  net-new registration origin is a separate proposed fact; it is not retained by the
  current registration writer and no replacement badge is inferred.
- Attendance needed appears beside the name only after the booked date in the saved
  school timezone. Missing/invalid zones suppress the reminder. Attendance outcomes
  remain independent per date/session; recording remains available as before.
- Dates use metadata styling and session times use the shared lesson card's compact
  title option. Shared lesson cards no longer reserve an empty metadata row.
- Communications uses compact, wrapping audience filters, the existing SMS/Email
  toggles, paired per-person message icons and a selection-only bulk action. The
  event heading/tabs/filters disappear while composing. Existing composers retain
  routing and drafts; Back to recipients is in the composer footer. No SMS explainer
  or disabled Write action is shown. Bands retain their existing presentation.
- The embedded SMS composer uses a shared compact option, omitting its redundant
  context header and padding so recipients start at the content top.

## Flat rosters and dated attendance — December 10, 2026

This section supersedes the event-wide attendance checkbox described below.
Local implementation only; no push, deployment, hosted migration or message send.

- Participants/session waitlists and Prospect students use the shared panel's
  opt-in unframed presentation. Table framing remains. Participants and prospects
  show recorded age, email, phone and the unchanged Contacts relationship badges.
  Missing data stays blank. New student classification remains undefined.
- Attendance reuses the actual My Teacher Day `LessonCard`, `LessonStatus` and
  extracted shared `AttendanceChoices`, grouped by booked date/session. Each
  confirmed participant has independent unmarked, Present and No-show states.
  There is no duplicate Attendance title. No day-of/timezone restriction was added.
- `202612100003_event_session_attendance.sql` adds private dated attendance and a
  roster gateway using the existing event lock and permission authority. Only
  booked dates, existing sessions and applicable confirmed participants can be
  marked. Legacy event-wide flags remain unchanged and are not projected onto
  dates. Removed participant records cascade their dated marks; status changes
  retain them. Schedule edits retain historical marks, displayed only when the
  associated date/session remains scheduled. Apply after `202612100002` with
  separate production approval. Application rollback keeps the new table/data;
  older application versions continue using their legacy event-wide flag.
- Event Communications opens the unchanged Contacts bulk SMS/email composer
  within the tab rather than a slide panel. Bands retain their existing panel
  composer and behavior. The existing event audience filters remain outside the
  composer. Recipient routing, opt-outs, exclusions and send contracts are unchanged.
- Event-linked sent-message history, broadcast recipient replies, a New student
  badge rule and the proposed Bands full-page navigation are not implemented.
  Bands' full-page direction needs a separately bounded navigation decision.
- Browser fixtures remain isolated; both event layouts, attendance outcomes and
  the SMS composer are covered on desktop/mobile. No live message send is tested.

## Session seats and separate prospects — December 10, 2026

This section supersedes the earlier counts/status-dropdown/message-draft Participants
composition below. Local implementation; no push, deployment or hosted migration.

- Operational Participants and Beta reuse `EventSessionSeats`: confirmed people,
  individual vacant rows and FIFO waitlist per session. Operational Prospects,
  Attendance and Communications have separate tabs. Prospects occupy no seats;
  Enroll/Join waitlist requests capacity-derived placement. Pending approval/payment
  and cancelled legacy records remain visible in Prospects with their saved status.
  With automatic promotion off, a vacant session's waitlist row menu offers Enroll.
- School onboarding's Event type editor has **Automatically fill open seats from
  the waitlist**. New types default on; existing types with no saved setting remain
  manual. The server reads the current saved setting when processing participant
  changes and capacity edits. Reads never promote. Whole-event registrations need
  space in every session; promotion skips people whose applicable sessions remain
  full. Queue ties use student ID. Promotion neither charges nor sends messages.
- Migration `202612100002_operational_event_seats.sql` serializes enrollment and
  promotion under the event lock. It follows `202612100001`; deploy both before
  application use, only under separate production approval. Application rollback
  retains the schema, queued registrations and new authoritative placement rules;
  reverting to a strict-rejection writer requires a separate reviewed migration.
- Communications reuses the actual Band recipient checklist/composer experience
  with explicit event labels/tenant and session/status targeting. Contacts still
  owns permission checks, account-holder routing, opt-outs and deduplication.
  No send was performed. The old isolated message-draft UI is retired; existing
  draft records are preserved. This tab does not add event-specific delivery history.
- Details and Review restore standard H2 card title sizing. Registration-question
  configuration and its summary remain intact; direct staff enrollment still does
  not collect answers, agreement acceptance or payment.
- Review fixtures include **Beginner Music Workshop** (3/8 seats, five vacancies,
  one prospect, no waitlist) and **Piano Masterclass** (6/6 seats, three waitlisted,
  one prospect). Fixtures exist only in the intercepted local browser; no school
  records are seeded. Existing/new-contact picker behavior and failed-save retry
  retain the canonical identity and drafts.
- Attendance is separated but still the existing event-level checkbox, available
  to staff without a day-of gate. Per-date/session attendance and school-timezone
  availability remain unresolved. Beta shares the seats and simulated promotion;
  its separate prospects/attendance/communications navigation is not implemented.

Validation evidence: disposable database
`pulse-rehearse-68613/event_seats_1210`, rollback-only participation fixtures;
logs `/tmp/events-seats-*`; screenshots `/tmp/events-seats-screens/`. Desktop and
mobile sample screenshots are inspected separately from functional checks.
The isolated shell's missing logo is unchanged. Owner acceptance remains pending.

Local checks: 1,641 offline tests, TypeScript and scoped ESLint passed; the new
migration and participation/session/booking-staffing SQL checks passed in Docker.
Browser checks cover 1440/390px, both review examples, prospect-to-waitlist,
promotion, separate check-in, communication targeting, picker draft/retry and
denied access. Mobile tabs use an opt-in shared scrolling trait; labels must not
overlap. No production writes or real messages were used for verification.

## Smaller poster facts and Beta Participants — December 10, 2026 (superseded)

Owner superseded the earlier large-facts request: When/Where/Instructor/Capacity/Age range now use 15px, including the instructor name; description/title stay unchanged.

Owner explicitly approved bringing over Beta Participants layout and additional features. Beta and live Events now share `EventParticipantSections` for counts, roster panel and message-draft section. Live Events retains its canonical People Picker, waitlist/retry/remove behavior and real API; adds session assignment, check-in, awaiting approval/payment and cancelled states. Participant names link to the existing Contacts profile when identity is available. Mobile retains the existing responsive table with contained horizontal scrolling; no replacement card view was introduced.

Migration `202612100001_operational_event_participation.sql` adds session/attendance fields, private versioned message drafts and a serialized participation authority. The old roster RPC delegates to that authority, avoiding a capacity bypass. Whole-event registrations occupy every session. Configuration edits reject removing an assigned session or reducing occupied capacity, preserving assignments through the existing delete/reinsert transaction. The unsent message draft starts from saved event message text until separately saved. No payment, policy acceptance, message sending, public route or checkout work.

Release prerequisite: apply this migration before deploying these application changes, under separate production approval. No production reads/writes, migrations, push or deployment were performed. Roll back application first; retain the additive schema/data and authoritative roster wrapper. Dropping columns/tables would lose saved assignments, attendance and message drafts and is not an automatic recovery step.

Validation passed locally: 1,636 offline tests; TypeScript; scoped ESLint; whitespace; browser regression and owner fixtures at 1440/390px, including session persistence, attendance state, failed-message draft retention and saved-message reopening. Desktop/mobile Details and Participants screenshots were inspected. Validation evidence is local/synthetic; owner acceptance remains pending. Database migration and behavior checks ran in `pulse-rehearse-68613/event_participation_1210_final`, using rollback-only fixtures, plus the existing sessions/editing regression. Logs use `/tmp/events-participation-*.{log,exit}`; screenshots use `/tmp/events-participation-screens/`.

## Metadata refinement — December 10, 2026

Owner requested quieter right-hand cards, a policy-reading modal, clearer Forms meaning and Sessions inside the poster card. This follow-up supersedes the earlier separate Sessions card, inline agreement and Forms heading.

- Details and Review keep the shared 3:1/stacked composition. Sessions now share the poster outer card. Settings use muted flat surfaces and the shared SectionTitle metadata variant.
- Policies show a Read participation agreement action, opening the existing fixed-height Modal and read-only ParticipationPolicies. Full saved text is preserved; no acceptance or edit controls. Cancellation stays visible with line breaks preserved. An empty agreement has no modal action.
- Forms is now Registration questions. These remain selected configuration only; direct roster enrollment still does not collect answers, agreement acceptance or payment.
- Implementation is local, not deployed or owner-accepted. Validation passed: 1,632 offline tests, TypeScript, scoped ESLint and whitespace checks; browser regression and owner fixtures passed at 1440/390px, including keyboard modal opening, Escape/close and focus return. Screenshots inspected in `/tmp/events-metadata-screens/` (Details, Review and mobile policy modal); logs and exit files are `/tmp/events-metadata-{suite,types,lint,browser,owner}.{log,exit}`. Existing review-host missing-logo and synthetic-editor-image limitations remain.

# Events poster and People Picker — local review, December 10, 2026

## Follow-up: complete read-only event summary

Owner approved readable pricing, policies/forms and session information in both Details and final Review, plus a quieter poster inspired by the grand-opening RSVP composition. Wide Details uses a measured 3:1 poster/settings split; widths below 1000px of available content stack. The focused editor retains its existing 800px workspace and stacks the same information.

- Reuses `DenseSectionPanel`, `DetailField`, `FieldValue`, `FieldGrid` and `ParticipationPolicies` without edit or acceptance callbacks. Session entities retain distinct limits, rooms and confirmed instructor names; all use the event's authoritative shared schedule.
- Poster image is contained with a 24rem maximum height; description follows it, and facts use the shared responsive two-column grid. Existing type, palette, branding, navigation and save actions remain unchanged.
- Pricing includes exact deposit values, free/upfront states, conditional session price and payment methods. Policies expose the entire saved agreement and cancellation value. Forms expose only selected questions. Registration displays saved signup/access/hold/allocation values and a saved message when present.
- These are saved configuration values. Current direct roster confirmation still does not enforce checkout, policy agreement, space holds or payment. There is no new attachment model or public publishing.
- Browser checks passed at 1440/390: deposit and agreement appear in Review and saved Details, read-only surfaces contain no controls, 3:1 geometry and mobile stacking are asserted, and save/reopen/roster regressions remain green. Logs: `/tmp/events-summary-browser-final.log` and `.exit`. Screenshots inspected in `/tmp/events-summary-screens/`.
- TypeScript and scoped ESLint passed: `/tmp/events-summary-types.log`, `/tmp/events-summary-lint.log` and matching `.exit` files. Added unit checks cover free/upfront/deposit states, missing values, exact long agreement preservation, derived session pricing, selected questions, session limits, unassigned rooms/instructors and shared composition.
- Visual acceptance remains pending. Missing isolated-shell logo and the editor fixture's synthetic red image remain review-host limitations; no source asset changes were made.

The earlier implementation record below describes the first correction pass; its statement that policy/session placement remained exploratory is superseded by this approval and follow-up.

## Approved corrections

- Shared saved-event/editor poster: prominent event name without `Title:`, event type right-aligned, image before description, `Instructor`, and facts at description size.
- Capacity and age range use saved session values. Different limits retain session names; capacities are never added together. Event roster capacity behavior remains unchanged.
- Shared picker: equal existing/new heading inset, explicit `Add student` heading for Events/Bands student-entry contexts, unchanged `Contact details` default for contact/family callers.
- Additional space below the registration choice; fixed dialog and existing save/draft behavior retained.

## Evidence

- Full security suite: 1,625 passed; `/tmp/events-poster-suite.log` and `.exit`.
- TypeScript and scoped ESLint: exit 0; `/tmp/events-poster-types.log`, `/tmp/events-poster-lint.log` and corresponding `.exit` files.
- Events browser fixture: passed at 1440/390, including owner fixture, equal picker inset, headings, image ordering, fact sizing, per-session capacity/ages, save/reopen, failed-save retention and canonical student retry. `/tmp/events-poster-browser-verified.log` and `.exit`.
- Inspected desktop/mobile saved posters, mobile editor review and picker screenshots in `/tmp/events-poster-screens/`.
- Review host: `/tmp/pulse-book-staff.M18KMc`, port 3289. API/storage behavior is synthetic; no production writes.
- The standalone People Picker browser fixture could not run here: this isolated host has no `/people-picker-review` route. Events browser coverage exercises the shared picker; unit coverage includes Band adapter headings and draft restoration.
- Screenshot limitations: the isolated shell's logo asset is missing, and the editor fixture uses a synthetic red image. Saved-poster owner screenshots use the existing piano image. Neither asset was changed.

## December 11 follow-up — owner reference

- Owner likes the breadcrumb treatment. Keep it; remove the extra inset white
  header and gray Events section so the ordinary page canvas stays continuous.
- Restore solid teal contextual actions over the Select all header, using the
  shared reserved results slot so recipient rows do not move on selection.
- Events SMS keeps the existing shared composer and delivery safeguards, with
  bordered recipient rows, a joined editor/tools surface, larger desktop phone
  preview and one footer below both columns. The shared phone-frame artwork
  remains different from the supplied reference; visual acceptance is pending.
- Local validation: 1,687 security tests passed, TypeScript passed, scoped ESLint
  has no errors and the existing 12 ComposePanel warnings. First desktop/mobile
  browser pass passed; additional no-jump/footer assertions are recorded in
  `/tmp/events-reference-browser-verified.log`. Screenshots are in
  `/tmp/events-reference-screens/`.
- Review remains isolated at port 3289 with synthetic adapters. No deployment,
  production writes or messages sent. The isolated shell's missing logo remains.

## Still open

### December 11 cross-tab tracks and messaging shortcuts

- Participants, Waitlist and Prospects use shared seat/name/status/age/email/
  phone/enrollment/action widths so common fields do not shift between tabs.
  Unused contextual tracks remain reserved. Attendance names share the desktop
  person axis while retaining existing warnings and joined controls.
- Existing participant/waitlist/prospect overflow menus offer Send SMS and Send
  email through the same Communications recipient resolution and composer.
  Shortcuts switch to Communications; browser Back returns to recipients.
- Verified 1,690 security tests, TypeScript, scoped ESLint without warnings or
  errors, and desktop/mobile browser regressions. Populated owner fixtures assert
  cross-tab column geometry, attendance name alignment and both menu shortcuts.
  Screenshots inspected in `/tmp/events-tabs-screens/`; logs are
  `/tmp/events-tabs-browser.log`, `/tmp/events-tabs-interactive.log` and
  `/tmp/events-tabs-suite.log`.
- Isolated review window reopened on port 3289. Local only; no deployment,
  messages or production writes. Owner visual acceptance remains pending.

### December 11 alignment and navigation correction

- Participants and Waitlist now consume one identical column definition,
  including Seat, Participant, Age, Email, Phone and actions. Waitlist rows retain
  their order and existing conditional Enroll action.
- Events SMS uses equal-width desktop columns. Prospect statuses use shared Badge
  labels without changing stored status values.
- Composing adds `Events / event name / Compose message`. Browser Back returns
  to Communications, Forward reopens the draft, and the event breadcrumb returns
  to Communications. Existing footer Back uses the same history entry.
- Verified 1,689 security tests, TypeScript and scoped ESLint (zero errors; 12
  existing ComposePanel warnings). Browser checks passed at 1440px and 390px,
  including browser Back/Forward and draft retention. Populated owner fixtures
  passed identical-column geometry and prospect-label checks. Screenshots were
  inspected in `/tmp/events-alignment-screens-v2/`; browser logs are
  `/tmp/events-alignment-browser.log` and `/tmp/events-alignment-interactive.log`.
- The isolated review window is open on port 3289. This is local implementation,
  not deployment or owner acceptance; no messages or production writes occurred.

Owner acceptance remains pending. ASAP typography, policy/session section placement, Beta sharing and full-page enrollment remain exploratory. `Enroll student` still confirms the roster directly; it does not collect registration answers, policy agreement or payment. Beta sharing remains browser-local/example behavior. No new navigation, publishing endpoints or enrollment screens were added.

The original final-step loop remains unreproduced. Passing save/reopen checks do not establish its cause or resolution. No push, deployment, migration or production write is authorized by this pass.