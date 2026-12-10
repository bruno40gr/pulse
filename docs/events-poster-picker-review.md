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

## Still open

Owner acceptance remains pending. ASAP typography, policy/session section placement, Beta sharing and full-page enrollment remain exploratory. `Enroll student` still confirms the roster directly; it does not collect registration answers, policy agreement or payment. Beta sharing remains browser-local/example behavior. No new navigation, publishing endpoints or enrollment screens were added.

The original final-step loop remains unreproduced. Passing save/reopen checks do not establish its cause or resolution. No push, deployment, migration or production write is authorized by this pass.