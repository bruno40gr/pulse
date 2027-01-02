# Product intent before implementation history

- **The real app owns the chosen experience.** Bring the approved workflows into Odeon before retiring Beta. During the transition Beta can call the product components with simulated records. Keep the product independent of the Beta workspace. Retire it only after the remaining workflows are accounted for and verified.

- **Parent access comes with account creation or enrollment.** A direct account holder can enter the portal after email verification without staff approval. Preserve Home, Lessons, Notes and Billing. Home brings balance and lesson makeup credits together with upcoming lessons and family profiles. There is no separate Account destination: account holder and student cards include birthday, phone, email and relevant student program details using labeled two-column fields that stack on narrow screens. Preserve contact-edit and dependent permissions. Lessons keeps student selection, list and calendar views. Family access preserves payer, student and note visibility boundaries.
- **Shared student notes form a learning feed.** Preserve the teacher and admin composers. Families see shared notes in the existing Notes destination, with chronological feedback, attachments, student filtering, unread notifications, and replies in context. Internal notes are staff-only. For class and band publication, one note has multiple authorized recipients; replies remain private to the family and staff. External email is a notification channel for the shared note, not a separate history.

- **Odeon owns current and future operations.** Calculate tuition from active subscriptions, agreed terms, School Onboarding and scheduled lessons. Use Opus for history and reconciliation only. Keep estimates separate from balances, invoice due dates and confirmed payment instructions. Never require a saved card to estimate tuition.

- **A one-time lesson move keeps its original billing date.** When service, duration and price stay the same, moving across months or choosing a qualified substitute leaves the lesson in its original invoice period. Count it once. Staff can reschedule without looking up billing terms. Show the lesson, original and new arrangements, invoice impact and a direct Reschedule lesson action. Keep recurring changes and changes to the agreement separate.

- **School Onboarding owns recurring billing rules.** Contacts and Billing use the selected school plan’s saved billing frequency, pricing basis and first-period treatment. Keep one source of truth when a subscription changes.

- **Every lesson requires progression levels.** Anyone who can edit School Onboarding can assign any enabled school level to any lesson, including Band and Little Rockers. Changing which levels a lesson offers leaves individual student placements and agreements intact.

- **Lesson format is as important as instrument and duration.** Within a school plan, one service can offer independently editable per-student lesson prices for each format and length. Carry all three choices from Enrollment into Billing. Never require duplicate instruments or use plan order to select a format. Changing catalogue prices leaves individual agreements intact.

- **A change of level, lesson length or instrument is a subscription migration.** Move the student to the new subscription at its applicable price in one continuous transition. Link the two subscriptions and preserve the original terms, invoices and payment history. In Contacts and Billing, keep these class details read-only during ordinary edits. Never require staff to cancel and re-enroll the student or count the move as a cancellation. This supersedes the earlier cancellation and replacement rule.

- **Use one Edit subscription action.** Keep the plan name plain in Payers & plans. The row button and the student profile’s subscription menu open the same editor, including payer selection and Add payment method. Return to the originating view. Reviewed Opus1 accounts leave unverified funding assignments blank and final actions disabled.

- **A payer change in Take payment applies to that payment only.** Clear the selected card when the payer changes and show only their valid cards. Keep the invoice recipient and subscription assignments unchanged. Attribute refunds to the original payment.

- **Keep Transactions readable on tablets and desktops.** Keep Date, Invoice, Student, Method, Status, Transaction ID and Amount separate. Use the compact Invoice, Payment and Amount layout only on phones.

- **Show the complete Billing workflow.** Owners reviewing verified Opus1 accounts can open the existing invoice, payment and payer forms and calculate totals. Keep final actions disabled until writes are supported. Preserve role and account boundaries.

- **Carry the user’s explicit choice through the whole workflow.** Preserve
  who or what they chose, in which role, and for which action. Defaults and
  stored relationships can fill gaps but must never silently replace a choice.
  Texting an adult directly and texting a one-member band can start with the
  same person ID and correctly reach different destinations. Likewise, choosing
  a learner for a lesson does not choose the payer for an invoice.
  Recheck permissions, consent and eligibility before acting. If the choice
  is no longer valid, stop and explain why. Record what actually happened so
  later changes to defaults cannot rewrite history. Test the same person in
  different roles from selection through preview, execution and reopened history.

- **Billing is independent of enrollment.** Prospects, trial customers,
  à la carte buyers and service clients can owe invoices. Reuse their verified
  identity and billing account. Invoicing must preserve CRM history and status
  and must never require or create a student or enrollment. Keep the student
  reference empty when the charge belongs to the account alone.

- **Account balance shows what is owed, not payment attempts.** Use Recent
  activity for the three newest events, including failed attempts, refunds and
  reversals. A failed attempt is never a receipt. Show only verified reasons,
  and preserve history in Transactions and on the invoice after settlement.

- **A recorded cash reversal is not proof of a payout.** Link it to the original
  payment by verified transaction IDs when available. Keep cash returned
  unverified without a cash log, signed receipt or staff confirmation. Never
  infer the reason or reopen a voided invoice.

- **Schedule a makeup with one click after selecting a time.** Keep the original
  lesson and the proposed time visible during review. Use **Schedule makeup**
  without a press-and-hold step. Show the expiry date only. Keep the teacher
  and room checks in the calendar without showing those fields in the picker.

- **Headliner uses lesson makeup credits only.** Track them in lessons. Never
  convert them to dollars or deduct them from outstanding invoices. Confirm
  each other school's monetary credit policy independently.

- **Profile headers keep secondary actions in overflow.** Contacts keeps Call,
  SMS and Email visible; Edit contact, View as the named person and Delete contact
  use the header menu. Separate destructive actions and retain existing edit
  permissions, confirmations and save/draft behavior. Do not add a contact status
  badge where none existed. Show invalid saved communication details explicitly.
  Leads uses one compact editable current-status pill beside its overflow menu
  and Close, in the existing app style. Preserve Lost-reason confirmation and
  conditional enrollment actions; move Edit lead into that menu. On narrow screens
  wrap header controls rather than squeeze the person's identity. This supersedes
  the earlier mobile placement of lead status beside section navigation.

- **Subscription cards prioritize current subscriptions without losing history.**
  Show current subscriptions by default; put ended subscriptions behind
  **Show ended**. Include instructor names in current and ended cards. Use the
  quieter card direction: bold title, compact plain-text lesson/schedule/instructor
  details, optional separate payment information, and the existing action menu.
  Do not repeat field labels or add an avatar. Show the Active badge beside the
  subscription title, superseding the earlier no-Active-badge decision. Any status distinction must use authoritative
  native subscription data, not a new tracker, student classification, session
  status or Opus import logic. Nothing is being brought in from Opus for this work.
  Pending has no agreed subscription meaning; earlier Active/Pending/Ended
  recommendations based on import code are not product requirements.

- **Compact card hierarchy.** Card section titles use 1rem; read-only metadata
  labels use 0.8rem at weight 500. Heading placement outside cards and removing
  family-table column labels remain proposals, not approved changes.

- **Contact-panel entry points share one pattern.** Contextual openers show the
  person's name and the same small arrow icon, including the Communications
  heading. Do not repeat a separate View contact link. Table-name behavior and
  explicit new-tab navigation remain distinct.

- **Keep Baloo 2 for page titles.** On 15 December 2026 the owner chose to
  retain Baloo 2 after comparing Asap and DM Sans. Wrapped page titles use
  tighter line spacing. Body text and existing DM Sans section headings retain
  their established treatment.
  Page titles use 1.6rem with a compact top inset and breadcrumb row, following
  the owner's request to reduce the space above the heading.

- **Studio templates are visual references with reusable guidance.** The owner
  approved complete image-model compositions rather than individually draggable
  text and shapes. Upload a reference, generate a branded example for visual
  approval, assign categories, and approve it into the template library. The
  owner chose visual approval on 15 December 2026, superseding guidance-only
  review. Refining the template should regenerate the example while keeping
  the uploaded reference intact. This is agreed intent; delivery evidence belongs
  in the current work log. Do not reconstruct every
  reference into a fixed canvas family. Generation receives the selected actual
  reference, brand library, source photo and copy. Refinements receive the prior
  artwork. Keep the existing editor, saved designs and export workflow. Reusable
  guidance is editable; refining guidance does not alter the reference image.
  Changed copy must be regenerated into the finished image before a final save.
  Original photos remain separate; composition output is artwork, never an
  automatically approved replacement student photo. Explicit photo edits remain
  separate actions. A draggable canvas is a future, separate capability.


- **Choose the contact and the learner explicitly.** The shared People Picker owns **Classes are for this person** for student-enrollment flows. Turning it off selects a separate student; toggling preserves both drafts. Existing-contact search and Contact details have matching heading treatment. Event **Prospect** and **Interested** represent one **Interested** state; legacy records remain readable without a destructive rewrite.

- **Events participants use the Beta operational composition.** Keep Confirmed, Needs action and Waitlisted counts, session registration, check-in and a saved participant-message draft. Staff-managed awaiting-payment/approval states do not establish payment or approval automation. Confirmed registrations consume selected-session capacity; whole-event registrations consume every session. Messages remain unsent drafts.

- **Saved events answer operational questions without editing.** Details and final Review expose the saved price, deposit, participation agreement, registration questions and session configuration. Keep the poster primary; on wide screens its column may use three quarters of the content width, with a one-quarter read-only settings column. Stack at narrower widths. Sessions belong within the poster card; the settings column reads as quiet metadata. Use a read-only modal for the full saved participation agreement, and label selected form fields as Registration questions. Poster facts and instructor names use the smaller 15px body role; preserve the larger description and title. Use shared read-only fields, neutral flat panels and existing type roles. Showing configuration does not establish checkout, policy acceptance or public publishing support.

These principles capture the owner's clarifications during the onboarding,
Staff, subscription and Calendar review. Specific current decisions and remaining
implementation gaps live in `docs/odeon-delivery-control.md`.

- **Configure once; use it in context.** School onboarding defines school-wide
  catalogues and policies. Operational screens consume those saved definitions;
  person-specific qualifications belong to the person's profile. A catalogue,
  qualification and scheduled assignment are separate concepts, not interchangeable
  screens or one general eligibility flag.
- **Beta proves ideas, not production completeness.** Beta exists to test UI and
  workflows. An intentionally unwired prototype is not a production inconsistency.
  Promote the chosen experience into the authoritative application; do not pursue
  feature or implementation parity with every Beta/prototype route. This does not
  relax isolation, permission or data-safety requirements for runnable prototypes.
- **Reuse intent and complete experiences, not arbitrary compositions.** Retained
  source is recovery evidence, not product approval. Reusing two approved components
  does not approve a new page, placement or combined workflow. Preserve newer
  canonical improvements; ask only when the material product choice is unresolved.
- **School policy governs contextual options.** Main-app and parent experiences
  consume the same saved policy. Hide an optional fee control when the school has
  disabled that fee; do not confuse fee visibility with availability of the parent
  action, or a freeze fee with tuition treatment.
- **Different entry points may prefill context, not change the saved outcome.**
  Connected enrollment and subscription actions use authoritative records and
  refresh the relevant Calendar/profile views. This is a production integration
  requirement, not a demand to wire every historical prototype.
- **Event staffing can follow booking.** A booked room and its participant roster
  remain available from Calendar while instructors are still to be assigned.
  An event type sets the staffing target for new bookings. Display progress
  against that target and check instructor availability when staff are assigned.
- **Event rooms can be assigned later too.** An unassigned room creates no
  reservation. A selected conflicting room must never appear successfully booked.
  Multiple event activities share the event schedule; different time slots use
  separate events. Explain simultaneous activities with beginner music and advanced music.
- **Event operations start with participants.** Saved configuration is a readable
  summary with its uploaded image; changing it belongs behind Edit event. Reuse
  Bands' participant Actions menu and canonical person-linked prospect pattern.
  Interested/prospect event participants appear as event opportunities even when
  already enrolled in lessons. Preserve identity and existing enrollment.
- **Participants fill session seats.** Show confirmed people, vacant seat rows and
  then an ordered waitlist per session. Keep prospects separate: interest never
  reserves a seat or enters the queue. Enrolling confirms when capacity exists and
  automatically waitlists when full; staff do not select waitlist as a status.
  Full sessions can still have prospects and no waitlist until someone requests
  a seat. Event types in School onboarding configure automatic promotion: when
  enabled, the first eligible waitlisted person takes an open seat. Prospects
  never auto-promote. Attendance and communications have separate sections; reuse
  the established Contacts account-holder routing and SMS/email composers.
- **Event checkout replaces the approval switch.** Remove Require staff approval;
  offer optional self-checkout or staff-sent parent checkout once defined and built.
  Prototype sharing/embed markup is reuse material, not operational payment support.
- **Event rosters stay flat.** Remove the outer
  Participants, Prospects and Attendance framing; keep session tables and lesson
  cards. The prospects section is Prospect students; attendance needs no duplicate
  title. Show recorded age/email/phone; omit relationship badges. Existing versus
  net-new students means identity before signup across enrolled, disenrolled,
  à-la-carte and service clients. Registration provenance needs a separate agreed
  rule and reliable stored evidence; do not derive it from enrollment status.
- **Event attendance belongs to a booked date and session.** Reuse My Teacher
  Day's Present / No-show controls, with an unmarked state until saved. A mark for
  one date/session must not affect another. Legacy whole-event flags cannot be
  copied into every occurrence. Bulk communications reuse the existing composers;
  event-linked delivery history and recipient replies remain a separate integration.
- **Event attendance reminders start the following day.** Show Attendance needed
  beside the student's name only for unmarked past dates in the saved school
  timezone. Keep date, session and person typography distinct. Communications uses
  compact audience filters and paired row icons; selected recipients expose both
  Send SMS and Send email bulk actions without channel toggles. Opening a composer
  keeps the event header and hides tabs and filters until returning to recipients,
  preserving drafts. Events pilots a quiet breadcrumb header with the event name
  as its page heading. Session names and times form a muted group header above
  attendee rows; warnings align with joined attendance controls on desktop and
  beside the name above the controls on narrow screens. Communications selection
  belongs in the recipient-list header; the solid teal contextual action bar
  overlays Select all without moving participant rows. Keep the Events canvas
  continuous rather than inserting a white header over an inset gray section.
  The Events SMS composer follows the owner reference: bordered recipient rows
  and a joined editor/tools surface on the left, phone preview on the right in
  equal-width desktop columns,
  and one bottom action row spanning both. Mobile stacks without the preview.
  Events Send email opens individual delivery without a delivery-mode selector;
  other shared-email entry points remain unchanged. Contextual SMS/email send
  actions belong opposite Back to recipients in the bottom action row.
  Composing adds Compose message after the event breadcrumb; browser Back and
  the event breadcrumb return to Communications with the draft retained.
  Participants and Waitlist share identical table columns and alignment, with
  only their row data differing. Prospect statuses use shared status labels.
  Shared name, age, email, phone and action columns keep the same tracks across
  Participants and Prospects, reserving seat/status/enrollment space instead of
  shifting fields between tabs. Attendance names share the same desktop axis.
  Existing row menus offer Send SMS and Send email shortcuts into the shared
  Communications composer; they do not introduce another messaging workflow.
- **Owner-reported defects are reported as system defects.** Family and messaging
  rules R1–R5 in `AGENTS.md` are binding: one text per family (a second only for a
  second verified holder), only the family row shows the household number, a saved
  manual edit is never overridden or re-derived, existing records are read instead
  of re-asked, and a report naming families quantifies the pattern across the whole
  database before proposing a fix.

- **BandOS follows the same flow as Events.** A band opens as a full page, not a
  slide panel: `BandOS / band name` breadcrumbs with the band name as the page
  heading, page-level tabs, and a continuous canvas. The panel hierarchy remains
  only for the Contacts quick view, which stays a panel. Band Communications uses
  the shared teal selection header over Select all (rows never move), row
  shortcuts for Send SMS and Send email, and the in-place composer with a
  `Compose message` breadcrumb that browser Back returns from. Members keep the
  existing instrument and membership editing. Shared CC/BCC email stays available
  from Contacts; the band tab offers individual delivery, matching Events.

- **Event setup and event operations have separate homes.** School onboarding
  configures Event types and their staffing requirements, using the shared controls
  and deliberate layout established by Services and Rooms. Create events, assign
  instructors and manage participants in the main app's Events experience. Calendar
  reopens events there. Operational Events do not belong in School onboarding.
- **Preserve the complete Events editor.** The owner chose connecting the existing
  Overview, Event details, Pricing, Policies & forms and Review experience,
  extending persistence for its fields rather than reducing it to staff-booking
  fields. Actual payments and public publishing remain gated until implemented.
- **Events editing is a focused task.** Create/edit uses the shared enrollment
  workspace without dashboard navigation. Keep the five steps and unsaved-change
  protection; save an existing event back to its details and a draft back to the
  Events list. The list, details and participants retain ordinary navigation.
  Drafts and saved events share one table with status and Continue/Open actions.
- **Engineering failures are not owner design decisions.** Failed saves, lost
  drafts, invisible saved references and disconnected agreed actions are defects
  to investigate and correct within the established experience. Do not ask the
  owner to rediscover them or compensate with new screens, copy or save workflows.
  Raise genuine unresolved policy or visible interaction trade-offs separately.
- **Loading previews the destination.** Keep the screen's inset and match its major
  regions while loading. If the destination layout is unknown, use a loading
  status rather than drawing an unrelated placeholder page.
- **Page trails show the whole location.** Use small, subtle breadcrumbs including
  the current page as plain text, with a separate Baloo 2 H1 repeating that name
  below. Keep meaningful ancestors, real destinations, root-heading alignment and
  interactive titles. No peer-switching menus or automatic sticky behavior yet.
  This supersedes the earlier ancestors-only/no-repeated-current-page direction.
- **Teaching day opens the current Contacts experience.** Include the same Notes
  UI, not the older student workspace. Full-profile users retain their existing
  contact permissions; teacher-only users share the presentation with only their
  authorized student context and note actions. Never broaden billing, family or
  contact-management access to achieve visual consistency.
- **Mobile prioritizes usable content over empty framing.** Leads keeps section
  navigation and editable status together, equal-width communication actions,
  side-by-side summary cards and readable Notes space above follow-up/activity.
  Hide absent read-only values on mobile without removing edit fields. Members
  omits sync/import controls on mobile and keeps view and table preferences together.
- **Future intent is not present implementation scope.** Record agreed future
  jobs in Linear with limits and undecided UX. Do not start backend or UI work
  merely because the future direction is now understood.
- **Short admin duties are for break coverage.** Only the configured Cover
  Admin Break duty can use a 10- or 20-minute slot. Other admin duties need at
  least 30 minutes. Placement and editing distinguish this week's occurrence
  from weekly recurrence.
- **Selecting an adult directly opens that adult’s text conversation.** Use
  their saved personal number even when they also take lessons. Block an
  unavailable, changed or opted-out number. Family, student-routed, band and
  bulk messages retain their configured routing even with one recipient.
- **SMS recipient search includes people without a usable number.** Keep
  matching rows visible and disable their selection. In Families view a match
  on any linked person shows the whole account, including co-holders and
  students. A shared phone is a delivery destination, not a family identity.
- **Keep knowledge current by superseding claims explicitly.** Record owner
  decisions separately from implementation, connection, test, release and acceptance
  evidence. Update the current index and affected proposals when a misunderstanding
  is resolved; historical notes, issue text and passing tests cannot manufacture
  approval. Future sessions must read those records, not rely on chat memory.


- **Video Studio shares Studio's review flow.** The owner approved an initial UI
  shell: platform/placement and duration before the first cut, linked Google Drive
  footage, inspiration links, a prominent player and an Approve/Refine rail.
  Refinement presets express pacing, subject focus, captions and audio direction;
  selections make no editing calls. Keep the last successful cut through failures
  and allow restoration of its prior brief and result. Source files remain linked.
  CapCut editing, Remotion rendering and footage analysis are future connections;
  the shell must not manufacture successful renders or charge for disconnected actions.

- **Studio is the shared creative library.** Its homepage brings saved images and
  videos together with New Image and New Video actions. Image Editor and Video
  Editor are siblings. New Image opens a fullscreen workspace containing template
  selection and template creation. Studio editors, Brand guidelines and Asset
  library have no breadcrumbs; editor back controls return to Studio explicitly.
  Brand website import accepts a school domain without requiring a typed protocol.

- **Reporting is a dedicated Management destination with calm, unified tables.**
  On 30 December 2026 the owner approved placing Reporting under Operations ›
  Management while keeping Insights separate, opening directly into Payments,
  Income, Makeups and Staff hours. Cap top summary cards at three figures
  maximum and tuck Customize cards behind a quiet 3-dot menu on the summary
  strip, offering up to six pre-configured KPI choices to toggle on or off.
  Payments defaults to two summary cards (Overdue and Total outstanding), keeps
  Failed payments as a filter inside the single Payments table alongside aging
  ranges in Filters, and opens read-only invoice modals when clicking open
  invoices inside an account drawer. Use the Contacts account-holder hierarchy
  (primary account holder semibold, co-holders labelled Account holder, students
  unindented in normal weight below; omit `[Lastname] Household` and `Family`
  suffixes). Show Oldest due as a date alone, and place Failure reason once in
  its own column. Income leads with Net collected, Invoiced and Payments,
  opening on Payments & deposits with Service right beside Account (using
  "Deposited to bank" wording when bank transfers are confirmed) and a View
  selector covering Payments & deposits, By service, By instructor, By payment
  method, Recurring tuition and Estimated contribution. Income drawers stay
  focused on Payment, clickable Invoice modal, and other payments from the same
  account, omitting empty deposit/fee rows and internal source IDs. Makeups
  omits the original missed-lesson date and redundant makeup-status badge from
  its default columns, showing Account, Instructor, Attendance and Booked /
  Expires, with clean instrument/program names and a drawer that hides empty
  credit fields and internal policy-source metadata. Staff hours combines
  teaching hours and paid admin duty hours per staff member (Teaching hours,
  Admin hours, Total hours, Lessons) without read-only Needs review alerts.
  All Reporting drawer Contacts links deep-link via `/dashboard/contacts?contact=`
  (or `?account=`). Admin makeup credit cleanup (setting an expiration date or
  removing an unused credit with an audit note) lives in Contacts › Makeups on
  the family profile while Reporting remains read-only.

- **Admin calendar Cover view answers daily staffing questions in one place.**
  Admin calendar pairs its Person and Duty grids with a Cover tab showing who
  can open and close on that date, slots freed by cancelled and late-cancelled
  lessons with reasons, same-day sick cover shortlists ranked with qualified
  free staff and direct Call/Email/Contact links, and event staffing shortlists
  for scheduled events on that date. Freed gaps also show a late-cancellation
  or cancelled-lesson cue on the Person board and support staging cover duties
  into the existing Save changes batch.

- **Parents confirm lesson changes before acting and track every outcome.**
  Parent portal rescheduling lets authorized account holders choose one-time or
  ongoing weekly scope, review original and proposed arrangements alongside
  policy, fees, makeup-credit impact, any uncertainty, and whether confirmation
  updates the schedule immediately or submits a request for staff approval.
  Submissions recheck authority, availability, and policy version under locks,
  preserve the original lesson on any conflict or change, and deduplicate
  retries by confirmation token. Pending requests issue a reference code, appear
  in Parent Portal › Lessons with status and Withdraw support, and surface in
  Admin calendar › Requests for staff approval or decline with a plain-language
  reason shown back to the family. Member Portal retains the shared Beta lesson
  selection experience and credit cards. Families can plan up to four eligible
  one-time moves together and select eligible cancellations together; each real
  change retains its own server review, idempotent confirmation and result.
  The makeup calendar opens only after selecting a credit.
